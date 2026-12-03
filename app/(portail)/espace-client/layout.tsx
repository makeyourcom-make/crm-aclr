import type { ReactNode } from "react";

import { stopClientPortalPreview } from "@/app/(app)/prospects/portal-actions";
import { getPortalClient } from "@/lib/portal-session";

export const metadata = {
  title: "Espace client — MakeYourCom",
  robots: { index: false, follow: false },
};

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
              Aperçu admin — {client.raisonSociale} (lecture seule)
            </span>
            <form action={stopClientPortalPreview}>
              <button
                type="submit"
                className="rounded-md bg-amber-950/10 px-2.5 py-1 text-xs font-semibold hover:bg-amber-950/20"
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
