"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  eraseProspectData,
  exportProspectData,
} from "@/app/(app)/prospects/gdpr-actions";

export function GdprTools({
  prospectId,
  raisonSociale,
}: {
  prospectId: string;
  raisonSociale: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

  const handleExport = () =>
    startTransition(async () => {
      const res = await exportProspectData(prospectId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const blob = new Blob([JSON.stringify(res.data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `export-rgpd-${raisonSociale.replace(/[^\w]+/g, "_").slice(0, 40)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export RGPD téléchargé.");
    });

  const handleErase = () =>
    startTransition(async () => {
      const res = await eraseProspectData(prospectId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.mode === "deleted") {
        toast.success("Fiche et données supprimées définitivement.");
        router.push("/prospects");
      } else {
        toast.success(
          "Données personnelles anonymisées (facturation légale conservée).",
        );
        setOpen(false);
        router.refresh();
      }
    });

  return (
    <section aria-labelledby="rgpd-titre" className="px-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-semibold">
        <h2 id="rgpd-titre" className="text-muted-foreground">
          Données personnelles (LPD/RGPD)
        </h2>
        <button type="button" onClick={handleExport} disabled={pending} className="min-h-8 font-bold text-info-700 hover:underline disabled:opacity-50">
          Exporter
        </button>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          disabled={pending}
          aria-expanded={open}
          className="min-h-8 font-bold text-alert-700 hover:underline disabled:opacity-50"
        >
          Droit à l&apos;effacement
        </button>
      </div>

      {open && (
        <div className="mt-2 space-y-2.5 rounded-[14px] bg-gold-50 p-4 text-xs leading-relaxed text-gold-700">
          <p>
            Efface les <strong>données personnelles</strong> du contact (nom,
            email, téléphone, réseaux, notes) et le contenu des échanges. Si la
            fiche a des <strong>contrats</strong>, les données de facturation
            légalement obligatoires (rétention 10 ans) sont conservées
            (anonymisation) ; sinon la fiche est <strong>supprimée</strong>.
            Action irréversible.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleErase}
              disabled={pending}
              className="h-9 rounded-[10px] bg-alert-700 px-3 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
            >
              {pending ? "Effacement..." : "Confirmer l'effacement"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={pending}
              className="h-9 rounded-[10px] px-3 text-xs font-bold text-muted-foreground hover:underline"
            >
              Annuler
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
