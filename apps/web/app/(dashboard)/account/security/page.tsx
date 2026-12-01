import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { auth, adminTwoFactorEnforced } from "@/lib/auth";
import { db, user } from "@aquaflow/database";
import { SecurityForm } from "@/components/account/security-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ShieldCheck, ArrowLeft } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) redirect("/login");

  const rows = await db
    .select({ twoFactorEnabled: user.twoFactorEnabled, role: user.role })
    .from(user)
    .where(eq(user.id, session.user.id))
    .limit(1);
  const row = rows[0];
  if (!row) redirect("/login");

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <Link
        href="/account"
        className="mb-6 inline-flex items-center gap-2 text-sm text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
      >
        <ArrowLeft className="h-4 w-4" />
        Личный кабинет
      </Link>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="h-5 w-5 text-[var(--color-primary)]" />
            Двухфакторная аутентификация (2FA)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <SecurityForm
            initiallyEnabled={Boolean(row.twoFactorEnabled)}
            available={adminTwoFactorEnforced}
            isAdmin={row.role === "admin"}
          />
        </CardContent>
      </Card>
    </div>
  );
}
