// Pure helpers for the MAX mini app (/maxapp): clean product names, map
// product photos by name, format rubles. No server-only imports — this module
// is used by both the server page and the client components.

export interface MaxAppProduct {
  id: string;
  name: string;
  price: number; // cents, same as the site catalog
  photo: string;
}

// Photo mapping lives here instead of the components (brief §6).
// Matched as lowercase substrings of the cleaned product name.
const PHOTO_RULES: ReadonlyArray<{ match: string; src: string }> = [
  { match: "абаго", src: "/products/abago.jpg" },
  { match: "mountain air", src: "/products/mountain-air.jpg" },
  { match: "хрустальный дождь", src: "/products/hrustalny-dozhd.jpg" },
  { match: "баланс", src: "/products/balance.jpg" },
  { match: "джентау", src: "/products/bottle-blue.jpg" },
  { match: "тара", src: "/products/bottle-blue.jpg" },
  // Static fallback names used when the bot is unreachable.
  { match: "вода питьевая", src: "/products/hrustalny-dozhd.jpg" },
  { match: "premium", src: "/products/balance.jpg" },
];

export const DEFAULT_PRODUCT_PHOTO = "/products/trio.jpg";

// The bot returns names with the price glued on, e.g. "Баланс-380₽" or
// "АБАГО(горная)— 400₽". The mini app shows the price separately.
export function cleanProductName(raw: string): string {
  return raw
    .replace(/\s*[-—–]?\s*\d+\s*(?:₽|руб\.?)\s*$/iu, "")
    .replace(/(\S)\(/gu, "$1 (")
    .replace(/\s+/gu, " ")
    .trim();
}

export function productPhoto(name: string): string {
  const normalized = name.toLowerCase();
  return (
    PHOTO_RULES.find((rule) => normalized.includes(rule.match))?.src ??
    DEFAULT_PRODUCT_PHOTO
  );
}

export function toMaxAppProducts(
  products: ReadonlyArray<{
    id: string;
    name: string;
    price: number;
    category: string;
    // Bot's own name (with the price glued on) — preferred for display.
    botName?: string;
  }>
): MaxAppProduct[] {
  return products
    .filter((product) => product.category === "water")
    .map((product) => {
      const name = cleanProductName(product.botName ?? product.name);
      return {
        id: product.id,
        name,
        price: product.price,
        photo: productPhoto(name),
      };
    });
}

const rubFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

export function formatRub(cents: number): string {
  return `${rubFmt.format(Math.round(cents / 100))} ₽`;
}
