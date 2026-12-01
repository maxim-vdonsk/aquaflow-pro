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
import { firstIssueMessage, orderDraftSchema } from "@/lib/validation";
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

  const parsed = orderDraftSchema.safeParse(body);
  if (!parsed.success) {
    const quantityIssue = parsed.error.issues.find((issue) => issue.path[1] === "quantity");
    const message = quantityIssue
      ? "Проверьте количество товаров"
      : firstIssueMessage(parsed.error, {
          consent: "Отметьте согласие на обработку персональных данных",
          name: "Укажите имя",
          phone: "Введите корректный телефон",
          address: "Укажите адрес: город, улица, дом",
          scheduledAt:
            "Выбранная дата доставки недоступна. Пожалуйста, выберите другую дату.",
          items: "Добавьте хотя бы один товар",
        });
    return NextResponse.json({ ok: false, message }, { status: 400 });
  }

  const data = parsed.data;
  const name = data.name;
  const phone = data.phone;
  const address = data.address;
  const apartment = data.apartment ?? "";
  const floor = data.floor ?? "";
  const scheduledAt = data.scheduledAt;
  const comment = data.comment ?? "";
  const consent = true; // schema rejects a missing/false consent

  if (!isDeliveryDateAllowed(scheduledAt)) {
    return NextResponse.json(
      {
        ok: false,
        message: "Выбранная дата доставки недоступна. Пожалуйста, выберите другую дату.",
      },
      { status: 400 }
    );
  }

  const cartLines = data.items.map((line) => ({
    productId: line.productId,
    quantity: line.quantity,
  }));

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
