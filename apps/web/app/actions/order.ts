"use server";

import { headers } from "next/headers";
import { db, orders, orderItems, consentRecords } from "@aquaflow/database";
import { PDN_CONSENT_VERSION } from "@/lib/legal";
import { auth } from "@/lib/auth";
import {
  submitSiteOrderToBot,
  hasBotApiCredentials,
  type SiteOrderItemInput,
} from "@/lib/bot-api";
import { getCatalogProducts } from "@/lib/catalog";
import { products as staticProducts } from "@/lib/data";
import { firstIssueMessage, orderFormSchema } from "@/lib/validation";

function phoneToSyntheticClientId(phone: string): number {
  // Stable negative hash of the phone number. Negative values avoid collisions
  // with real messenger user IDs (MAX bot) which are always positive.
  const digits = phone.replace(/\D/g, "");
  let hash = 0;
  for (let i = 0; i < digits.length; i++) {
    hash = ((hash << 5) - hash + digits.charCodeAt(i)) | 0;
  }
  return hash ? -Math.abs(hash) : -1;
}

interface CartLine {
  productId: string;
  quantity: number;
}

// `options.clientId` lets the MAX mini app pass the validated MAX user id as
// the bot client_id (the site itself keeps resolving it from the session or
// the phone). Omitted → behaviour is unchanged for every existing caller.
export async function createOrder(
  formData: FormData,
  options?: { clientId?: number }
) {
  const name = String(formData.get("name") ?? "");
  const phone = String(formData.get("phone") ?? "");
  const address = String(formData.get("address") ?? "");
  const apartment = String(formData.get("apartment") ?? "") || undefined;
  const floor = String(formData.get("floor") ?? "") || undefined;
  const scheduledAt = String(formData.get("scheduledAt") ?? "");
  const comment = String(formData.get("comment") ?? "") || undefined;
  // Отдельное согласие на обработку ПД (ст. 9 152-ФЗ) — чекбокс обязателен.
  const consent = formData.get("consent") === "1";

  // Cart lines arrive as a JSON-encoded array (order page cart) OR, for the
  // legacy single-product hero form, as productId + quantity fields.
  let cartLines: CartLine[] = [];
  const itemsRaw = formData.get("items");
  if (typeof itemsRaw === "string" && itemsRaw.trim()) {
    try {
      const parsed = JSON.parse(itemsRaw) as CartLine[];
      if (Array.isArray(parsed)) cartLines = parsed;
    } catch {
      return { success: false, message: "Некорректный состав корзины" };
    }
  } else {
    const productId = String(formData.get("productId") ?? "");
    const quantity = Number(formData.get("quantity") ?? 0);
    if (productId && quantity > 0) {
      cartLines = [{ productId, quantity }];
    }
  }

  // --- server-side validation (zod, п.06) ---
  const parsed = orderFormSchema.safeParse({
    name,
    phone,
    address,
    apartment,
    floor,
    scheduledAt,
    comment,
    consent,
  });
  if (!parsed.success) {
    return {
      success: false,
      message: firstIssueMessage(parsed.error, {
        consent:
          "Необходимо дать согласие на обработку персональных данных (отметьте чекбокс под формой)",
        name: "Укажите имя",
        phone: "Введите корректный телефон",
        address: "Укажите адрес доставки",
        scheduledAt: "Выберите дату доставки",
        comment: "Комментарий слишком длинный",
        apartment: "Слишком длинный номер квартиры",
        floor: "Слишком длинный номер этажа",
      }),
    };
  }

  // --- basic validation ---
  if (!consent)
    return {
      success: false,
      message:
        "Необходимо дать согласие на обработку персональных данных (отметьте чекбокс под формой)",
    };
  if (name.trim().length < 2) return { success: false, message: "Укажите имя" };
  if (!/^\+?[\d\s()-]{10,}$/.test(phone))
    return { success: false, message: "Введите корректный телефон" };
  if (address.trim().length < 5)
    return { success: false, message: "Укажите адрес доставки" };
  if (!scheduledAt) return { success: false, message: "Выберите дату доставки" };
  if (cartLines.length === 0)
    return { success: false, message: "Добавьте хотя бы один товар" };
  for (const line of cartLines) {
    if (!line.productId || line.quantity < 1 || line.quantity > 50)
      return { success: false, message: "Проверьте количество товаров" };
  }

  const catalog = await getCatalogProducts();
  const resolveProduct = (idOrSlug: string) =>
    catalog.find((p) => p.id === idOrSlug || p.slug === idOrSlug) ||
    catalog.find((p) => p.name.toLowerCase().includes(idOrSlug.toLowerCase()));

  const resolved = cartLines
    .map((line) => {
      const product = resolveProduct(line.productId);
      if (!product) return null;
      return { product, quantity: line.quantity };
    })
    .filter((x): x is { product: NonNullable<ReturnType<typeof resolveProduct>>; quantity: number } => x !== null);

  if (resolved.length === 0) {
    return { success: false, message: "Продукты не найдены" };
  }

  const total = resolved.reduce(
    (sum, it) => sum + it.product.price * it.quantity,
    0
  );

  const session = await auth.api.getSession({ headers: await headers() });
  const sessionClientId = session?.user?.clientId;
  const clientId =
    options?.clientId ??
    (sessionClientId ? Number(sessionClientId) : phoneToSyntheticClientId(phone));

  // 1. Forward to the bot FIRST — the bot validates the delivery zone (Yandex
  //    geocoder), persists the order in its DB, notifies managers and writes
  //    Google Sheets. On a zone rejection nothing must be saved, so we surface
  //    the error to the customer and stop here. Other bot failures are
  //    best-effort: the order is still saved locally (site remains available
  //    during a bot outage).
  if (hasBotApiCredentials()) {
    const botItems: SiteOrderItemInput[] = resolved.map((it) => ({
      name: it.product.name,
      quantity: it.quantity,
      price: Math.round(it.product.price / 100), // cents → rubles
      category: it.product.category,
      water_type: it.product.water_type,
    }));
    const botResult = await submitSiteOrderToBot({
      client_id: clientId,
      data_delivery: scheduledAt,
      client_name: name,
      client_address: address,
      number: phone,
      apartment,
      floor,
      comment,
      items: botItems,
    });
    if (botResult.ok) {
    } else if (botResult.error && /Адрес не входит/.test(botResult.error)) {
      // The bot rejected the address as outside the delivery zone (zone check
      // lives in the bot's /api/site-order handler).
      return {
        success: false,
        message:
          "К сожалению, этот адрес не входит в зону доставки. Мы доставляем в Краснодаре и ближайших населённых пунктах (Яблоновский, Новая Адыгея и др.). Проверьте адрес доставки.",
      };
    } else {
      console.error("[order] bot forward failed (order still saved):", botResult.error);
    }
  }

  // 2. Persist order to the site DB — the site-side record for the cabinet.
  let savedOrderId: string;
  let demo = false;
  try {
    const scheduledDate = new Date(scheduledAt);

    const [order] = await db
      .insert(orders)
      .values({
        userId: session?.user?.id ?? null,
        status: "pending",
        total,
        scheduledAt: scheduledDate,
        paymentStatus: "pending",
        contactName: name.trim() || null,
        contactPhone: phone.trim() || null,
        contactAddress:
          [address.trim(), apartment && `кв. ${apartment}`, floor && `эт. ${floor}`]
            .filter(Boolean)
            .join(", ") || null,
      })
      .returning({ id: orders.id });

    for (const it of resolved) {
      const staticProduct =
        staticProducts.find(
          (p) => p.slug === it.product.slug || p.id === it.product.id
        ) || null;
      await db.insert(orderItems).values({
        orderId: order.id,
        productId: staticProduct?.id ?? it.product.id,
        quantity: it.quantity,
        price: it.product.price,
      });
    }

    savedOrderId = order.id;

    // Лог факта согласия (ст. 9 152-ФЗ): версия текста, IP, User-Agent.
    // Отказ лога не должен ронять заказ.
    try {
      const h = await headers();
      const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || null;
      const ua = h.get("user-agent") || null;
      await db.insert(consentRecords).values({
        kind: "order",
        version: PDN_CONSENT_VERSION,
        ip,
        userAgent: ua,
      });
    } catch (err) {
      console.error("Consent log failed (order kept):", err);
    }
  } catch (err) {
    console.error("Order DB insert failed (demo mode):", err);
    savedOrderId = `demo-${Math.random().toString(36).slice(2, 10)}`;
    demo = true;
  }

  const orderLabel = savedOrderId.slice(0, 8);
  const message = demo
    ? `Демо-заказ №${orderLabel} принят. В production он будет сохранён в базе сайта.`
    : `Заказ №${orderLabel} создан. Мы свяжемся с вами по телефону ${phone}.`;

  return {
    success: true,
    orderId: savedOrderId,
    demo,
    message,
  };
}