import type { ReactNode } from "react";

import { stopClientPortalPreview } from "@/app/(app)/prospects/portal-actions";
import { getPortalClient } from "@/lib/portal-session";

export const metadata = {
  title: "Espace client - MakeYourCom",
  robots: { index: false, follow: false },
};

/** Précision du bandeau quand le client ne peut pas encore (ou plus) se connecter. */
const ACCES = {
  ouvert: "",
  invite: " Il est invité mais n'a pas encore activé son accès.",
  desactive: " Son accès est désactivé : il ne peut pas se connecter.",
  aucun: " Son accès n'est pas encore ouvert : c'est ce qu'il verra une fois invité.",
} as const;

export default async function PortalLayout({
  children,
}: {
  children: ReactNode;
}) {
  const client = await getPortalClient();

  return (
    <div className="min-h-screen bg-background text-foreground">
      {client?.preview && (
        <div className="bg-amber-500 text-amber-950">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2 text-sm">
            <span className="font-medium">
              Tu vois l&apos;espace client de {client.raisonSociale} (lecture seule).{ACCES[client.acces]}
            </span>
            <form action={stopClientPortalPreview}>
              <button
                type="submit"
                className="shrink-0 rounded-md bg-amber-950/10 px-2.5 py-1 text-xs font-semibold hover:bg-amber-950/20"
              >
                Quitter l&apos;aperçu
              </button>
            </form>
          </div>
        </div>
      )}
      <div className="mx-auto w-full max-w-3xl px-4 py-10">{children}</div>
    </div>
  );
}
