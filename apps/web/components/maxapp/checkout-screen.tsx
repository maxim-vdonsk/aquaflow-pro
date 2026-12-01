"use client";

import * as React from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { formatRub } from "@/lib/maxapp";
import {
  deliveryDateOptions,
  earliestDeliveryDate,
  type DeliveryDateOption,
} from "@/lib/maxapp-dates";
import type { CheckoutPayload, OrderLine } from "./types";

const inputClass =
  "h-12 w-full rounded-xl border border-[#DCE7F4] bg-white px-3 text-[15px] text-[#0B1B33] outline-none placeholder:text-[#9AA7B8] focus:border-[#0068D0]";

type DateChoice = DeliveryDateOption["value"];

export function CheckoutScreen({
  lines,
  total,
  initialName,
  canShareContact,
  placing,
  serverError,
  paymentsEnabled,
  supportPhone,
  onBack,
  onPlaceOrder,
}: {
  lines: OrderLine[];
  total: number;
  initialName: string;
  canShareContact: boolean;
  placing: boolean;
  serverError: string | null;
  paymentsEnabled: boolean;
  supportPhone: string;
  onBack: () => void;
  onPlaceOrder: (payload: CheckoutPayload) => void;
}) {
  const [name, setName] = React.useState(initialName);
  const [phone, setPhone] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [apartment, setApartment] = React.useState("");
  const [floor, setFloor] = React.useState("");
  const [comment, setComment] = React.useState("");
  const dateOptions = React.useMemo(() => deliveryDateOptions(), []);
  const minDate = React.useMemo(() => earliestDeliveryDate(), []);
  const [dateChoice, setDateChoice] = React.useState<DateChoice>(
    () => dateOptions[0]?.value ?? "custom"
  );
  const [customDate, setCustomDate] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [contactError, setContactError] = React.useState<string | null>(null);

  // The bridge profile arrives a moment after mount — fill the name once.
  React.useEffect(() => {
    setName((previous) => previous || initialName);
  }, [initialName]);

  const scheduledAt =
    dateChoice === "custom"
      ? customDate
      : dateOptions.find((option) => option.value === dateChoice)?.iso ?? "";

  const shareContact = async () => {
    const webApp = window.WebApp;
    if (!webApp) return;
    setContactError(null);
    try {
      const contact = await webApp.requestContact();
      if (contact.phone) setPhone(contact.phone);
    } catch {
      setContactError("Не удалось получить номер — введите его вручную.");
    }
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (placing) return;
    if (!paymentsEnabled) {
      setError(
        supportPhone
          ? `Онлайн-оплата временно недоступна, заказ пока нельзя оформить. Позвоните нам: ${supportPhone}`
          : "Онлайн-оплата временно недоступна, заказ пока нельзя оформить."
      );
      return;
    }
    if (!consent) {
      setError("Отметьте согласие на обработку персональных данных");
      return;
    }
    if (name.trim().length < 2) {
      setError("Укажите имя");
      return;
    }
    if (!/^\+?[\d\s()-]{10,}$/.test(phone)) {
      setError("Введите корректный телефон");
      return;
    }
    if (address.trim().length < 5) {
      setError("Укажите адрес: город, улица, дом");
      return;
    }
    if (!scheduledAt) {
      setError("Выберите дату доставки");
      return;
    }
    setError(null);
    onPlaceOrder({
      name: name.trim(),
      phone: phone.trim(),
      address: address.trim(),
      apartment: apartment.trim(),
      floor: floor.trim(),
      scheduledAt,
      comment: comment.trim(),
      consent: true,
    });
  };

  const message = error ?? serverError;

  return (
    <>
      <header className="shrink-0 flex items-center gap-2 bg-[#0068D0] px-3 pb-3 pt-[max(12px,env(safe-area-inset-top))] text-white">
        <button
          type="button"
          onClick={onBack}
          aria-label="Назад в каталог"
          className="flex h-11 w-11 items-center justify-center rounded-full active:bg-white/15"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-base font-bold">Оформление заказа</h1>
      </header>

      <form onSubmit={submit} className="flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" noValidate>
        {!paymentsEnabled && (
          <p className="mb-3 rounded-xl bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
            Онлайн-оплата временно недоступна, заказ пока нельзя оформить.
            {supportPhone ? ` Позвоните нам: ${supportPhone}` : ""}
          </p>
        )}

        <div className="rounded-[20px] bg-white p-4 shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
          <h2 className="text-sm font-bold text-[#0B1B33]">Получатель</h2>
          <label className="mt-3 block text-xs font-semibold text-[#5E6B7D]" htmlFor="ma-name">
            Имя
          </label>
          <input
            id="ma-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            placeholder="Как к вам обращаться"
            className={`${inputClass} mt-1`}
          />

          <label className="mt-3 block text-xs font-semibold text-[#5E6B7D]" htmlFor="ma-phone">
            Телефон
          </label>
          <input
            id="ma-phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            inputMode="tel"
            autoComplete="tel"
            placeholder="+7 900 000-00-00"
            className={`${inputClass} mt-1`}
          />
          {canShareContact && (
            <button
              type="button"
              onClick={shareContact}
              className="mt-2 h-11 w-full rounded-xl border border-[#0068D0] text-sm font-bold text-[#0068D0] active:bg-[#EAF2FB]"
            >
              Поделиться контактом
            </button>
          )}
          {contactError && <p className="mt-2 text-xs text-[#C2410C]">{contactError}</p>}
        </div>

        <div className="mt-3 rounded-[20px] bg-white p-4 shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
          <h2 className="text-sm font-bold text-[#0B1B33]">Адрес доставки</h2>
          <label className="mt-3 block text-xs font-semibold text-[#5E6B7D]" htmlFor="ma-address">
            Город, улица, дом
          </label>
          <input
            id="ma-address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            autoComplete="street-address"
            placeholder="Краснодар, ул. Красная, 1"
            className={`${inputClass} mt-1`}
          />
          <div className="mt-3 flex gap-3">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-[#5E6B7D]" htmlFor="ma-apartment">
                Квартира
              </label>
              <input
                id="ma-apartment"
                value={apartment}
                onChange={(event) => setApartment(event.target.value)}
                inputMode="numeric"
                placeholder="12"
                className={`${inputClass} mt-1`}
              />
            </div>
            <div className="flex-1">
              <label className="block text-xs font-semibold text-[#5E6B7D]" htmlFor="ma-floor">
                Этаж
              </label>
              <input
                id="ma-floor"
                value={floor}
                onChange={(event) => setFloor(event.target.value)}
                inputMode="numeric"
                placeholder="5"
                className={`${inputClass} mt-1`}
              />
            </div>
          </div>

          <p className="mt-4 text-xs font-semibold text-[#5E6B7D]">Дата доставки</p>
          <div className="mt-1 flex flex-col gap-2">
            {dateOptions.map((option) => {
              const active = dateChoice === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setDateChoice(option.value)}
                  aria-pressed={active}
                  className={`h-11 w-full rounded-xl border px-3 text-sm font-semibold ${
                    active
                      ? "border-[#0068D0] bg-[#0068D0] text-white"
                      : "border-[#DCE7F4] bg-white text-[#0B1B33]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          {dateChoice === "custom" && (
            <input
              type="date"
              value={customDate}
              min={minDate}
              onChange={(event) => setCustomDate(event.target.value)}
              aria-label="Дата доставки"
              className={`${inputClass} mt-2`}
            />
          )}

          <label className="mt-3 block text-xs font-semibold text-[#5E6B7D]" htmlFor="ma-comment">
            Комментарий
          </label>
          <textarea
            id="ma-comment"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            rows={2}
            placeholder="Подъезд, код, пожелания"
            className="mt-1 w-full rounded-xl border border-[#DCE7F4] bg-white px-3 py-2 text-[15px] text-[#0B1B33] outline-none placeholder:text-[#9AA7B8] focus:border-[#0068D0]"
          />
        </div>

        <div className="mt-3 rounded-[20px] bg-white p-4 shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
          <h2 className="text-sm font-bold text-[#0B1B33]">Ваш заказ</h2>
          <ul className="mt-2 flex flex-col gap-1.5">
            {lines.map((line) => (
              <li
                key={line.product.id}
                className="flex items-baseline justify-between gap-3 text-sm text-[#0B1B33]"
              >
                <span className="min-w-0">
                  {line.product.name}
                  <span className="text-[#5E6B7D]"> × {line.quantity}</span>
                </span>
                <span className="shrink-0 font-semibold">
                  {formatRub(line.product.price * line.quantity)}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-baseline justify-between border-t border-[#EBF1F9] pt-3">
            <span className="text-sm font-semibold text-[#5E6B7D]">Итого</span>
            <span className="text-lg font-bold text-[#0B1B33]">{formatRub(total)}</span>
          </div>
        </div>

        <label className="mt-3 flex items-start gap-3 rounded-[20px] bg-white p-4 shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#0068D0]"
          />
          <span className="text-xs leading-relaxed text-[#5E6B7D]">
            Даю согласие на обработку персональных данных (
            <a href="/consent" target="_blank" rel="noreferrer" className="text-[#0068D0] underline">
              текст согласия
            </a>
            ) и подтверждаю, что ознакомлен с{" "}
            <a href="/privacy" target="_blank" rel="noreferrer" className="text-[#0068D0] underline">
              политикой обработки данных
            </a>
            .
          </span>
        </label>

        {message && (
          <p
            role="alert"
            className="mt-3 rounded-xl bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
          >
            {message}
          </p>
        )}

        <button
          type="submit"
          disabled={placing || !paymentsEnabled}
          className="mt-4 flex h-13 min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#0068D0] text-base font-bold text-white disabled:bg-[#8FB4DC]"
        >
          {placing && <Loader2 className="h-5 w-5 animate-spin" />}
          {placing ? "Переходим к оплате…" : `Перейти к оплате · ${formatRub(total)}`}
        </button>
        <p className="mt-2 text-center text-xs text-[#8A97A8]">
          Заказ будет принят после успешной оплаты
        </p>
      </form>
    </>
  );
}
