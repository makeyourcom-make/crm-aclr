"use client";

/**
 * Publier un rapport dans l'espace client : PDF (envoyé directement au blob
 * store) + 1 à 3 points clés lisibles par le client. Utilisé depuis la tâche
 * de rapport du planning et depuis la fiche entreprise.
 */
import { upload } from "@vercel/blob/client";
import { FileText, LoaderCircle, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { publishClientReport } from "@/app/(app)/rapports/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  REPORT_DEFAULT_TITLE,
  REPORT_SERVICES,
  REPORT_SERVICE_LABEL,
  type ReportService,
} from "@/lib/client-reports";

export function PublishReportDialog({
  prospectId,
  client,
  defaultService = "SEO",
  defaultMois,
  planningTacheId,
  onClose,
  onPublished,
}: {
  prospectId: string;
  client: string;
  defaultService?: ReportService;
  /** AAAA-MM */
  defaultMois: string;
  planningTacheId?: string;
  onClose: () => void;
  onPublished?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [service, setService] = useState<ReportService>(defaultService);
  const [mois, setMois] = useState(defaultMois);
  const [titre, setTitre] = useState(REPORT_DEFAULT_TITLE[defaultService]);
  const [titreTouched, setTitreTouched] = useState(false);
  const [resume, setResume] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [notifier, setNotifier] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  const changeService = (s: ReportService) => {
    setService(s);
    if (!titreTouched) setTitre(REPORT_DEFAULT_TITLE[s]);
  };

  const submit = () =>
    startTransition(async () => {
      if (!file && !resume.trim()) {
        toast.error("Joins le rapport (PDF) ou écris au moins un point clé.");
        return;
      }
      let fileUrl: string | null = null;
      if (file) {
        try {
          const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
          const blob = await upload(`client-reports/${prospectId}/${safe}`, file, {
            access: "public",
            handleUploadUrl: "/api/blob/upload",
          });
          fileUrl = blob.url;
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Échec de l'envoi du fichier.");
          return;
        }
      }
      const res = await publishClientReport({
        prospectId,
        service,
        mois,
        titre: titre.trim(),
        resume: resume.trim() || null,
        fileUrl,
        fileName: file?.name ?? null,
        fileSize: file?.size ?? null,
        planningTacheId: planningTacheId ?? null,
        notifier,
      });
      if (!res.ok) {
        toast.error(res.error ?? "Échec de la publication.");
        return;
      }
      toast.success(
        res.notified
          ? "Rapport publié, le client a été prévenu par e-mail."
          : "Rapport publié dans l'espace client.",
      );
      router.refresh();
      onPublished?.();
      onClose();
    });

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="gap-4 rounded-[20px] p-5 sm:max-w-[520px] sm:p-6">
        <DialogHeader>
          <DialogTitle>Publier un rapport client</DialogTitle>
          <DialogDescription>
            {client} le verra dans son espace client, rubrique « Mes rapports ».
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <Label htmlFor="r-service">Service</Label>
            <select
              id="r-service"
              value={service}
              onChange={(e) => changeService(e.target.value as ReportService)}
              className="h-10 w-full rounded-[10px] border border-input bg-background px-3 text-sm"
            >
              {REPORT_SERVICES.map((s) => (
                <option key={s} value={s}>
                  {REPORT_SERVICE_LABEL[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="r-mois">Mois couvert</Label>
            <Input id="r-mois" type="month" value={mois} onChange={(e) => setMois(e.target.value)} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="r-titre">Titre</Label>
          <Input
            id="r-titre"
            value={titre}
            maxLength={120}
            onChange={(e) => {
              setTitre(e.target.value);
              setTitreTouched(true);
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="r-resume">En bref, pour le client (1 à 3 lignes)</Label>
          <textarea
            id="r-resume"
            value={resume}
            onChange={(e) => setResume(e.target.value)}
            rows={3}
            maxLength={1200}
            placeholder={"3 mots-clés gagnent des positions en page 1\n2 pages optimisées ce mois-ci\nProchaine étape : article sur …"}
            className="w-full rounded-[10px] border border-input bg-background px-3 py-2 text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Une ligne par point. Des phrases simples, sans jargon : c&apos;est ce que le client lit en premier.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label>Rapport (PDF)</Label>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start"
            onClick={() => inputRef.current?.click()}
            disabled={pending}
          >
            {file ? <FileText aria-hidden="true" /> : <Upload aria-hidden="true" />}
            <span className="truncate">{file ? file.name : "Choisir le fichier"}</span>
          </Button>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={notifier} onChange={(e) => setNotifier(e.target.checked)} />
          Prévenir le client par e-mail (s&apos;il a activé son espace client)
        </label>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Annuler
          </Button>
          <Button onClick={submit} disabled={pending || titre.trim().length < 3}>
            {pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            Publier
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
