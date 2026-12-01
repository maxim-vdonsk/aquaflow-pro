// Online payment for the MAX mini app (/maxapp).
// POST — create (or reuse) the YooKassa payment for an order and return the
//        confirmation URL; reuses the site's startOnlinePayment() flow.
// GET  — payment status for the "check status" button after returning.
// An order UUID is the capability (same model as /pay/result on the site).
// When the client sends initData it must validate, otherwise 401.

import { NextResponse } from "next/server";
import { db, orders } from "@aquaflow/database";
import { eq } from "drizzle-orm";
import { startOnlinePayment } from "@/app/actions/payment";
import { validateMaxInitData } from "@/lib/max-init-data";

export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function initDataValid(initData: string): boolean {
  if (!initData) return true; // browser mode, same rules as the public site
  return validateMaxInitData(initData).ok;
}

export async function POST(request: Request) {
  let body: { orderId?: unknown; initData?: unknown } | null = null;
  try {
    body = (await request.json()) as { orderId?: unknown; initData?: unknown };
  } catch {
    body = null;
  }
  const orderId = typeof body?.orderId === "string" ? body.orderId : "";
  const initData = typeof body?.initData === "string" ? body.initData : "";

  if (!UUID_RE.test(orderId)) {
    return NextResponse.json({ ok: false, message: "Заказ не найден" }, { status: 400 });
  }
  if (!initDataValid(initData)) {
    return NextResponse.json(
      { ok: false, message: "Не удалось проверить данные MAX" },
      { status: 401 }
    );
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
  const orderId = new URL(request.url).searchParams.get("order_id") ?? "";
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
