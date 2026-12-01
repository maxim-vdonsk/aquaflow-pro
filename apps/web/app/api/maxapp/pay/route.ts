// Online payment for the MAX mini app (/maxapp).
// POST — start (or restart) the YooKassa payment for a draft and return the
//        confirmation URL. Orders are NOT created here: the webhook creates
//        them after payment.succeeded.
// GET  — status for polling after returning from the checkout:
//        `?draft=<token>` (new flow) or `?order_id=<uuid>` (legacy orders).
// An order UUID / draft token is the capability (same model as /pay/result).
// When the client sends initData it must validate, otherwise 401.

import { NextResponse } from "next/server";
import { db, orders } from "@aquaflow/database";
import { eq } from "drizzle-orm";
import { startOnlinePayment } from "@/app/actions/payment";
import { createPayment } from "@/lib/yookassa";
import { isPaymentsEnabled } from "@/lib/settings";
import { validateMaxInitData } from "@/lib/max-init-data";
import { getCompleted, getDraft, updateDraftPayment } from "@/lib/maxapp-drafts";

export const runtime = "nodejs";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRAFT_RE = /^[0-9a-f]{32}$/i;

function initDataValid(initData: string): boolean {
  if (!initData) return true; // browser mode, same rules as the public site
  return validateMaxInitData(initData).ok;
}

async function startDraftPayment(draftToken: string) {
  const completed = await getCompleted(draftToken);
  if (completed) {
    return {
      ok: true as const,
      paid: true,
      orderId: completed.orderId,
      amountCents: completed.amountCents,
    };
  }
  const draft = await getDraft(draftToken);
  if (!draft) {
    return { ok: false as const, status: 404, message: "Заказ не найден или истёк срок оформления" };
  }
  if (!(await isPaymentsEnabled().catch(() => false))) {
    return {
      ok: false as const,
      status: 409,
      message: "Онлайн-оплата временно недоступна, заказ пока нельзя оформить. Попробуйте позже.",
    };
  }
  // Reuse the pending payment while it is still valid.
  if (draft.paymentId && draft.confirmationUrl && !draft.failed) {
    return {
      ok: true as const,
      paid: false,
      confirmationUrl: draft.confirmationUrl,
      amountCents: draft.amountCents,
    };
  }
  // A fresh idempotence key per attempt: YooKassa returns the previous
  // (possibly canceled) payment if the key is reused.
  const payment = await createPayment({
    orderUuid: `maxapp-${draftToken}-${Date.now()}`,
    amountCents: draft.amountCents,
    description: "Доставка воды (мини-приложение MAX)",
    returnUrl: `${APP_URL}/maxapp?paid=${draftToken}`,
    customerContact: draft.phone,
    receiptItems: draft.lines.map((line) => ({
      name: line.name,
      quantity: line.quantity,
      priceCents: line.priceCents,
    })),
    extraMetadata: { source: "maxapp", draft: draftToken },
  });
  if (!payment.confirmationUrl) {
    return { ok: false as const, status: 502, message: "Платёжная платформа не вернула ссылку на оплату" };
  }
  await updateDraftPayment(draftToken, payment.id, payment.confirmationUrl);
  return {
    ok: true as const,
    paid: false,
    confirmationUrl: payment.confirmationUrl,
    amountCents: draft.amountCents,
  };
}

export async function POST(request: Request) {
  let body: { orderId?: unknown; draft?: unknown; initData?: unknown } | null = null;
  try {
    body = (await request.json()) as { orderId?: unknown; draft?: unknown; initData?: unknown };
  } catch {
    body = null;
  }
  const initData = typeof body?.initData === "string" ? body.initData : "";
  const draftToken = typeof body?.draft === "string" ? body.draft : "";
  const orderId = typeof body?.orderId === "string" ? body.orderId : "";

  if (!initDataValid(initData)) {
    return NextResponse.json(
      { ok: false, message: "Не удалось проверить данные MAX" },
      { status: 401 }
    );
  }

  if (draftToken) {
    if (!DRAFT_RE.test(draftToken)) {
      return NextResponse.json({ ok: false, message: "Заказ не найден" }, { status: 400 });
    }
    try {
      const payment = await startDraftPayment(draftToken);
      if (!payment.ok) {
        return NextResponse.json(
          { ok: false, message: payment.message },
          { status: payment.status }
        );
      }
      return NextResponse.json(payment);
    } catch (err) {
      console.error("[maxapp/pay] draft payment failed:", err);
      return NextResponse.json(
        { ok: false, message: "Не удалось открыть оплату. Попробуйте позже." },
        { status: 502 }
      );
    }
  }

  // Legacy: pay for an existing site order (kept for compatibility).
  if (!UUID_RE.test(orderId)) {
    return NextResponse.json({ ok: false, message: "Заказ не найден" }, { status: 400 });
  }

  try {
    const payment = await startOnlinePayment(orderId);
    if (!payment.success) {
      return NextResponse.json(
        { ok: false, message: payment.message ?? "Онлайн-оплата недоступна" },
        { status: 409 }
      );
    }
    return NextResponse.json({
      ok: true,
      confirmationUrl: payment.confirmationUrl ?? null,
      message: payment.message ?? null,
    });
  } catch (err) {
    console.error("[maxapp/pay] startOnlinePayment failed:", err);
    return NextResponse.json(
      { ok: false, message: "Не удалось открыть оплату. Попробуйте позже." },
      { status: 502 }
    );
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const draftToken = params.get("draft") ?? "";

  if (draftToken) {
    if (!DRAFT_RE.test(draftToken)) {
      return NextResponse.json({ ok: false, message: "Заказ не найден" }, { status: 400 });
    }
    const completed = await getCompleted(draftToken);
    if (completed) {
      return NextResponse.json({
        ok: true,
        paid: true,
        status: "paid",
        orderId: completed.orderId,
        amountCents: completed.amountCents,
        deliveryDate: completed.scheduledAt,
        items: completed.items,
      });
    }
    const draft = await getDraft(draftToken);
    if (!draft) {
      return NextResponse.json(
        { ok: false, message: "Заказ не найден или истёк срок оформления" },
        { status: 404 }
      );
    }
    return NextResponse.json({
      ok: true,
      paid: false,
      status: draft.failed ? "failed" : "pending",
      amountCents: draft.amountCents,
    });
  }

  const orderId = params.get("order_id") ?? "";
  if (!UUID_RE.test(orderId)) {
    return NextResponse.json({ ok: false, message: "Заказ не найден" }, { status: 400 });
  }
  const [order] = await db
    .select({ paymentStatus: orders.paymentStatus, total: orders.total })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!order) {
    return NextResponse.json({ ok: false, message: "Заказ не найден" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, paymentStatus: order.paymentStatus, total: order.total });
}
