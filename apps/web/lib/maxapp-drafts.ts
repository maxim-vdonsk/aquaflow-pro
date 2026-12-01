// PostgreSQL-backed store for MAX mini-app order drafts.
// Flow: draft (order-draft) → payment → order created by the YooKassa webhook.
// A draft holds the personal data until the payment succeeds; drafts survive
// container restarts (they used to live in process memory, so a deploy could
// lose a paid order). TTL 48 hours, cleaned lazily on access.
//
// Schema is created idempotently on first use (CREATE TABLE IF NOT EXISTS)
// because the project has no drizzle migrations for this table yet.

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@aquaflow/database";

const TTL = sql`interval '48 hours'`;

export interface DraftLine {
  productId: string;
  name: string;
  quantity: number;
  priceCents: number;
}

export interface DraftInput {
  source: "max" | "browser";
  clientId?: number;
  name: string;
  phone: string;
  address: string;
  apartment: string;
  floor: string;
  scheduledAt: string; // YYYY-MM-DD
  comment: string;
  consent: boolean;
  lines: DraftLine[];
  amountCents: number;
}

export interface MaxAppDraft extends DraftInput {
  token: string;
  createdAt: number;
  paymentId?: string;
  confirmationUrl?: string;
  failed?: boolean;
}

export interface MaxAppCompleted {
  orderId: string;
  amountCents: number;
  scheduledAt: string;
  items: Array<{ name: string; quantity: number; priceRub: number }>;
  completedAt: number;
}

// JSON payload keeps the personal data; the columns needed for lookups and the
// state machine stay separate.
type DraftPayload = Omit<DraftInput, "amountCents">;

interface DraftRow {
  token: string;
  created_at: Date | string;
  payload: DraftPayload;
  amount_cents: number;
  payment_id: string | null;
  confirmation_url: string | null;
  status: string;
  order_id: string | null;
}

let schemaReady: Promise<void> | null = null;

