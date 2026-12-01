import type { NextConfig } from "next";

// Security headers (п.13). CSP allows exactly what the app needs:
// - st.max.ru: MAX Bridge script (window.WebApp) and its API/telemetry;
// - 'unsafe-inline' in script/style: Next.js inlines its bootstrap and
//   styled-jsx/Tailwind styles; without it /maxapp and /admin break;
// - form-action/page navigations to YooKassa checkout.
const isDev = process.env.NODE_ENV !== "production";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://st.max.ru${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.yookassa.ru https://st.max.ru https://*.max.ru",
  "frame-src 'self' https://yoomoney.ru https://yookassa.ru",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "form-action 'self' https://yoomoney.ru https://yookassa.ru",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(self)",
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    typedRoutes: true,
  },
  output: "standalone",
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      { hostname: "localhost" },
      { hostname: "**.vercel.app" },
    ],
  },
};

export default nextConfig;
