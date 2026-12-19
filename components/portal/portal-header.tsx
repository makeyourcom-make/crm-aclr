import Link from "next/link";

import { portalLogoutAction } from "@/app/(portail)/espace-client/actions";

type Tab = "contrat" | "publications" | "demandes" | "statistiques" | "rapports" | "factures" | "coordonnees" | "securite";

export function PortalHeader({
  raisonSociale,
  email,
  active,
  preview,
}: {
  raisonSociale: string;
  email: string;
  active: Tab;
  preview: boolean;
}) {
  const tab = (href: string, key: Tab, label: string) => (
    <Link
      href={href}
      aria-current={key === active ? "page" : undefined}
      className={
        key === active
          ? "shrink-0 whitespace-nowrap rounded-full bg-foreground px-3 py-1.5 font-medium text-background"
          : "shrink-0 whitespace-nowrap rounded-full border border-border px-3 py-1.5 hover:bg-muted"
      }
    >
      {label}
    </Link>
  );

  return (
    <>
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{raisonSociale}</h1>
          <p className="text-sm text-muted-foreground">{email}</p>
        </div>
        {!preview && (
          <form action={portalLogoutAction}>
            <button
              type="submit"
              className="rounded-[10px] border border-border px-3 py-2 text-sm hover:bg-muted"
            >
              Se déconnecter
            </button>
          </form>
        )}
      </header>
      <nav
        aria-label="Espace client"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 text-sm sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
      >
        {tab("/espace-client", "contrat", "Mon contrat")}
        {tab("/espace-client/publications", "publications", "Mes publications")}
        {tab("/espace-client/demandes", "demandes", "Mes demandes")}
        {tab("/espace-client/statistiques", "statistiques", "Mes statistiques")}
        {tab("/espace-client/rapports", "rapports", "Mes rapports")}
        {tab("/espace-client/factures", "factures", "Mes factures")}
        {tab("/espace-client/coordonnees", "coordonnees", "Mes coordonnées")}
        {tab("/espace-client/securite", "securite", "Sécurité")}
      </nav>
    </>
  );
}
