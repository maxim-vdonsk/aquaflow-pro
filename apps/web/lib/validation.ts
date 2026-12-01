// Server-side validation schemas (п.06). Client checks stay in the forms; these
// run on every API route / server action that accepts user input, so a direct
// POST without the UI cannot smuggle oversized strings, bad dates or a
// missing consent. Prices are NOT part of any schema: they come from the
// server catalog only.

import { z } from "zod";

const PHONE_RE = /^\+?[\d\s()-]+$/;

// п.07: управляющие символы (кроме \n и \t) вырезаем на входе. Текст
// сохраняется как текст (React экранирует), в markdown бота скобки
// обезвреживает мост.
const stripControl = (value: string) =>
  value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

/** Digits 10..15, optional leading + and human separators — E.164-compatible. */
export const phoneSchema = z
  .string()
  .trim()
  .max(25, "Телефон слишком длинный")
  .refine((value) => PHONE_RE.test(value), "Введите корректный телефон")
  .refine((value) => {
    const digits = value.replace(/\D/g, "");
    return digits.length >= 10 && digits.length <= 15;
  }, "Введите корректный телефон");

export const nameSchema = z
  .string()
  .trim()
  .min(2, "Укажите имя")
  .max(100, "Имя слишком длинное")
  .transform(stripControl);

export const addressSchema = z
  .string()
  .trim()
  .min(5, "Укажите адрес: город, улица, дом")
  .max(300, "Адрес слишком длинный")
  .transform(stripControl);

export const shortTextSchema = (max: number) =>
  z.string().trim().max(max).transform(stripControl);

export const commentSchema = z
  .string()
  .trim()
  .max(500, "Комментарий слишком длинный")
  .transform(stripControl);

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Выберите дату доставки");

export const cartItemSchema = z.object({
  productId: z.string().trim().min(1).max(128),
  quantity: z.coerce.number().int().min(1).max(50),
});

export const cartItemsSchema = z
  .array(cartItemSchema)
  .min(1, "Добавьте хотя бы один товар")
  .max(20);

export const initDataSchema = z.string().max(8192);

export const consentSchema = z.union([z.literal(true), z.literal("1")]);

export const orderDraftSchema = z.object({
  initData: initDataSchema.optional(),
  name: nameSchema,
  phone: phoneSchema,
  address: addressSchema,
  apartment: shortTextSchema(20).optional(),
  floor: shortTextSchema(10).optional(),
  scheduledAt: isoDateSchema,
  comment: commentSchema.optional(),
  consent: consentSchema,
  items: cartItemsSchema,
});

export const orderFormSchema = z.object({
  name: nameSchema,
  phone: phoneSchema,
  address: addressSchema,
  apartment: shortTextSchema(20).optional(),
  floor: shortTextSchema(10).optional(),
  scheduledAt: isoDateSchema,
  comment: commentSchema.optional(),
  consent: z.literal(true),
});

export const orderSchema = z.object({
  initData: initDataSchema.optional(),
  name: nameSchema,
  phone: phoneSchema,
  address: addressSchema,
  apartment: shortTextSchema(20).optional(),
  floor: shortTextSchema(10).optional(),
  scheduledAt: isoDateSchema,
  comment: commentSchema.optional(),
  consent: consentSchema,
  items: cartItemsSchema,
});

/** Map a zod failure to the customer-facing message (first bad field). */
export function firstIssueMessage(
  error: z.ZodError,
  messages: Record<string, string>
): string {
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "");
    if (messages[field]) return messages[field];
  }
  return "Проверьте данные заказа";
}
