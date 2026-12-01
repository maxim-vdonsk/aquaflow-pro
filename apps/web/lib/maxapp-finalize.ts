// Turns a paid MAX mini-app draft into a real order.
// Called from the YooKassa webhook after `payment.succeeded` with
// metadata {source: "maxapp", draft}. The order goes through the regular
// createOrder() action, so it still reaches the bot bridge (managers, Sheets)
// and the site database exactly once.
//
// Drafts live in PostgreSQL (lib/maxapp-drafts.ts). `claimDraft()` is an atomic
// conditional UPDATE, so repeated/concurrent webhooks finalize at most once:
// the losers see status='paid' + order_id and return `duplicate`.

import { db, orders } from "@aquaflow/database";
import { eq } from "drizzle-orm";
import { createOrder } from "@/app/actions/order";
import {
  claimDraft,
  finishDraft,
  releaseDraft,
  type MaxAppDraft,
} from "@/lib/maxapp-drafts";

export interface FinalizeResult {
  ok: boolean;
  duplicate?: boolean;
  orphan?: boolean;
  orderId?: string;
  error?: string;
}

// Same-process guard against two webhook handlers finalizing a crashed draft
// at the same time (single web container; the DB claim covers restarts).
const globalInflight = globalThis as typeof globalThis & {
  __maxappFinalizeInflight?: Set<string>;
};
const inflight =
  globalInflight.__maxappFinalizeInflight ??
  (globalInflight.__maxappFinalizeInflight = new Set<string>());

async function createOrderFromDraft(
  draft: MaxAppDraft,
  paymentId: string
): Promise<FinalizeResult> {
  const sourceNote =
    draft.source === "max"
      ? "Источник: мини-приложение MAX (оплата онлайн)"
      : "Источник: мини-приложение MAX (браузер, оплата онлайн)";

  const formData = new FormData();
  formData.set("name", draft.name);
  formData.set("phone", draft.phone);
  formData.set("address", draft.address);
  if (draft.apartment) formData.set("apartment", draft.apartment);
  if (draft.floor) formData.set("floor", draft.floor);
  formData.set("scheduledAt", draft.scheduledAt);
  formData.set("comment", [draft.comment, sourceNote].filter(Boolean).join("\n"));
  formData.set("consent", "1");
  formData.set(
    "items",
    JSON.stringify(draft.lines.map((line) => ({ productId: line.productId, quantity: line.quantity })))
  );

  const result = await createOrder(
    formData,
    draft.clientId !== undefined ? { clientId: draft.clientId } : undefined
  );
  if (!result.success || !result.orderId) {
    return { ok: false, error: result.message ?? "createOrder failed" };
  }

  if (!result.demo) {
    // The order was born already paid — reflect that in the site database.
    try {
      await db
        .update(orders)
        .set({ paymentStatus: "paid", paymentId })
        .where(eq(orders.id, result.orderId));
    } catch (err) {
      console.error("[maxapp] paid status update failed:", err);
    }
  }

  return { ok: true, orderId: result.orderId };
}

export async function finalizeMaxAppDraft(
  token: string,
  paymentId: string
): Promise<FinalizeResult> {
  // Atomic claim: only the first webhook for this draft proceeds.
  const claim = await claimDraft(token);
  if (claim.state === "missing") {
    // Money may already be taken — the webhook persists this as an orphan.
    return { ok: false, orphan: true, error: "draft not found or expired" };
  }
  if (claim.state === "done") {
    return { ok: true, duplicate: true, orderId: claim.orderId };
  }
  if (claim.state === "retry" && inflight.has(token)) {
    // Another request is finalizing the same crashed draft right now.
    return { ok: true, duplicate: true };
  }

  inflight.add(token);
  try {
    const result = await createOrderFromDraft(claim.draft, paymentId);
    if (!result.ok) {
      // Only a fresh claim can be released; a retry already sits in 'paid'.
      if (claim.state === "claimed") await releaseDraft(token);
      return result;
    }
    await finishDraft(token, result.orderId!);
    return result;
  } finally {
    inflight.delete(token);
  }
}
