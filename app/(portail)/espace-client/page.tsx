import Link from "next/link";

import { PortalHeader } from "@/components/portal/portal-header";
import { QuestionForm } from "@/components/portal/question-form";
import { prisma } from "@/lib/db";
import { chargerEspacePlanner, nombreAValider } from "@/lib/planner-espace";
import { fmtDateLong, pickReferenceInvoice, presentContract } from "@/lib/portal-contract";
import { requirePortalClient } from "@/lib/portal-session";

const STATUT_LABEL: Record<string, string> = {
  ACTIF: "Actif",
  SUSPENDU: "Suspendu",
  RESILIE: "Résilié",
  EXPIRE: "Terminé",
};

export default async function PortalHome() {
  const client = await requirePortalClient();

  // Lu en parallèle : un Planner lent ou absent n'empêche pas d'afficher le contrat.
  const espace = chargerEspacePlanner(client.prospectId, null);
  const contracts = await prisma.contract.findMany({
    where: {
      prospectId: client.prospectId,
      statut: { in: ["ACTIF", "SUSPENDU", "RESILIE", "EXPIRE"] },
    },
    select: {
      id: true,
      dateSignature: true,
      dateDebut: true,
      dureeMois: true,
      statut: true,
      reconductible: true,
      reconductionAuto: true,
      montantMensuel: true,
      montantOneShot: true,
      devise: true,
      dateResiliation: true,
      facturationPeriodiciteMois: true,
      renouvellementAnnuelLe: true,
      lignesMeta: true,
      products: { select: { id: true, nom: true, type: true } },
      clientInvoices: {
        where: { total: { gt: 0 }, statut: { not: "ANNULEE" } },
        orderBy: { dateEmission: "desc" },
        take: 12,
        select: {
          dateEmission: true,
          total: true,
          lignes: { select: { designation: true }, orderBy: { ordre: "asc" } },
        },
      },
    },
    orderBy: [{ statut: "asc" }, { dateDebut: "desc" }],
  });

  const aValider = nombreAValider(await espace);

  // eslint-disable-next-line react-hooks/purity -- rendu serveur, horodatage de la requête
  const now = Date.now();

  return (
    <div className="flex flex-col gap-6">
      <PortalHeader
        raisonSociale={client.raisonSociale}
        email={client.email}
        active="contrat"
        preview={client.preview}
      />

      {aValider > 0 && (
        <Link
          href="/espace-client/publications?onglet=a-valider"
          className="flex items-center justify-between gap-3 rounded-[14px] border border-[#e95256]/30 bg-[#e95256]/5 p-4 hover:bg-[#e95256]/10"
        >
          <span className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#c8323a]">À faire</span>
            <span className="font-semibold">
              {aValider === 1
                ? "1 publication attend votre validation"
                : `${aValider} publications attendent votre validation`}
            </span>
          </span>
          <span className="shrink-0 rounded-[10px] bg-[#e95256] px-3 py-2 text-sm font-semibold text-white">
            Voir
          </span>
        </Link>
      )}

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
          const mensuel = Number(c.montantMensuel);
          // Dernière facture déjà émise (un brouillon daté dans le futur ne compte pas).
          const last = c.clientInvoices.find((i) => i.dateEmission.getTime() <= now);
          const ref = pickReferenceInvoice(
            c.clientInvoices.map((i) => ({ ...i, total: Number(i.total) })),
            mensuel > 0 ? mensuel * (c.facturationPeriodiciteMois ?? 1) : Number(c.montantOneShot),
          );
          const v = presentContract({
            statut: c.statut,
            dateDebut: c.dateDebut,
            dureeMois: c.dureeMois,
            reconductible: c.reconductible,
            reconductionAuto: c.reconductionAuto,
            dateResiliation: c.dateResiliation,
            montantMensuel: mensuel,
            montantOneShot: Number(c.montantOneShot),
            devise: c.devise,
            facturationPeriodiciteMois: c.facturationPeriodiciteMois,
            renouvellementAnnuelLe: c.renouvellementAnnuelLe,
            lignesMeta: c.lignesMeta,
            products: c.products,
            derniereFactureLe: last?.dateEmission ?? null,
            derniereFactureLignes: ref?.lignes.map((l) => l.designation) ?? [],
          });
          return (
            <article
              key={c.id}
              className="flex flex-col gap-4 rounded-[14px] border border-border p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <span className="font-semibold">
                    {v.services[0] ?? "Prestations Make Your Com"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Contrat signé le {fmtDateLong(c.dateSignature)}
                  </span>
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                  {STATUT_LABEL[c.statut] ?? c.statut}
                </span>
              </div>

              {v.services.length > 1 && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm text-muted-foreground">Services inclus</span>
                  <ul className="flex flex-col gap-1 text-sm font-medium">
                    {v.services.map((s) => (
                      <li key={s} className="flex items-start gap-2">
                        <span aria-hidden="true" className="mt-[7px] size-1.5 shrink-0 rounded-full bg-coral-500" />
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">Début</dt>
                  <dd className="font-medium">{fmtDateLong(c.dateDebut)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Tarif</dt>
                  {v.tarif.map((t) => (
                    <dd key={t} className="font-medium">
                      {t}
                    </dd>
                  ))}
                </div>
                <div>
                  <dt className="text-muted-foreground">{v.renouvellement.label}</dt>
                  <dd className="font-medium">{v.renouvellement.valeur}</dd>
                </div>
              </dl>

              <a
                href={`/api/portal/contrats/${c.id}/pdf`}
                target="_blank"
                rel="noopener noreferrer"
                className="self-start rounded-[10px] border border-border px-4 py-2.5 text-sm font-semibold hover:bg-muted"
              >
                Télécharger mon contrat (PDF)
              </a>
            </article>
          );
        })}
      </section>

      <QuestionForm readOnly={client.preview} />
    </div>
  );
}
