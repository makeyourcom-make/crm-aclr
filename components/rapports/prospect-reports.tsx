"use client";

/**
 * Fiche entreprise : rapports publiés dans l'espace client du client
 * (liste, publication manuelle hors planning, retrait).
 */
import { FileText, Mail, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { deleteClientReport } from "@/app/(app)/rapports/actions";
import { PublishReportDialog } from "@/components/rapports/publish-report-dialog";
import { Button } from "@/components/ui/button";
import {
  REPORT_SERVICE_LABEL,
  isReportService,
  moisLabel,
  resumePoints,
} from "@/lib/client-reports";

export type ProspectReportDTO = {
  id: string;
  service: string;
  periode: string; // ISO
  titre: string;
  resume: string | null;
  fileUrl: string | null;
  fileName: string | null;
  notifie: boolean;
  publiePar: string;
};

export function ProspectReports({
  prospectId,
  client,
  reports,
  defaultMois,
  hasPortalAccount,
}: {
  prospectId: string;
  client: string;
  reports: ProspectReportDTO[];
  /** AAAA-MM */
  defaultMois: string;
  hasPortalAccount: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const remove = (id: string) =>
    startTransition(async () => {
      if (!window.confirm("Retirer ce rapport de l'espace client ? Le fichier sera supprimé.")) return;
      const res = await deleteClientReport(id);
      if (!res.ok) toast.error(res.error ?? "Échec.");
      else {
        toast.success("Rapport retiré.");
        router.refresh();
      }
    });

  return (
    <section className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-extrabold">Rapports clients</h2>
          <p className="text-[13px] text-muted-foreground">
            Visibles dans l&apos;espace client
            {hasPortalAccount ? "." : " (le client n'a pas encore activé son espace)."}
          </p>
        </div>
        <Button variant="outline" onClick={() => setOpen(true)}>
          <Plus aria-hidden="true" />
          Publier un rapport
        </Button>
      </div>

      {reports.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Aucun rapport publié. Les rapports se publient depuis la tâche de rapport du planning, ou ici.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {reports.map((r) => {
            const points = resumePoints(r.resume);
            return (
              <li key={r.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {isReportService(r.service) ? REPORT_SERVICE_LABEL[r.service] : r.service} ·{" "}
                    <span className="capitalize">{moisLabel(new Date(r.periode))}</span>
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {r.titre} · publié par {r.publiePar}
                    {r.notifie && (
                      <span className="ml-1 inline-flex items-center gap-1">
                        · <Mail className="size-3" aria-hidden="true" /> client prévenu
                      </span>
                    )}
                  </p>
                  {points.length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-[13px]">
                      {points.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {r.fileUrl && (
                    <a
                      href={r.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Ouvrir le PDF"
                      className="inline-flex size-9 items-center justify-center rounded-[10px] hover:bg-muted"
                    >
                      <FileText className="size-4" aria-hidden="true" />
                    </a>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Retirer le rapport"
                    disabled={pending}
                    onClick={() => remove(r.id)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <PublishReportDialog
          prospectId={prospectId}
          client={client}
          defaultMois={defaultMois}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}
