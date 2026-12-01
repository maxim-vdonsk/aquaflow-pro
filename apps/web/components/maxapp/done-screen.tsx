"use client";

import * as React from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { formatRub } from "@/lib/maxapp";
import type { DoneOrder } from "./types";

const dateFmt = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

function formatDeliveryDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return dateFmt.format(new Date(year, month - 1, day));
}

type PayState = "idle" | "loading" | "awaiting" | "paid" | "failed";

export function DoneScreen({
  order,
  paymentsEnabled,
  initData,
  onHome,
}: {
  order: DoneOrder;
  paymentsEnabled: boolean;
  initData: string;
  onHome: () => void;
}) {
  const [payState, setPayState] = React.useState<PayState>("idle");
  const [payMessage, setPayMessage] = React.useState<string | null>(null);

  const orderNumber = order.orderId.slice(0, 8).toUpperCase();
  const canPay = paymentsEnabled && !order.demo;

  const startPayment = async () => {
    if (payState === "loading") return;
    setPayState("loading");
    setPayMessage(null);
    try {
      const response = await fetch("/api/maxapp/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.orderId, initData }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        confirmationUrl?: string | null;
        message?: string | null;
      };
      if (!response.ok || !data.ok || !data.confirmationUrl) {
        setPayState("failed");
        setPayMessage(data.message ?? "Оплатите при получении — менеджер свяжется с вами.");
        return;
      }
      setPayState("awaiting");
      const webApp = window.WebApp;
      if (webApp) {
        // Requires a user gesture — this call runs from the button click.
        webApp.openLink(data.confirmationUrl);
        setPayMessage("Открыли страницу оплаты. Вернитесь сюда после оплаты и нажмите «Проверить оплату».");
      } else {
        window.location.href = data.confirmationUrl;
      }
    } catch {
      setPayState("failed");
      setPayMessage("Нет связи с сервером. Оплатите при получении.");
    }
  };

  const checkPayment = async () => {
    setPayState("loading");
    setPayMessage(null);
    try {
      const response = await fetch(
        `/api/maxapp/pay?order_id=${encodeURIComponent(order.orderId)}`
      );
      const data = (await response.json()) as {
        ok?: boolean;
        paymentStatus?: string;
        message?: string;
      };
      if (!response.ok || !data.ok) {
        setPayState("awaiting");
        setPayMessage(data.message ?? "Не удалось проверить оплату. Попробуйте ещё раз.");
        return;
      }
      if (data.paymentStatus === "paid") {
        setPayState("paid");
        setPayMessage("Оплата получена. Спасибо!");
      } else if (data.paymentStatus === "failed") {
        setPayState("failed");
        setPayMessage("Платёж не прошёл. Попробуйте ещё раз или оплатите при получении.");
      } else {
        setPayState("awaiting");
        setPayMessage("Оплата ещё не подтверждена. Обычно это занимает несколько секунд.");
      }
    } catch {
      setPayState("awaiting");
      setPayMessage("Нет связи с сервером. Попробуйте ещё раз.");
    }
  };

  return (
    <main className="flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-6">
      <div className="rounded-[20px] bg-white p-5 text-center shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#E7F6EE]">
          <CheckCircle2 className="h-8 w-8 text-[#0E9F6E]" />
        </div>
        <h1 className="mt-3 text-xl font-bold text-[#0B1B33]">
          Заказ №{orderNumber} принят
        </h1>
        <p className="mt-1 text-sm text-[#5E6B7D]">
          Доставка {formatDeliveryDate(order.deliveryDate)}
        </p>
        <p className="mt-3 text-sm text-[#5E6B7D]">
          Менеджер свяжется с вами для подтверждения. Оплата — при получении
          {canPay ? " или онлайн сейчас" : ""}.
        </p>
      </div>

      <div className="mt-3 rounded-[20px] bg-white p-4 shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
        <h2 className="text-sm font-bold text-[#0B1B33]">Состав заказа</h2>
        <ul className="mt-2 flex flex-col gap-1.5">
          {order.items.map((line) => (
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
          <span className="text-lg font-bold text-[#0B1B33]">{formatRub(order.total)}</span>
        </div>
      </div>

      {payMessage && (
        <p className="mt-3 rounded-xl bg-[#EFF6FF] px-4 py-3 text-sm text-[#1E3A5F]">
          {payMessage}
        </p>
      )}

      {canPay && (
        <div className="mt-3 flex flex-col gap-2">
          {payState !== "paid" && (
            <button
              type="button"
              onClick={startPayment}
              disabled={payState === "loading"}
              className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#0068D0] text-base font-bold text-white disabled:bg-[#8FB4DC]"
            >
              {payState === "loading" && <Loader2 className="h-5 w-5 animate-spin" />}
              {payState === "awaiting" ? "Оплатить ещё раз" : "Оплатить онлайн"}
            </button>
          )}
          {payState === "awaiting" && (
            <button
              type="button"
              onClick={checkPayment}
              className="h-[48px] w-full rounded-2xl border border-[#0068D0] text-sm font-bold text-[#0068D0]"
            >
              Проверить оплату
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onHome}
        className="mt-4 h-[52px] w-full rounded-2xl border border-[#DCE7F4] bg-white text-base font-bold text-[#0B1B33]"
      >
        На главную
      </button>

      <p className="mt-6 text-center text-xs text-[#8A97A8]">
        ОбуховЪ · Сервис доставки воды
      </p>
    </main>
  );
}
