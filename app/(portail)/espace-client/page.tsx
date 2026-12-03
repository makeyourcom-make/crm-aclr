import { PortalHeader } from "@/components/portal/portal-header";
import { QuestionForm } from "@/components/portal/question-form";
import { prisma } from "@/lib/db";
import { requirePortalClient } from "@/lib/portal-session";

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
    },
    orderBy: [{ statut: "asc" }, { dateDebut: "desc" }],
  });

  return (
    <div className="flex flex-col gap-6">
      <PortalHeader
        raisonSociale={client.raisonSociale}
        email={client.email}
        active="contrat"
        preview={client.preview}
      />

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
