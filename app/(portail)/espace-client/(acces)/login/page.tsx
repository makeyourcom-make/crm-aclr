import { redirect } from "next/navigation";
import { Suspense } from "react";

import { LoginForm } from "@/components/portal/login-form";
import { getPortalClient } from "@/lib/portal-session";

export default async function LoginPage() {
  // Déjà connecté → tableau de bord.
  if (await getPortalClient()) redirect("/espace-client");

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="text-2xl font-bold">Espace client</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">
        Connectez-vous pour accéder à votre contrat et vos factures.
      </p>
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
