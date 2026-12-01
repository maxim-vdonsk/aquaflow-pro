"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { formatRub } from "@/lib/maxapp";
import type { PaidOrder } from "./types";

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

export function DoneScreen({
  order,
  onHome,
}: {
  order: PaidOrder;
  onHome: () => void;
}) {
  const orderNumber = order.orderId.slice(0, 8).toUpperCase();

  return (
    <main className="flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-6">
      <div className="rounded-[20px] bg-white p-5 text-center shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#E7F6EE]">
          <CheckCircle2 className="h-8 w-8 text-[#0E9F6E]" />
        </div>
        <h1 className="mt-3 text-xl font-bold text-[#0B1B33]">
          Оплата получена. Заказ №{orderNumber} принят
        </h1>
        <p className="mt-1 text-sm text-[#5E6B7D]">
          Доставка {formatDeliveryDate(order.deliveryDate)}
        </p>
        <p className="mt-3 text-sm text-[#5E6B7D]">
          Менеджер свяжется с вами для подтверждения.
        </p>
      </div>

      <div className="mt-3 rounded-[20px] bg-white p-4 shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
        <h2 className="text-sm font-bold text-[#0B1B33]">Состав заказа</h2>
        <ul className="mt-2 flex flex-col gap-1.5">
          {order.items.map((item) => (
            <li
              key={item.name}
              className="flex items-baseline justify-between gap-3 text-sm text-[#0B1B33]"
            >
              <span className="min-w-0">
                {item.name}
                <span className="text-[#5E6B7D]"> × {item.quantity}</span>
              </span>
              <span className="shrink-0 font-semibold">
                {formatRub(item.priceRub * 100 * item.quantity)}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-baseline justify-between border-t border-[#EBF1F9] pt-3">
          <span className="text-sm font-semibold text-[#5E6B7D]">Итого</span>
          <span className="text-lg font-bold text-[#0B1B33]">{formatRub(order.total)}</span>
        </div>
      </div>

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
