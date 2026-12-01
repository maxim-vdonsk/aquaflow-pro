import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { getCatalogProducts } from "@/lib/catalog";
import { isPaymentsEnabled } from "@/lib/settings";
import { toMaxAppProducts } from "@/lib/maxapp";
import { OPERATOR } from "@/lib/legal";
import { MaxApp } from "@/components/maxapp/max-app";

// Prices come from the live bot catalog, so never prerender/cache this page.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "ОбуховЪ — доставка воды" },
  description:
    "Заказ питьевой воды 19 л с доставкой по Краснодару и Адыгее. Каталог, оформление и оплата в мини-приложении MAX.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0068D0",
};

export default async function MaxAppPage() {
  const [catalog, paymentsEnabled] = await Promise.all([
    getCatalogProducts(),
    // No DB (local dev) → keep the button hidden instead of crashing the page.
    isPaymentsEnabled().catch(() => false),
  ]);
  const products = toMaxAppProducts(catalog);

  return (
    <>
      <Script src="https://st.max.ru/js/max-web-app.js" strategy="afterInteractive" />
      <MaxApp
        products={products}
        paymentsEnabled={paymentsEnabled}
        supportPhone={OPERATOR.phone}
      />
    </>
  );
}
