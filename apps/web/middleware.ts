// Edge middleware: three cheap guards applied before any route runs.
//  1. Rate limit (п.11): 100/min per IP for /api/*, 10/min for auth,
//     20/min for order-draft. In-memory fixed window; one web container.
//  2. CORS / Origin check (п.12, п.14): cross-origin calls to our own API are
//     allowed only from the site's own origins; foreign Origin → 403.
//  3. /admin gate (п.08): no session cookie → redirect to /login before the
//     page (which still re-checks the role server-side) can render.

import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

const WINDOW_MS = 60_000;
const API_LIMIT = 100;
const AUTH_LIMIT = 10;
const DRAFT_LIMIT = 20;

interface Bucket {
  reset: number;
  count: number;
}

const globalBuckets = globalThis as typeof globalThis & {
  __rateBuckets?: Map<string, Bucket>;
};
const buckets = globalBuckets.__rateBuckets ?? (globalBuckets.__rateBuckets = new Map());

function clientIp(request: NextRequest): string {
  const fwd = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return fwd || request.headers.get("x-real-ip") || "local";
}

function limitFor(pathname: string): { name: string; max: number } {
  if (pathname.startsWith("/api/auth")) return { name: "auth", max: AUTH_LIMIT };
  if (pathname.startsWith("/api/maxapp/order-draft")) return { name: "draft", max: DRAFT_LIMIT };
  return { name: "api", max: API_LIMIT };
}

function rateLimit(ip: string, name: string, max: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  // Lazy cleanup so the map cannot grow without bound.
  if (buckets.size > 10_000) {
    for (const [key, bucket] of buckets) {
      if (bucket.reset <= now) buckets.delete(key);
    }
  }
  const key = `${name}:${ip}`;
  let bucket = buckets.get(key);
  if (!bucket || bucket.reset <= now) {
    bucket = { reset: now + WINDOW_MS, count: 0 };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > max) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.reset - now) / 1000)) };
  }
  return { ok: true, retryAfter: 0 };
}

function allowedOrigins(): string[] {
  const list = [
    process.env.NEXT_PUBLIC_APP_URL || "",
    "https://xn----7sbbfcmx6bl.xn--p1ai",
    "https://www.xn----7sbbfcmx6bl.xn--p1ai",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ];
  for (const extra of (process.env.AUTH_EXTRA_ORIGINS || "").split(",")) {
    if (extra.trim()) list.push(extra.trim());
  }
  return list.filter(Boolean);
}

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return true; // curl, YooKassa webhook, server-to-server
  if (allowedOrigins().includes(origin)) return true;
  // Preview tunnels used during development (same rule as auth config).
  return /^https:\/\/[a-z0-9-]+\.lhr\.life$/i.test(origin);
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method;

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (!getSessionCookie(request)) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  // /api/*
  const origin = request.headers.get("origin") || "";
  const originOk = isAllowedOrigin(origin);

  if (method === "OPTIONS") {
    if (!originOk) return new NextResponse(null, { status: 403 });
    const preflight = new NextResponse(null, { status: 204 });
    preflight.headers.set("Access-Control-Allow-Origin", origin);
    preflight.headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    preflight.headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization"
    );
    preflight.headers.set("Access-Control-Max-Age", "600");
    preflight.headers.set("Vary", "Origin");
    return preflight;
  }

  if (!originOk && MUTATING.has(method)) {
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }

  const { name, max } = limitFor(pathname);
  const limited = rateLimit(clientIp(request), name, max);
  if (!limited.ok) {
    const res = NextResponse.json(
      { ok: false, error: "rate_limited" },
      { status: 429 }
    );
    res.headers.set("Retry-After", String(limited.retryAfter));
    return res;
  }

  const response = NextResponse.next();
  if (origin && originOk) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Vary", "Origin");
  }
  return response;
}

export const config = {
  matcher: ["/api/:path*", "/admin", "/admin/:path*"],
};
