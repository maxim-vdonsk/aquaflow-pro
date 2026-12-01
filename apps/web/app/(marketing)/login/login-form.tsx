"use client";

import * as React from "react";
import { Loader2, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { setPhone } from "@/app/actions/profile";
import { ConsentCheckbox, CONSENT_ERROR } from "@/components/legal/consent-checkbox";

interface LoginFormProps {}

export function LoginForm({}: LoginFormProps) {
  const [mode, setMode] = React.useState<"signin" | "signup">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  // Второй шаг входа: включённая 2FA (TOTP). Better Auth sign-in вместо
  // сессии вернёт twoFactorRedirect — тогда показываем ввод кода.
  const [step, setStep] = React.useState<"credentials" | "twofactor">("credentials");
  const [code, setCode] = React.useState("");
  // Отдельное согласие на обработку ПД при регистрации (ст. 9 152-ФЗ).
  const [consent, setConsent] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (mode === "signup" && !consent) {
      setError(CONSENT_ERROR);
      return;
    }
    setLoading(true);

    try {
      if (mode === "signin") {
        const res = await authClient.signIn.email({ email, password });
        if (res.error) throw new Error(res.error.message || "Ошибка входа");
        if ((res.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
          setStep("twofactor");
          setCode("");
          return;
        }
      } else {
        const res = await authClient.signUp.email({ email, password, name });
        if (res.error) throw new Error(res.error.message || "Ошибка регистрации");
        if (phone.trim()) await setPhone(phone.trim());
      }
      // Жёсткая навигация вместо router.push: мягкая Next.js навигация
      // переиспользует кэшированный RSC-ответ /account от прошлого визита
      // (когда без сессии был redirect на /login) — и пользователь возвращался
      // на /login несмотря на успешный логин и установленную куку.
      window.location.href = "/account";
    } catch (err: any) {
      setError(err.message || "Что-то пошло не так");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const value = code.trim();
    if (!value) {
      setError("Введите код");
      return;
    }
    setLoading(true);
    try {
      // 6 цифр — TOTP из приложения, иначе — резервный код.
      const res = /^\d{6}$/.test(value)
        ? await authClient.twoFactor.verifyTotp({ code: value })
        : await authClient.twoFactor.verifyBackupCode({ code: value });
      if (res.error) {
        const msg = res.error.message || "";
        throw new Error(
          /lock/i.test(msg)
            ? "Слишком много попыток. Аккаунт временно заблокирован — повторите через 15 минут."
            : "Неверный код. Проверьте время на телефоне и попробуйте ещё раз."
        );
      }
      window.location.href = "/account";
    } catch (err: any) {
      setError(err.message || "Не удалось проверить код");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center py-16">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle>
            {step === "twofactor"
              ? "Подтверждение входа (2FA)"
              : mode === "signin"
                ? "Вход"
                : "Регистрация"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {step === "twofactor" ? (
            <form onSubmit={handleVerify} className="space-y-4">
              <p className="text-sm text-[var(--color-muted-foreground)]">
                Введите 6-значный код из приложения-аутентификатора
                (Google Authenticator / Aegis) или один из резервных кодов.
              </p>
              <div className="space-y-2">
                <label htmlFor="twofactor-code" className="text-sm font-medium">Код подтверждения</label>
                <Input
                  id="twofactor-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                />
              </div>

              {error && (
                <p className="rounded-[var(--radius-sm)] bg-[var(--color-destructive)]/10 p-3 text-sm text-[var(--color-destructive)]">{error}</p>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Подтвердить
              </Button>
              <button
                type="button"
                onClick={() => {
                  setStep("credentials");
                  setError("");
                  setCode("");
                }}
                className="w-full text-center text-sm text-[var(--color-muted-foreground)] hover:underline"
              >
                Назад
              </button>
            </form>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div className="space-y-2">
                <label htmlFor="name" className="text-sm font-medium">Имя</label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required={mode === "signup"}
                />
              </div>
            )}
            {mode === "signup" && (
              <div className="space-y-2">
                <label htmlFor="phone" className="text-sm font-medium">Телефон</label>
                <div className="relative">
                  <Smartphone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-muted-foreground)]" />
                  <Input
                    id="phone"
                    type="tel"
                    placeholder="+7 999 123-45-67"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required={mode === "signup"}
                    className="pl-9"
                  />
                </div>
              </div>
            )}
            <div className="space-y-2">
              <label htmlFor="email" className="text-sm font-medium">Email</label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="password" className="text-sm font-medium">Пароль</label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>

            {mode === "signup" && (
              <ConsentCheckbox checked={consent} onChange={setConsent} idPrefix="signup" />
            )}

            {error && (
              <p className="rounded-[var(--radius-sm)] bg-[var(--color-destructive)]/10 p-3 text-sm text-[var(--color-destructive)]">{error}</p>
            )}

            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === "signin" ? "Войти" : "Создать аккаунт"}
            </Button>
          </form>
          )}

          {step === "credentials" && (
            <p className="mt-6 text-center text-sm text-[var(--color-muted-foreground)]">
              {mode === "signin" ? "Нет аккаунта? " : "Уже есть аккаунт? "}
              <button
                type="button"
                onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
                className="font-medium text-[var(--color-primary)] hover:underline"
              >
                {mode === "signin" ? "Зарегистрироваться" : "Войти"}
              </button>
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
