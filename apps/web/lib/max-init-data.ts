// Server-side validation of the MAX mini app `initData` signature.
// Algorithm (https://dev.max.ru/docs/webapps/validation): two-step HMAC —
// secret = HMAC_SHA256("WebAppData", botToken); then HMAC_SHA256(secret) over
// the sorted, "\n"-joined key=value pairs (hash excluded).
// No MAX_BOT_TOKEN → nothing can be verified, callers must reject.

import { createHmac, timingSafeEqual } from "node:crypto";

const BOT_TOKEN = process.env.MAX_BOT_TOKEN ?? "";

export interface MaxInitDataResult {
  ok: boolean;
  userId: number | null;
  reason?: string;
}

export function isMaxInitDataConfigured(): boolean {
  return BOT_TOKEN.length > 0;
}

export function validateMaxInitData(
  initData: string,
  maxAgeSeconds = 3600
): MaxInitDataResult {
  if (!BOT_TOKEN) {
    return { ok: false, userId: null, reason: "MAX_BOT_TOKEN is not configured" };
  }
  try {
    const params = new URLSearchParams(initData);

    const hashes = params.getAll("hash");
    if (hashes.length !== 1) {
      return { ok: false, userId: null, reason: "hash must be present exactly once" };
    }
    const receivedHash = hashes[0];
    params.delete("hash");

    const authDate = Number(params.get("auth_date"));
    if (!Number.isFinite(authDate)) {
      return { ok: false, userId: null, reason: "auth_date missing" };
    }
    if (Math.floor(Date.now() / 1000) - authDate > maxAgeSeconds) {
      return { ok: false, userId: null, reason: "auth_date is stale" };
    }

    const dataCheckString = [...params]
      .map(([key, value]) => `${key}=${value}`)
      .sort()
      .join("\n");

    const secretKey = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
    const computedHash = createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    const computed = Buffer.from(computedHash, "hex");
    const received = Buffer.from(receivedHash, "hex");
    if (computed.length !== received.length || !timingSafeEqual(computed, received)) {
      return { ok: false, userId: null, reason: "hash mismatch" };
    }

    let userId: number | null = null;
    const userRaw = params.get("user");
    if (userRaw) {
      const parsed = JSON.parse(userRaw) as { id?: unknown };
      if (typeof parsed.id === "number" && Number.isSafeInteger(parsed.id)) {
        userId = parsed.id;
      }
    }
    return { ok: true, userId };
  } catch {
    return { ok: false, userId: null, reason: "malformed initData" };
  }
}
