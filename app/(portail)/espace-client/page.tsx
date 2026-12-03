import Link from "next/link";

import { ResiliationButton } from "@/components/portal/resiliation-button";
import { prisma } from "@/lib/db";
import { requirePortalClient } from "@/lib/portal-session";

import { portalLogoutAction } from "./actions";

const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat("fr-CH", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(d);

function addMonths(d: Date, n: number): Date {
  const r = new Date(d);
  r.setMonth(r.getMonth() + n);
  return r;
}

const STATUT_LABEL: Record<string, string> = {
  ACTIF: "Actif",
  SUSPENDU: "Suspendu",
  RESILIE: "Résilié",
  EXPIRE: "Expiré",
};

export default async function PortalHome() {
  const client = await requirePortalClient();

  const contracts = await prisma.contract.findMany({
    where: {
      prospectId: client.prospectId,
      statut: { in: ["ACTIF", "SUSPENDU", "RESILIE", "EXPIRE"] },
    },
    select: {
      id: true,
      numero: true,
      dateDebut: true,
      dureeMois: true,
      statut: true,
      reconductible: true,
      montantMensuel: true,
      devise: true,
      dateResiliation: true,
      resiliationRequests: {
        where: { statut: "EN_ATTENTE" },
        select: { id: true },
      },
    },
    orderBy: [{ statut: "asc" }, { dateDebut: "desc" }],
  });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{client.raisonSociale}</h1>
          <p className="text-sm text-muted-foreground">{client.email}</p>
        </div>
        <form action={portalLogoutAction}>
          <button
            type="submit"
            className="rounded-[10px] border border-border px-3 py-2 text-sm hover:bg-muted"
          >
            Se déconnecter
          </button>
        </form>
      </header>

      <nav className="flex gap-2 text-sm">
        <span className="rounded-full bg-foreground px-3 py-1 font-medium text-background">
          Mon contrat
        </span>
        <Link
          href="/espace-client/factures"
          className="rounded-full border border-border px-3 py-1 hover:bg-muted"
        >
          Mes factures
        </Link>
      </nav>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">
          {contracts.length > 1 ? "Mes contrats" : "Mon contrat"}
        </h2>

        {contracts.length === 0 && (
          <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
            Aucun contrat actif pour le moment.
          </p>
        )}

        {contracts.map((c) => {
          const echeance = addMonths(c.dateDebut, c.dureeMois);
          const active = c.statut === "ACTIF";
          const pending = c.resiliationRequests.length > 0;
          return (
            <article
              key={c.id}
              className="flex flex-col gap-4 rounded-[14px] border border-border p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">Contrat {c.numero}</span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                  {STATUT_LABEL[c.statut] ?? c.statut}
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">Date de début</dt>
                  <dd className="font-medium">{fmtDate(c.dateDebut)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    {c.reconductible ? "Échéance (reconduction tacite)" : "Date de fin"}
                  </dt>
                  <dd className="font-medium">
                    {c.dateResiliation
                      ? `Résilié le ${fmtDate(c.dateResiliation)}`
                      : fmtDate(echeance)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Montant mensuel</dt>
                  <dd className="font-medium">
                    {Number(c.montantMensuel).toLocaleString("fr-CH", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    {c.devise}
                  </dd>
                </div>
              </dl>

              {active && !client.preview && (
                <ResiliationButton contractId={c.id} alreadyPending={pending} />
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