export function ensureMaxAppSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS maxapp_drafts (
          token TEXT PRIMARY KEY,
          created_at timestamptz NOT NULL DEFAULT now(),
          payload jsonb NOT NULL,
          amount_cents integer NOT NULL,
          payment_id text,
          confirmation_url text,
          status text NOT NULL DEFAULT 'new',
          order_id text
        )
      `);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS maxapp_drafts_payment_id_idx ON maxapp_drafts (payment_id)`
      );
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS maxapp_orphans (
          payment_id TEXT PRIMARY KEY,
          amount_cents integer,
          payload jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `);
    })().catch((err) => {
      // Let the next request retry instead of caching a failed promise.
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

/** Drop drafts older than the TTL (cron-on-access + webhook). */
export async function pruneMaxAppDrafts(): Promise<void> {
  await db.execute(sql`DELETE FROM maxapp_drafts WHERE created_at < now() - ${TTL}`);
}

function rowToDraft(row: DraftRow): MaxAppDraft {
  return {
    ...row.payload,
    token: row.token,
    createdAt: new Date(row.created_at).getTime(),
    amountCents: row.amount_cents,
    paymentId: row.payment_id ?? undefined,
    confirmationUrl: row.confirmation_url ?? undefined,
    failed: row.status === "failed",
  };
}

const SELECT_COLUMNS = sql`token, created_at, payload, amount_cents, payment_id, confirmation_url, status, order_id`;

export async function createDraft(input: DraftInput): Promise<MaxAppDraft> {
  await ensureMaxAppSchema();
  await pruneMaxAppDrafts();
  const { amountCents, ...payload } = input;
  const token = randomUUID().replace(/-/g, "");
  const res = await db.execute(sql`
    INSERT INTO maxapp_drafts (token, payload, amount_cents, status)
    VALUES (${token}, ${JSON.stringify(payload)}::jsonb, ${amountCents}, 'new')
    RETURNING created_at
  `);
  const createdAt = new Date(
    (res.rows[0] as { created_at: Date | string }).created_at
  ).getTime();
  return { ...input, token, createdAt };
}

export async function getDraft(token: string): Promise<MaxAppDraft | undefined> {
  await ensureMaxAppSchema();
  const res = await db.execute(sql`
    SELECT ${SELECT_COLUMNS} FROM maxapp_drafts
    WHERE token = ${token} AND created_at > now() - ${TTL}
    LIMIT 1
  `);
  const row = res.rows[0] as unknown as DraftRow | undefined;
  return row ? rowToDraft(row) : undefined;
}

export async function findDraftByPaymentId(
  paymentId: string
): Promise<MaxAppDraft | undefined> {
  await ensureMaxAppSchema();
  const res = await db.execute(sql`
    SELECT ${SELECT_COLUMNS} FROM maxapp_drafts
    WHERE payment_id = ${paymentId} AND created_at > now() - ${TTL}
    LIMIT 1
  `);
  const row = res.rows[0] as unknown as DraftRow | undefined;
  return row ? rowToDraft(row) : undefined;
}

export async function updateDraftPayment(
  token: string,
  paymentId: string,
  confirmationUrl: string | null
): Promise<void> {
  await db.execute(sql`
    UPDATE maxapp_drafts
    SET payment_id = ${paymentId}, confirmation_url = ${confirmationUrl}, status = 'new'
    WHERE token = ${token}
  `);
}

export async function markDraftFailed(token: string): Promise<void> {
  await db.execute(sql`
    UPDATE maxapp_drafts SET status = 'failed'
    WHERE token = ${token} AND status = 'new'
  `);
}

export async function deleteDraft(token: string): Promise<void> {
  await db.execute(sql`DELETE FROM maxapp_drafts WHERE token = ${token}`);
}

export type DraftClaim =
  | { state: "claimed"; draft: MaxAppDraft }
  | { state: "retry"; draft: MaxAppDraft }
  | { state: "done"; orderId: string }
  | { state: "missing" };

/**
 * Atomically take ownership of a paid draft. The conditional UPDATE makes
 * concurrent/repeated webhooks race safely: exactly one caller gets
 * `claimed`; the others see `done` (already finalized) or `retry`
 * (a previous attempt claimed it but crashed before writing order_id).
 */
export async function claimDraft(token: string): Promise<DraftClaim> {
  await ensureMaxAppSchema();
  const claimed = await db.execute(sql`
    UPDATE maxapp_drafts SET status = 'paid'
    WHERE token = ${token} AND status IN ('new', 'failed')
      AND created_at > now() - ${TTL}
    RETURNING ${SELECT_COLUMNS}
  `);
  const claimedRow = claimed.rows[0] as unknown as DraftRow | undefined;
  if (claimedRow) return { state: "claimed", draft: rowToDraft(claimedRow) };

  const current = await db.execute(sql`
    SELECT ${SELECT_COLUMNS} FROM maxapp_drafts
    WHERE token = ${token} AND created_at > now() - ${TTL}
    LIMIT 1
  `);
  const row = current.rows[0] as unknown as DraftRow | undefined;
  if (!row) return { state: "missing" };
  if (row.status === "paid" && row.order_id) {
    return { state: "done", orderId: row.order_id };
  }
  if (row.status === "paid") return { state: "retry", draft: rowToDraft(row) };
  return { state: "missing" };
}

export async function finishDraft(token: string, orderId: string): Promise<void> {
  await db.execute(sql`
    UPDATE maxapp_drafts SET status = 'paid', order_id = ${orderId}
    WHERE token = ${token}
  `);
}

/** Undo a claim after a failed finalization so a retry can pick it up. */
export async function releaseDraft(token: string): Promise<void> {
  await db.execute(sql`
    UPDATE maxapp_drafts SET status = 'new'
    WHERE token = ${token} AND status = 'paid' AND order_id IS NULL
  `);
}

export async function getCompleted(
  token: string
): Promise<MaxAppCompleted | undefined> {
  await ensureMaxAppSchema();
  const res = await db.execute(sql`
    SELECT ${SELECT_COLUMNS} FROM maxapp_drafts
    WHERE token = ${token} AND status = 'paid' AND order_id IS NOT NULL
      AND created_at > now() - ${TTL}
    LIMIT 1
  `);
  const row = res.rows[0] as unknown as DraftRow | undefined;
  if (!row || !row.order_id) return undefined;
  return {
    orderId: row.order_id,
    amountCents: row.amount_cents,
    scheduledAt: row.payload.scheduledAt,
    items: row.payload.lines.map((line) => ({
      name: line.name,
      quantity: line.quantity,
      priceRub: Math.round(line.priceCents / 100),
    })),
    completedAt: new Date(row.created_at).getTime(),
  };
}

/**
 * Money arrived but the draft is gone (restart with an old deploy, expired TTL,
 * deleted row). Never lose it silently: persist the payment for manual review.
 */
export async function recordOrphan(input: {
  paymentId: string;
  amountCents?: number;
  payload?: unknown;
}): Promise<void> {
  await ensureMaxAppSchema();
  await db.execute(sql`
    INSERT INTO maxapp_orphans (payment_id, amount_cents, payload)
    VALUES (
      ${input.paymentId},
      ${input.amountCents ?? null},
      ${input.payload === undefined ? null : JSON.stringify(input.payload)}::jsonb
    )
    ON CONFLICT (payment_id) DO NOTHING
  `);
}
