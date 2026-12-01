// Turns a paid MAX mini-app draft into a real order.
// Called from the YooKassa webhook after `payment.succeeded` with
// metadata {source: "maxapp", draft}. The order goes through the regular
// createOrder() action, so it still reaches the bot bridge (managers, Sheets)
// and the site database exactly once.

import { db, orders } from "@aquaflow/database";
import { eq } from "drizzle-orm";
import { createOrder } from "@/app/actions/order";
import { completeDraft, getCompleted, getDraft } from "@/lib/maxapp-drafts";

export interface FinalizeResult {
  ok: boolean;
  duplicate?: boolean;
  orderId?: string;
  error?: string;
}

export async function finalizeMaxAppDraft(
  token: string,
  paymentId: string
): Promise<FinalizeResult> {
  const existing = getCompleted(token);
  if (existing) {
    // Repeated webhook for the same draft: never create a second order.
    return { ok: true, duplicate: true, orderId: existing.orderId };
  }

  const draft = getDraft(token);
  if (!draft) {
    return { ok: false, error: "draft not found or expired" };
  }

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

  completeDraft(token, {
    orderId: result.orderId,
    amountCents: draft.amountCents,
    scheduledAt: draft.scheduledAt,
    items: draft.lines.map((line) => ({
      name: line.name,
      quantity: line.quantity,
      priceRub: Math.round(line.priceCents / 100),
    })),
    completedAt: Date.now(),
  });

  return { ok: true, orderId: result.orderId };
}
