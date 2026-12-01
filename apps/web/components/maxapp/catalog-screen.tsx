"use client";

import { Minus, Plus } from "lucide-react";
import { formatRub, type MaxAppProduct } from "@/lib/maxapp";

export function CatalogScreen({
  products,
  qty,
  count,
  total,
  onSetQty,
  onCheckout,
}: {
  products: MaxAppProduct[];
  qty: Record<string, number>;
  count: number;
  total: number;
  onSetQty: (id: string, quantity: number) => void;
  onCheckout: () => void;
}) {
  return (
    <>
      <header className="shrink-0 bg-[#0068D0] px-5 pb-5 pt-[max(20px,env(safe-area-inset-top))] text-white">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/logo-white.svg"
            alt="ОбуховЪ"
            className="h-11 w-auto"
            width={110}
            height={48}
          />
          <div className="min-w-0">
            <p className="text-xs leading-tight text-white/80">Сервис доставки воды</p>
          </div>
        </div>
        <p className="mt-4 text-sm text-white/90">
          Питьевая вода 19 л · Краснодар и Адыгея
        </p>
      </header>

      <main className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <h1 className="mb-3 text-sm font-bold text-[#0B1B33]">Вода в бутылях 19 л</h1>

        {products.length === 0 ? (
          <p className="rounded-[20px] bg-white p-5 text-sm text-[#5E6B7D]">
            Каталог временно недоступен. Попробуйте обновить через минуту.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {products.map((product) => {
              const quantity = qty[product.id] ?? 0;
              return (
                <li
                  key={product.id}
                  className="rounded-[20px] bg-white p-3 shadow-[0_6px_24px_rgba(10,38,70,0.08)]"
                >
                  <div className="flex gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={product.photo}
                      alt={product.name}
                      className="h-[88px] w-[88px] shrink-0 rounded-2xl bg-[#EAF2FB] object-cover"
                      width={88}
                      height={88}
                      loading="lazy"
                    />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <h2 className="text-[16px] font-bold leading-tight text-[#0B1B33]">
                        {product.name}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#5E6B7D]">19 л</p>
                      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                        <span className="text-[19px] font-bold text-[#0068D0]">
                          {formatRub(product.price)}
                        </span>
                        {quantity > 0 ? (
                          <div className="flex items-center rounded-full bg-[#EAF2FB]">
                            <button
                              type="button"
                              onClick={() => onSetQty(product.id, quantity - 1)}
                              aria-label={`Уменьшить количество: ${product.name}`}
                              className="flex h-11 w-11 items-center justify-center rounded-full text-[#0068D0] active:bg-[#DCEBFB]"
                            >
                              <Minus className="h-5 w-5" />
                            </button>
                            <span className="w-7 text-center text-base font-bold text-[#0B1B33]">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onSetQty(product.id, quantity + 1)}
                              aria-label={`Увеличить количество: ${product.name}`}
                              className="flex h-11 w-11 items-center justify-center rounded-full text-[#0068D0] active:bg-[#DCEBFB]"
                            >
                              <Plus className="h-5 w-5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSetQty(product.id, 1)}
                            className="h-11 rounded-full bg-[#0068D0] px-5 text-sm font-bold text-white active:bg-[#0057AC]"
                          >
                            Добавить
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <p className="mt-6 text-center text-xs text-[#8A97A8]">
          ОбуховЪ · Сервис доставки воды
        </p>
      </main>

      <div className="shrink-0 border-t border-[#DCE7F4] bg-white px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 shadow-[0_-6px_20px_rgba(10,38,70,0.08)]">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-[#5E6B7D]">
              {count > 0 ? `В корзине: ${count} шт` : "Корзина пуста"}
            </p>
            <p className="text-lg font-bold leading-tight text-[#0B1B33]">
              {formatRub(total)}
            </p>
          </div>
          <button
            type="button"
            onClick={onCheckout}
            disabled={count === 0}
            className="h-12 shrink-0 rounded-2xl bg-[#0068D0] px-6 text-base font-bold text-white disabled:bg-[#B7C6D9]"
          >
            Оформить
          </button>
        </div>
      </div>
    </>
  );
}
