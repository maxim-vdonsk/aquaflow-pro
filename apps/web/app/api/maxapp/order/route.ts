// Order endpoint for the MAX mini app (/maxapp).
// - Inside MAX the client sends `window.WebApp.initData`; the signature is
//   verified here and the MAX user id becomes the bot client_id.
// - Opened in a plain browser there is no initData: ordering is allowed like
//   the regular site (synthetic client id from the phone) and marked as such.
// The actual order is created by the existing createOrder() server action.

import { NextResponse } from "next/server";
import { createOrder } from "@/app/actions/order";
import { validateMaxInitData } from "@/lib/max-init-data";
import { isDeliveryDateAllowed } from "@/lib/maxapp-dates";

export const runtime = "nodejs";

interface OrderRequestBody {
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

export async function POST(request: Request) {
  let body: OrderRequestBody | null = null;
  try {
    body = (await request.json()) as OrderRequestBody;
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
      // Log the reason, not the payload (initData is personal data).
      console.warn("[maxapp/order] initData rejected:", check.reason);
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

  const items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
  const cartLines = items.map((item) => {
    const record = item as { productId?: unknown; quantity?: unknown };
    return {
      productId: asString(record.productId),
      quantity: Number(record.quantity),
    };
  });

  const scheduledAt = asString(body.scheduledAt).trim();
  if (!isDeliveryDateAllowed(scheduledAt)) {
    return NextResponse.json(
      {
        ok: false,
        message: "Выбранная дата доставки недоступна. Пожалуйста, выберите другую дату.",
      },
      { status: 400 }
    );
  }

  const comment = asString(body.comment).trim();
  const sourceNote =
    source === "max"
      ? "Источник: мини-приложение MAX"
      : "Источник: мини-приложение MAX (браузер)";

  const formData = new FormData();
  formData.set("name", asString(body.name));
  formData.set("phone", asString(body.phone));
  formData.set("address", asString(body.address));
  const apartment = asString(body.apartment);
  const floor = asString(body.floor);
  if (apartment) formData.set("apartment", apartment);
  if (floor) formData.set("floor", floor);
  formData.set("scheduledAt", scheduledAt);
  formData.set("comment", [comment, sourceNote].filter(Boolean).join("\n"));
  formData.set("consent", body.consent === true || body.consent === "1" ? "1" : "0");
  formData.set("items", JSON.stringify(cartLines));

  try {
    const result = await createOrder(
      formData,
      clientId !== undefined ? { clientId } : undefined
    );
    return NextResponse.json(
      { ...result, ok: result.success, source },
      { status: result.success ? 200 : 400 }
    );
  } catch (err) {
    console.error("[maxapp/order] createOrder failed:", err);
    return NextResponse.json(
      { ok: false, message: "Не удалось создать заказ. Попробуйте ещё раз." },
      { status: 500 }
    );
  }
}
