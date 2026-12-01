import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins";
import { db, user, session, account, verification, twoFactor as twoFactorTable } from "@aquaflow/database";

/**
 * Аварийный выключатель 2FA (brief v4). `ADMIN_2FA_ENFORCE=0` полностью
 * отключает и принуждение для админов, и второй шаг при входе — защита от
 * блокировки админки при потере телефона. Плагин в этом режиме не
 * регистрируется, поэтому /two-factor/* отвечает 404, а вход идёт одним шагом.
 */
export const adminTwoFactorEnforced = process.env.ADMIN_2FA_ENFORCE !== "0";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification, twoFactor: twoFactorTable },
    usePlural: false,
  }),
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  advanced: {
    // п.14: сессионные куки — только по HTTPS в проде. Better Auth по
    // умолчанию смотрит на протокол baseURL; прод-BETTER_AUTH_URL когда-то
    // был http://IP, из-за чего кука шла без Secure и без __Secure- префикса.
    useSecureCookies:
      (process.env.BETTER_AUTH_URL ?? "").startsWith("https://") ||
      (process.env.NODE_ENV === "production" &&
        !/localhost|127\.0\.0\.1/.test(process.env.BETTER_AUTH_URL ?? "")),
  },
  trustedOrigins: async (request: any) => {
    const origin = request?.headers?.get?.("origin") || "";
    const extra = (process.env.AUTH_EXTRA_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = /\.lhr\.life$/.test(origin) || extra.includes(origin);
    return ok ? [origin] : [];
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        input: false,
        returned: true,
        fieldName: "role",
      },
      phone: {
        type: "string",
        required: false,
        input: true,
        returned: true,
        fieldName: "phone",
      },
      clientId: {
        type: "string",
        required: false,
        input: false,
        returned: true,
        // No `fieldName` here on purpose: Better Auth 1.7 validates
        // additionalFields against the Drizzle *property* names
        // (clientId); the DB column name (client_id) still comes from the
        // drizzle schema. With fieldName set, startup auth calls fail with
        // "Drizzle schema mismatch: missing user.client_id".
      },
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url, token }) => {
      // Production TODO: replace with real SMTP provider (Resend/SendGrid/self-hosted).
      console.log(
        `[email-verification] ${user.email} token=${token} url=${url}`
      );
    },
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
  },
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    // п.01: минимум 8 символов (было 6). Better Auth хэширует scrypt по
    // умолчанию (см. account.password в БД: префикс "scrypt:").
    minPasswordLength: 8,
    requireEmailVerification: false,
  },
  socialProviders: {
    // Configure OAuth providers (Google/Yandex/etc.) here using env credentials.
  },
  plugins: adminTwoFactorEnforced
    ? [twoFactor({ issuer: "ОбуховЪ", twoFactorTable: "twoFactor" })]
    : [],
});

export type Session = typeof auth.$Infer.Session;
