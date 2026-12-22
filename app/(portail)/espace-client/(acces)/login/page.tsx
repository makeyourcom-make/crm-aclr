import { redirect } from "next/navigation";
import { Suspense } from "react";

import { LoginForm } from "@/components/portal/login-form";
import { getPortalClient } from "@/lib/portal-session";
import { pageDemandee } from "@/lib/portal-suite";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ suite?: string | string[] }> }) {
  // Déjà connecté → la page demandée, sinon le tableau de bord.
  const { suite } = await searchParams;
  if (await getPortalClient()) redirect(pageDemandee(typeof suite === "string" ? suite : null));

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="text-2xl font-bold">Espace client</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">
        Connectez-vous pour retrouver vos publications, vos statistiques, vos factures et vos contrats.
      </p>
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
