// Step 1 of the MAX mini-app order flow: create a DRAFT + YooKassa payment.
// Nothing is sent to the bot bridge and no order row is written here — the
// order is created only by the YooKassa webhook after payment.succeeded.
// The amount is always recomputed from the server catalog, never trusted
// from the client.

import { NextResponse } from "next/server";
import { createPayment } from "@/lib/yookassa";
import { getCatalogProducts } from "@/lib/catalog";
import { isPaymentsEnabled } from "@/lib/settings";
import { validateMaxInitData } from "@/lib/max-init-data";
import { isDeliveryDateAllowed } from "@/lib/maxapp-dates";
import { createDraft, deleteDraft, updateDraftPayment, type DraftLine } from "@/lib/maxapp-drafts";
import { OPERATOR } from "@/lib/legal";

export const runtime = "nodejs";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

interface DraftRequestBody {
  initData?: unknown;
  name?: unknown;
  phone?: unknown;
  address?: unknown;
  apartment?: unknown;
  floor?: unknown;
  scheduledAt?: unknown;
  comment?: unknown;
  consent?: unknown;
  items?: unknown;
}

const asString = (value: unknown): string => (typeof value === "string" ? value : "");

function unavailableMessage(): string {
  const phone = OPERATOR.phone.trim();
  return phone
    ? `Онлайн-оплата временно недоступна, заказ пока нельзя оформить. Позвоните нам: ${phone}`
    : "Онлайн-оплата временно недоступна, заказ пока нельзя оформить. Попробуйте позже.";
}

export async function POST(request: Request) {
  let body: DraftRequestBody | null = null;
  try {
    body = (await request.json()) as DraftRequestBody;
  } catch {
    body = null;
  }
  if (!body) {
    return NextResponse.json({ ok: false, message: "Некорректный запрос" }, { status: 400 });
  }

  const initData = asString(body.initData);
  let clientId: number | undefined;
  let source: "max" | "browser" = "browser";
  if (initData) {
    const check = validateMaxInitData(initData);
    if (!check.ok) {
      console.warn("[maxapp/order-draft] initData rejected:", check.reason);
      return NextResponse.json(
        {
          ok: false,
          message:
            "Не удалось проверить данные MAX. Откройте приложение из чата с ботом и попробуйте снова.",
        },
        { status: 401 }
      );
    }
    source = "max";
    if (check.userId !== null) clientId = check.userId;
  }

  const name = asString(body.name).trim();
  const phone = asString(body.phone).trim();
  const address = asString(body.address).trim();
  const apartment = asString(body.apartment).trim();
  const floor = asString(body.floor).trim();
  const scheduledAt = asString(body.scheduledAt).trim();
  const comment = asString(body.comment).trim();
  const consent = body.consent === true || body.consent === "1";

  if (!consent) {
    return NextResponse.json(
      { ok: false, message: "Отметьте согласие на обработку персональных данных" },
      { status: 400 }
    );
  }
  if (name.length < 2) {
    return NextResponse.json({ ok: false, message: "Укажите имя" }, { status: 400 });
  }
  if (!/^\+?[\d\s()-]{10,}$/.test(phone)) {
    return NextResponse.json({ ok: false, message: "Введите корректный телефон" }, { status: 400 });
  }
  if (address.length < 5) {
    return NextResponse.json(
      { ok: false, message: "Укажите адрес: город, улица, дом" },
      { status: 400 }
    );
  }
  if (!isDeliveryDateAllowed(scheduledAt)) {
    return NextResponse.json(
      {
        ok: false,
        message: "Выбранная дата доставки недоступна. Пожалуйста, выберите другую дату.",
      },
      { status: 400 }
    );
  }

  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
  const cartLines = rawItems.map((item) => {
    const record = item as { productId?: unknown; quantity?: unknown };
    return { productId: asString(record.productId), quantity: Number(record.quantity) };
  });
  if (cartLines.length === 0) {
    return NextResponse.json({ ok: false, message: "Добавьте хотя бы один товар" }, { status: 400 });
  }
  for (const line of cartLines) {
    if (!line.productId || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 50) {
      return NextResponse.json({ ok: false, message: "Проверьте количество товаров" }, { status: 400 });
    }
  }

  if (!(await isPaymentsEnabled().catch(() => false))) {
    return NextResponse.json({ ok: false, message: unavailableMessage() }, { status: 409 });
  }

  const catalog = await getCatalogProducts();
  const lines: DraftLine[] = [];
  for (const line of cartLines) {
    const product =
      catalog.find((p) => p.id === line.productId || p.slug === line.productId) ??
      catalog.find((p) => p.name.toLowerCase().includes(line.productId.toLowerCase()));
    if (!product) continue;
    lines.push({
      productId: product.id,
      name: product.name,
      quantity: line.quantity,
      priceCents: product.price,
    });
  }
  if (lines.length === 0) {
    return NextResponse.json({ ok: false, message: "Продукты не найдены" }, { status: 400 });
  }

  const amountCents = lines.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
  const draft = await createDraft({
    source,
    clientId,
    name,
    phone,
    address,
    apartment,
    floor,
    scheduledAt,
    comment,
    consent,
    lines,
    amountCents,
  });

  const description = "Доставка воды (мини-приложение MAX)";
  try {
    const payment = await createPayment({
      orderUuid: `maxapp-${draft.token}`,
      amountCents,
      description,
      returnUrl: `${APP_URL}/maxapp?paid=${draft.token}`,
      customerContact: phone,
      receiptItems: lines.map((line) => ({
        name: line.name,
        quantity: line.quantity,
        priceCents: line.priceCents,
      })),
      extraMetadata: { source: "maxapp", draft: draft.token },
    });
    if (!payment.confirmationUrl) {
      await deleteDraft(draft.token);
      return NextResponse.json(
        { ok: false, message: "Платёжная платформа не вернула ссылку на оплату. Попробуйте позже." },
        { status: 502 }
      );
    }
    await updateDraftPayment(draft.token, payment.id, payment.confirmationUrl);
    return NextResponse.json({
      ok: true,
      draftToken: draft.token,
      amountCents,
      confirmationUrl: payment.confirmationUrl,
      description,
      items: lines.map((line) => ({
        name: line.name,
        quantity: line.quantity,
        priceRub: Math.round(line.priceCents / 100),
      })),
    });
  } catch (err) {
    await deleteDraft(draft.token).catch(() => undefined);
    console.error("[maxapp/order-draft] createPayment failed:", err);
    return NextResponse.json(
      { ok: false, message: "Не удалось открыть оплату. Попробуйте позже." },
      { status: 502 }
    );
  }
}
