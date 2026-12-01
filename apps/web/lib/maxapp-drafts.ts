// In-memory store for MAX mini-app order drafts.
// Flow: draft (order-draft) → payment → order created by the YooKassa webhook.
// A draft holds the personal data until the payment succeeds, then it is
// dropped and only a tiny completion record (order id + receipt summary)
// remains so the client can poll the status and repeat webhooks stay
// idempotent. Process memory only (single web instance), TTL 30 minutes,
// at most 200 drafts, cleaned lazily on access.

import { randomUUID } from "node:crypto";

const TTL_MS = 30 * 60_000;
const MAX_DRAFTS = 200;

export interface DraftLine {
  productId: string;
  name: string;
  quantity: number;
  priceCents: number;
}

export interface MaxAppDraft {
  token: string;
  createdAt: number;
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

interface Store {
  drafts: Map<string, MaxAppDraft>;
  completed: Map<string, MaxAppCompleted>;
}

// Survives dev-mode module reloads; one entry per process in production.
const globalStore = globalThis as typeof globalThis & {
  __maxappDraftStore?: Store;
};

const store: Store =
  globalStore.__maxappDraftStore ??
  (globalStore.__maxappDraftStore = { drafts: new Map(), completed: new Map() });

function prune(now = Date.now()): void {
  for (const [token, draft] of store.drafts) {
    if (now - draft.createdAt > TTL_MS) store.drafts.delete(token);
  }
  for (const [token, done] of store.completed) {
    if (now - done.completedAt > TTL_MS) store.completed.delete(token);
  }
}

export function createDraft(
  input: Omit<MaxAppDraft, "token" | "createdAt">
): MaxAppDraft {
  prune();
  // Hard cap: drop the oldest drafts so memory stays bounded.
  while (store.drafts.size >= MAX_DRAFTS) {
    const oldest = store.drafts.keys().next().value;
    if (oldest === undefined) break;
    store.drafts.delete(oldest);
  }
  const draft: MaxAppDraft = {
    ...input,
    token: randomUUID().replace(/-/g, ""),
    createdAt: Date.now(),
  };
  store.drafts.set(draft.token, draft);
  return draft;
}

export function getDraft(token: string): MaxAppDraft | undefined {
  prune();
  return store.drafts.get(token);
}

export function findDraftByPaymentId(paymentId: string): MaxAppDraft | undefined {
  prune();
  for (const draft of store.drafts.values()) {
    if (draft.paymentId === paymentId) return draft;
  }
  return undefined;
}

export function updateDraftPayment(
  token: string,
  paymentId: string,
  confirmationUrl: string | null
): void {
  const draft = getDraft(token);
  if (!draft) return;
  draft.paymentId = paymentId;
  draft.confirmationUrl = confirmationUrl ?? undefined;
  draft.failed = false;
}

export function markDraftFailed(token: string): void {
  const draft = getDraft(token);
  if (draft) draft.failed = true;
}

export function deleteDraft(token: string): void {
  store.drafts.delete(token);
}

/** Drop the personal data, keep the receipt summary for status polling. */
export function completeDraft(token: string, completed: MaxAppCompleted): void {
  store.drafts.delete(token);
  store.completed.set(token, completed);
}

export function getCompleted(token: string): MaxAppCompleted | undefined {
  prune();
  return store.completed.get(token);
}
