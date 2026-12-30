import type { ReactNode } from "react";

import { stopClientPortalPreview } from "@/app/(app)/prospects/portal-actions";
import { EcouteInstallation } from "@/components/portal/installer-application";
import { getPortalClient } from "@/lib/portal-session";

export const metadata = {
  title: "Espace client - MakeYourCom",
  robots: { index: false, follow: false },
  applicationName: "Espace client Make Your Com",
  // L'icône posée sur le téléphone ouvre l'espace client, pas le CRM.
  manifest: "/espace-client/manifest.webmanifest",
  appleWebApp: { capable: true, title: "MakeYourCom", statusBarStyle: "black" as const },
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
    // Champs à 16 px sur téléphone : en dessous, l'iPhone zoome dès qu'on les touche.
    <div data-espace-client="" className="flex min-h-dvh flex-col bg-background text-foreground max-md:[&_:is(input,textarea,select)]:text-base">
      <EcouteInstallation />
      {client?.preview && (
        <div className="bg-amber-500 text-amber-950">
          <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
            <span className="font-medium">
              Tu vois l&apos;espace client de {client.apercuDe ? `${client.apercuDe}, ` : ""}
              {client.entreprises.map((e) => e.nom).join(" et ")} (lecture seule).{ACCES[client.acces]}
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
      {children}
    </div>
  );
}
