"use client";

import { Copy, ExternalLink, Eye, Loader2, TriangleAlert } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Encart } from "@planner/components/commun/encart";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";

import { chargerApercuEmail, type ApercuPourEcran } from "./actions";

const LIBELLES_ISSUE: Record<ApercuPourEcran["issue"], string> = {
  simule: "Simulé : ce message n'est pas parti",
  envoye: "Envoyé",
  echec: "Non envoyé",
};

/**
 * Aperçu d'un e-mail du journal, dans une fenêtre. Le message s'affiche dans
 * un cadre isolé : aucun script ne s'y exécute et ses liens y sont inertes ;
 * ils sont listés dessous pour être ouverts ou copiés.
 */
export function ApercuEmail({ id, sujet }: { id: string; sujet: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [apercu, setApercu] = useState<ApercuPourEcran | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function ouvrir() {
    setOuvert(true);
    setApercu(null);
    setErreur(null);
    demarrer(async () => {
      const resultat = await chargerApercuEmail({ id });
      if (resultat.ok) setApercu(resultat.apercu);
      else setErreur(resultat.erreur);
    });
  }

  async function copier(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Lien copié.");
    } catch {
      toast.error("Le lien n'a pas pu être copié. Sélectionne-le à la main dans la liste.");
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-10"
        onClick={ouvrir}
        aria-label={`Aperçu du message « ${sujet} »`}
      >
        <Eye aria-hidden="true" />
        Aperçu
      </Button>

      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] gap-4 p-5 sm:max-w-3xl">
          <DialogHeader className="pr-8">
            <DialogTitle className="font-display text-lg leading-snug font-extrabold break-words">
              {sujet}
            </DialogTitle>
            <DialogDescription aria-live="polite" className="break-words">
              {apercu
                ? `Pour ${apercu.destinataire} · ${apercu.quand} · ${LIBELLES_ISSUE[apercu.issue]}`
                : enCours
                  ? "Chargement du message…"
                  : "Aperçu du message"}
            </DialogDescription>
          </DialogHeader>

          {enCours && !apercu && (
            <div className="flex min-h-40 items-center justify-center gap-2 text-sm font-semibold text-muted-foreground">
              <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              Chargement du message…
            </div>
          )}

          {erreur && (
            <Encart teinte="rouge" icone={TriangleAlert} alerte>
              <p>{erreur}</p>
            </Encart>
          )}

          {apercu && (
            <>
              {apercu.erreur && (
                <Encart teinte="rouge" icone={TriangleAlert} titre="Pourquoi il n'est pas parti">
                  <p className="break-words">{apercu.erreur}</p>
                </Encart>
              )}
              <iframe
                title={`Contenu du message « ${apercu.sujet} »`}
                srcDoc={apercu.html}
                sandbox=""
                referrerPolicy="no-referrer"
                className="h-[52dvh] min-h-64 w-full rounded-[12px] border border-border-strong bg-white"
              />
              {apercu.liens.length > 0 && (
                <section aria-label="Liens du message" className="min-w-0">
                  <h3 className="text-xs font-extrabold tracking-wide text-muted-foreground uppercase">
                    Liens du message
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Dans l&apos;aperçu, les liens ne s&apos;ouvrent pas. Ouvre-les ou copie-les
                    d&apos;ici.
                  </p>
                  <ul className="mt-2 flex flex-col gap-2">
                    {apercu.liens.map((lien) => (
                      <li
                        key={lien.url}
                        className="flex min-w-0 flex-col gap-2 rounded-[12px] border border-border px-3 py-2.5 sm:flex-row sm:items-center"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-bold text-foreground">
                            {lien.libelle}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {lien.url}
                          </span>
                        </span>
                        <span className="flex shrink-0 gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            className="h-10 flex-1 sm:flex-none"
                            onClick={() => copier(lien.url)}
                          >
                            <Copy aria-hidden="true" />
                            Copier
                          </Button>
                          <a
                            href={lien.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-border-strong bg-card px-3.5 text-sm font-bold text-foreground outline-none transition-colors hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100 sm:flex-none"
                          >
                            <ExternalLink aria-hidden="true" className="size-4" />
                            Ouvrir
                            <span className="sr-only"> « {lien.libelle} » dans un nouvel onglet</span>
                          </a>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
