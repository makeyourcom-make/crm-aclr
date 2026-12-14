import { FileText } from "lucide-react";

import { PortalHeader } from "@/components/portal/portal-header";
import {
  REPORT_SERVICE_LABEL,
  isReportService,
  moisLabel,
  resumePoints,
} from "@/lib/client-reports";
import { prisma } from "@/lib/db";
import { requirePortalClient } from "@/lib/portal-session";

/**
 * Espace client - « Mes rapports » : le dernier rapport de chaque service en
 * avant (points clés lisibles en 5 secondes), puis l'historique.
 */
export default async function PortalRapports() {
  const client = await requirePortalClient();

  const reports = await prisma.clientReport.findMany({
    where: { prospectId: client.prospectId },
    orderBy: [{ periode: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      service: true,
      periode: true,
      titre: true,
      resume: true,
      fileUrl: true,
    },
    take: 120,
  });

  // Dernier rapport par service = carte principale ; le reste = historique.
  const seen = new Set<string>();
  const latest: typeof reports = [];
  const history: typeof reports = [];
  for (const r of reports) {
    if (seen.has(r.service)) history.push(r);
    else {
      seen.add(r.service);
      latest.push(r);
    }
  }

  const label = (s: string) => (isReportService(s) ? REPORT_SERVICE_LABEL[s] : s);

  return (
    <div className="flex flex-col gap-6">
      <PortalHeader
        raisonSociale={client.raisonSociale}
        email={client.email}
        active="rapports"
        preview={client.preview}
      />
      <h2 className="text-lg font-semibold">Mes rapports</h2>

      {reports.length === 0 ? (
        <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
          Vos rapports apparaîtront ici dès leur publication. Vous serez prévenu par e-mail.
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            {latest.map((r) => {
              const points = resumePoints(r.resume);
              return (
                <article
                  key={r.id}
                  className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5"
                >
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {label(r.service)}
                    </p>
                    <h3 className="text-base font-semibold">{r.titre}</h3>
                    <p className="text-sm text-muted-foreground first-letter:uppercase">
                      {moisLabel(r.periode)}
                    </p>
                  </div>
                  {points.length > 0 && (
                    <ul className="flex flex-col gap-1.5 text-sm">
                      {points.map((p) => (
                        <li key={p} className="flex gap-2">
                          <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-coral-500" />
                          <span>{p}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.fileUrl && (
                    <a
                      href={`/api/portal/rapports/${r.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-auto inline-flex items-center gap-1.5 self-start text-sm font-medium text-info-700 underline-offset-2 hover:underline"
                    >
                      <FileText className="size-4" aria-hidden="true" />
                      Voir le rapport complet
                    </a>
                  )}
                </article>
              );
            })}
          </div>

          {history.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-muted-foreground">Rapports précédents</h3>
              <ul className="divide-y divide-border overflow-hidden rounded-[14px] border border-border">
                {history.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span>
                      <span className="font-medium">{label(r.service)}</span>
                      <span className="text-muted-foreground"> · {moisLabel(r.periode)}</span>
                    </span>
                    {r.fileUrl && (
                      <a
                        href={`/api/portal/rapports/${r.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-info-700 underline-offset-2 hover:underline"
                      >
                        Ouvrir
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
