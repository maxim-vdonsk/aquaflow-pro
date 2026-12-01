"use client";

import * as React from "react";
import type { MaxAppProduct } from "@/lib/maxapp";
import { CatalogScreen } from "./catalog-screen";
import { CheckoutScreen } from "./checkout-screen";
import { DoneScreen } from "./done-screen";
import type { CheckoutPayload, DoneOrder, OrderLine } from "./types";

type Step = "catalog" | "checkout" | "done";

export function MaxApp({
  products,
  paymentsEnabled,
}: {
  products: MaxAppProduct[];
  paymentsEnabled: boolean;
}) {
  const [step, setStep] = React.useState<Step>("catalog");
  const [qty, setQty] = React.useState<Record<string, number>>({});
  const [initData, setInitData] = React.useState("");
  const [inMax, setInMax] = React.useState(false);
  const [firstName, setFirstName] = React.useState("");
  const [placing, setPlacing] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [order, setOrder] = React.useState<DoneOrder | null>(null);

  // The bridge script may load after hydration — poll it briefly, then give up
  // and stay in browser mode (no initData → order allowed like the site).
  React.useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    const read = () => {
      if (cancelled) return;
      const webApp = window.WebApp;
      if (webApp) {
        webApp.ready?.();
        setInMax(true);
        if (typeof webApp.initData === "string") setInitData(webApp.initData);
        const name = webApp.initDataUnsafe?.user?.first_name;
        if (typeof name === "string") setFirstName(name);
        return;
      }
      if (attempts < 20) {
        attempts += 1;
        window.setTimeout(read, 150);
      }
    };
    read();
    return () => {
      cancelled = true;
    };
  }, []);

  // Native MAX back button: only on the checkout screen.
  React.useEffect(() => {
    const backButton = window.WebApp?.BackButton;
    if (!backButton) return;
    if (step !== "checkout") {
      backButton.hide();
      return;
    }
    const onBack = () => setStep("catalog");
    backButton.show();
    backButton.onClick(onBack);
    return () => {
      backButton.offClick(onBack);
      backButton.hide();
    };
  }, [step]);

  const lines = React.useMemo<OrderLine[]>(
    () =>
      products.flatMap((product) => {
        const quantity = qty[product.id] ?? 0;
        return quantity > 0 ? [{ product, quantity }] : [];
      }),
    [products, qty]
  );
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const total = lines.reduce(
    (sum, line) => sum + line.product.price * line.quantity,
    0
  );

  const setQuantity = React.useCallback((id: string, value: number) => {
    const next = Math.max(0, Math.min(50, Math.floor(value) || 0));
    setQty((previous) => ({ ...previous, [id]: next }));
  }, []);

  const goCheckout = () => {
    if (count === 0) return;
    setServerError(null);
    setStep("checkout");
    window.scrollTo(0, 0);
  };

  const placeOrder = React.useCallback(
    async (payload: CheckoutPayload) => {
      if (placing) return;
      setPlacing(true);
      setServerError(null);
      try {
        const response = await fetch("/api/maxapp/order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            initData,
            items: lines.map((line) => ({
              productId: line.product.id,
              quantity: line.quantity,
            })),
          }),
        });
        const data = (await response.json()) as {
          ok?: boolean;
          message?: string;
          orderId?: string;
          demo?: boolean;
        };
        if (!response.ok || !data.ok || !data.orderId) {
          setServerError(
            data.message ?? "Не удалось создать заказ. Попробуйте ещё раз."
          );
          return;
        }
        setOrder({
          orderId: data.orderId,
          demo: Boolean(data.demo),
          total,
          deliveryDate: payload.scheduledAt,
          items: lines,
        });
        setQty({});
        setStep("done");
        window.scrollTo(0, 0);
      } catch {
        setServerError("Нет связи с сервером. Проверьте интернет и попробуйте снова.");
      } finally {
        setPlacing(false);
      }
    },
    [initData, lines, placing, total]
  );

  const goHome = () => {
    setOrder(null);
    setServerError(null);
    setStep("catalog");
    window.scrollTo(0, 0);
  };

  return (
    <div
      className="fixed inset-0 flex flex-col overflow-hidden bg-[#F2F7FD] text-[#0B1B33]"
      style={{ fontFamily: "var(--font-heading), system-ui, sans-serif" }}
    >
      <div className="flex h-full w-full flex-col overflow-hidden">
        {step === "catalog" && (
          <CatalogScreen
            products={products}
            qty={qty}
            count={count}
            total={total}
            onSetQty={setQuantity}
            onCheckout={goCheckout}
          />
        )}
        {step === "checkout" && (
          <CheckoutScreen
            lines={lines}
            total={total}
            initialName={firstName}
            canShareContact={inMax}
            placing={placing}
            serverError={serverError}
            onBack={() => setStep("catalog")}
            onPlaceOrder={placeOrder}
          />
        )}
        {step === "done" && order && (
          <DoneScreen
            order={order}
            paymentsEnabled={paymentsEnabled}
            initData={initData}
            onHome={goHome}
          />
        )}
      </div>
    </div>
  );
}
