"use client";

import * as React from "react";
import { ArrowLeft, Loader2, Lock } from "lucide-react";
import { formatRub } from "@/lib/maxapp";
import type { PaidOrder, PaymentInfo } from "./types";

type PayStatus = "waiting" | "checking" | "failed";

// After returning from the YooKassa checkout the webhook creates the order;
// this screen polls the draft status every 3 s for up to 60 s.
export function PaymentScreen({
  payment,
  supportPhone,
  onPaid,
  onBack,
}: {
  payment: PaymentInfo;
  supportPhone: string;
  onPaid: (order: PaidOrder) => void;
  onBack: () => void;
}) {
  const [status, setStatus] = React.useState<PayStatus>("waiting");
  const [message, setMessage] = React.useState<string | null>(
    "Ожидаем подтверждение оплаты. Статус обновится автоматически."
  );
  const [busy, setBusy] = React.useState(false);
  const [pollRound, setPollRound] = React.useState(0);
  const finishedRef = React.useRef(false);
  const onPaidRef = React.useRef(onPaid);
  onPaidRef.current = onPaid;

  const { draftToken, amountCents, deliveryDate, items } = payment;

  const checkPayment = React.useCallback(async (): Promise<boolean> => {
    try {
      const response = await fetch(
        `/api/maxapp/pay?draft=${encodeURIComponent(draftToken)}`,
        { cache: "no-store" }
      );
      const data = (await response.json()) as {
        ok?: boolean;
        paid?: boolean;
        status?: string;
        orderId?: string;
        amountCents?: number;
        deliveryDate?: string;
        items?: Array<{ name: string; quantity: number; priceRub: number }>;
        message?: string;
      };
      if (response.ok && data.ok && data.paid && data.orderId) {
        finishedRef.current = true;
        onPaidRef.current({
          orderId: data.orderId,
          total: data.amountCents ?? amountCents,
          deliveryDate: data.deliveryDate ?? deliveryDate,
          items: data.items ?? items,
        });
        return true;
      }
      if (data.status === "failed") {
        finishedRef.current = true;
        setStatus("failed");
        setMessage("Платёж не прошёл — заказ не создан. Попробуйте оплатить ещё раз.");
        return true;
      }
    } catch {
      // network hiccup: keep polling
    }
    return false;
  }, [draftToken, amountCents, deliveryDate, items]);

  React.useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let ticks = 0;
    const tick = async () => {
      if (cancelled || finishedRef.current) return;
      ticks += 1;
      await checkPayment();
      if (cancelled || finishedRef.current) return;
      if (ticks >= 20) {
        setMessage("Оплата ещё не подтверждена. Нажмите «Проверить оплату».");
        return;
      }
      timer = window.setTimeout(tick, 3000);
    };
    timer = window.setTimeout(tick, 1500);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [checkPayment, pollRound]);

  const openCheckout = (url: string) => {
    const webApp = window.WebApp;
    if (webApp) {
      // Requires a user gesture — called from the button click.
      webApp.openLink(url);
      setMessage(
        "Открыли страницу оплаты. После оплаты вернитесь сюда — статус обновится автоматически."
      );
    } else {
      window.location.href = url;
    }
  };

  const startPayment = async (forceNew: boolean) => {
    if (busy) return;
    setStatus("waiting");
    setMessage(null);
    let url = forceNew ? null : payment.confirmationUrl;
    if (!url) {
      setBusy(true);
      try {
        const response = await fetch("/api/maxapp/pay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ draft: draftToken }),
        });
        const data = (await response.json()) as {
          ok?: boolean;
          paid?: boolean;
          confirmationUrl?: string | null;
          message?: string;
        };
        if (data.paid) {
          await checkPayment();
          return;
        }
        if (!response.ok || !data.ok || !data.confirmationUrl) {
          setStatus("failed");
          setMessage(
            data.message ?? "Не удалось открыть оплату. Попробуйте позже или позвоните нам."
          );
          return;
        }
        url = data.confirmationUrl;
      } catch {
        setStatus("failed");
        setMessage("Нет связи с сервером. Проверьте интернет и попробуйте снова.");
        return;
      } finally {
        setBusy(false);
      }
    }
    openCheckout(url);
    setPollRound((round) => round + 1);
  };

  const manualCheck = async () => {
    if (status === "checking") return;
    setStatus("checking");
    setMessage("Проверяем оплату…");
    const paid = await checkPayment();
    if (!paid) {
      setStatus("waiting");
      setMessage(
        "Оплата ещё не подтверждена. Если вы только что оплатили — подождите несколько секунд и проверьте снова."
      );
    }
  };

  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 flex items-center gap-2 bg-[#0068D0] px-3 pb-3 pt-[max(12px,env(safe-area-inset-top))] text-white">
        <button
          type="button"
          onClick={onBack}
          aria-label="Назад к оформлению"
          className="flex h-11 w-11 items-center justify-center rounded-full active:bg-white/15"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-base font-bold">Оплата заказа</h1>
      </header>

      <main className="flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="rounded-[20px] bg-white p-5 text-center shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#EAF2FB]">
            <Lock className="h-7 w-7 text-[#0068D0]" />
          </div>
          <p className="mt-3 text-sm text-[#5E6B7D]">К оплате</p>
          <p className="mt-1 text-3xl font-bold text-[#0B1B33]">
            {amountCents > 0 ? formatRub(amountCents) : "—"}
          </p>
          <p className="mt-2 text-xs text-[#8A97A8]">Заказ будет принят после успешной оплаты</p>
        </div>

        {items.length > 0 && (
          <div className="mt-3 rounded-[20px] bg-white p-4 shadow-[0_6px_24px_rgba(10,38,70,0.08)]">
            <h2 className="text-sm font-bold text-[#0B1B33]">Состав заказа</h2>
            <ul className="mt-2 flex flex-col gap-1.5">
              {items.map((item) => (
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
          </div>
        )}

        {message && (
          <p className="mt-3 rounded-xl bg-[#EFF6FF] px-4 py-3 text-sm text-[#1E3A5F]">
            {message}
          </p>
        )}

        <div className="mt-3 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => startPayment(status === "failed")}
            disabled={busy}
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#0068D0] text-base font-bold text-white disabled:bg-[#8FB4DC]"
          >
            {busy && <Loader2 className="h-5 w-5 animate-spin" />}
            {status === "failed"
              ? "Оплатить ещё раз"
              : amountCents > 0
                ? `Оплатить · ${formatRub(amountCents)}`
                : "Оплатить"}
          </button>
          <button
            type="button"
            onClick={manualCheck}
            className="h-[48px] w-full rounded-2xl border border-[#0068D0] text-sm font-bold text-[#0068D0]"
          >
            Проверить оплату
          </button>
        </div>

        <p className="mt-4 text-center text-xs text-[#8A97A8]">
          {supportPhone ? `Вопросы по оплате: ${supportPhone}` : "ОбуховЪ · Сервис доставки воды"}
        </p>
      </main>
    </div>
  );
}
