"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { Loader2, ShieldCheck, ShieldAlert, Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

interface SecurityFormProps {
  initiallyEnabled: boolean;
  available: boolean;
  isAdmin: boolean;
}

function extractSecret(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

function BackupCodes({ codes }: { codes: string[] }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">
        Резервные коды — сохраните их сейчас. Больше они не будут показаны.
      </p>
      <div className="grid grid-cols-2 gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-muted)]/40 p-3 font-mono text-sm">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <p className="text-xs text-[var(--color-muted-foreground)]">
        Каждый код одноразовый: им можно войти вместо кода из приложения, если
        телефон потерян.
      </p>
    </div>
  );
}

export function SecurityForm({ initiallyEnabled, available, isAdmin }: SecurityFormProps) {
  const router = useRouter();
  const [enabled, setEnabled] = React.useState(initiallyEnabled);
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  // TOTP URI + резервные коды, полученные при старте включения.
  const [setup, setSetup] = React.useState<{ uri: string; backupCodes: string[] } | null>(null);
  const [freshCodes, setFreshCodes] = React.useState<string[] | null>(null);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const reset = () => {
    setError("");
    setNotice("");
    setFreshCodes(null);
  };

  const startEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    reset();
    if (!password) {
      setError("Введите пароль для подтверждения");
      return;
    }
    setBusy(true);
    try {
      const res = await authClient.twoFactor.enable({ password });
      if (res.error) throw new Error(res.error.message || "Не удалось включить 2FA");
      const data = res.data as { totpURI?: string; backupCodes?: string[] } | null;
      if (!data?.totpURI || !data.backupCodes?.length) {
        throw new Error("Сервер не вернул QR-код и резервные коды");
      }
      setSetup({ uri: data.totpURI, backupCodes: data.backupCodes });
      setCode("");
    } catch (err: any) {
      setError(err.message || "Не удалось включить 2FA");
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    reset();
    const value = code.trim();
    if (!/^\d{6}$/.test(value)) {
      setError("Введите 6-значный код из приложения");
      return;
    }
    setBusy(true);
    try {
      const res = await authClient.twoFactor.verifyTotp({ code: value });
      if (res.error) throw new Error(res.error.message || "Неверный код");
      setEnabled(true);
      setSetup(null);
      setCode("");
      setPassword("");
      setNotice("2FA включена. Теперь при входе потребуется код из приложения.");
      router.refresh();
    } catch (err: any) {
      setError(err.message || "Неверный код");
    } finally {
      setBusy(false);
    }
  };

  const disable = async (e: React.FormEvent) => {
    e.preventDefault();
    reset();
    if (!password) {
      setError("Введите пароль для подтверждения");
      return;
    }
    setBusy(true);
    try {
      const res = await authClient.twoFactor.disable({ password });
      if (res.error) throw new Error(res.error.message || "Не удалось отключить 2FA");
      setEnabled(false);
      setPassword("");
      setNotice("2FA отключена.");
      router.refresh();
    } catch (err: any) {
      setError(err.message || "Не удалось отключить 2FA");
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    reset();
    if (!password) {
      setError("Введите пароль для подтверждения");
      return;
    }
    setBusy(true);
    try {
      const res = await authClient.twoFactor.generateBackupCodes({ password });
      if (res.error) throw new Error(res.error.message || "Не удалось обновить коды");
      setFreshCodes(res.data?.backupCodes ?? []);
      setPassword("");
      setNotice("Старые резервные коды больше не действуют.");
    } catch (err: any) {
      setError(err.message || "Не удалось обновить коды");
    } finally {
      setBusy(false);
    }
  };

  const errorBox = error ? (
    <p className="rounded-[var(--radius-sm)] bg-[var(--color-destructive)]/10 p-3 text-sm text-[var(--color-destructive)]">
      {error}
    </p>
  ) : null;
  const noticeBox = notice ? (
    <p className="rounded-[var(--radius-sm)] bg-emerald-500/10 p-3 text-sm text-emerald-400">
      {notice}
    </p>
  ) : null;

  if (!available) {
    return (
      <div className="flex items-start gap-3 rounded-md bg-[var(--color-yellow)]/10 p-4 text-sm">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-yellow)]" />
        <p>
          2FA временно отключена администратором сервера (ADMIN_2FA_ENFORCE=0).
          Вход выполняется только по паролю. Включить защиту сейчас нельзя.
        </p>
      </div>
    );
  }

  if (setup) {
    const secret = extractSecret(setup.uri);
    return (
      <div className="space-y-5">
        <div className="rounded-md border border-[var(--color-border)] p-4">
          <p className="mb-3 text-sm">
            1. Отсканируйте QR-код в Google Authenticator, Aegis или другом
            TOTP-приложении.
          </p>
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            <div className="rounded-lg bg-white p-3">
              <QRCodeSVG value={setup.uri} size={176} />
            </div>
            <div className="min-w-0 space-y-2 text-sm">
              <p className="text-[var(--color-muted-foreground)]">
                Не получается отсканировать? Введите ключ вручную:
              </p>
              <code className="block break-all rounded bg-[var(--color-muted)]/50 p-2 font-mono text-xs">
                {secret}
              </code>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                Тип: TOTP, период 30 секунд, 6 цифр.
              </p>
            </div>
          </div>
        </div>

        <BackupCodes codes={setup.backupCodes} />

        <form onSubmit={confirmEnable} className="space-y-3 rounded-md border border-[var(--color-border)] p-4">
          <p className="text-sm">
            2. Введите 6-значный код, который показывает приложение, чтобы
            подтвердить включение.
          </p>
          <div className="flex gap-2">
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              aria-label="Код из приложения"
            />
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Подтвердить
            </Button>
          </div>
          {errorBox}
          <button
            type="button"
            onClick={() => {
              setSetup(null);
              setError("");
            }}
            className="text-sm text-[var(--color-muted-foreground)] hover:underline"
          >
            Отмена
          </button>
        </form>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="space-y-4">
        {isAdmin && (
          <div className="flex items-start gap-3 rounded-md bg-[var(--color-primary)]/10 p-4 text-sm">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-primary)]" />
            <p>
              Для администратора 2FA обязательна: без неё панель /admin
              недоступна.
            </p>
          </div>
        )}
        <p className="text-sm text-[var(--color-muted-foreground)]">
          2FA выключена. Включите её, чтобы при входе дополнительно требовался
          код из приложения-аутентификатора. Понадобится пароль от аккаунта.
        </p>
        <form onSubmit={startEnable} className="space-y-3">
          <div className="space-y-2">
            <label htmlFor="enable-password" className="text-sm font-medium">Пароль</label>
            <Input
              id="enable-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          {errorBox}
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Включить 2FA
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-md bg-emerald-500/10 p-4 text-sm">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
        <p>2FA включена. При входе требуется код из приложения или резервный код.</p>
      </div>

      {noticeBox}
      {freshCodes && (
        <div className="rounded-md border border-[var(--color-border)] p-4">
          <BackupCodes codes={freshCodes} />
        </div>
      )}
      {errorBox}

      <form onSubmit={regenerate} className="space-y-3 rounded-md border border-[var(--color-border)] p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="h-4 w-4 text-[var(--color-primary)]" />
          Новые резервные коды
        </h2>
        <p className="text-sm text-[var(--color-muted-foreground)]">
          Сгенерирует 10 новых кодов; старые сразу перестанут работать.
        </p>
        <div className="flex gap-2">
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Пароль"
            autoComplete="current-password"
            aria-label="Пароль для генерации кодов"
          />
          <Button type="submit" variant="outline" disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Сгенерировать
          </Button>
        </div>
      </form>

      <form onSubmit={disable} className="space-y-3 rounded-md border border-[var(--color-border)] p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ShieldAlert className="h-4 w-4 text-[var(--color-destructive)]" />
          Отключить 2FA
        </h2>
        {isAdmin && (
          <p className="text-sm text-[var(--color-yellow)]">
            Внимание: без 2FA доступ к /admin будет закрыт до повторного
            включения.
          </p>
        )}
        <div className="flex gap-2">
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Пароль"
            autoComplete="current-password"
            aria-label="Пароль для отключения 2FA"
          />
          <Button type="submit" variant="outline" disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Отключить
          </Button>
        </div>
      </form>

      <p className="flex items-start gap-2 text-xs text-[var(--color-muted-foreground)]">
        <Copy className="mt-0.5 h-3 w-3 shrink-0" />
        Храните резервные коды отдельно от телефона. Если телефон потерян,
        войдите по резервному коду и включите 2FA заново.
      </p>
    </div>
  );
}
