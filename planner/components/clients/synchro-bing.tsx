"use client";

/**
 * Boutons « Synchroniser » de Bing dans l'onglet Canaux (contrat, section 31) :
 * un site (Bing Webmaster, réponse immédiate) et une fiche (Bing Places, lue par
 * la fenêtre connectée, donc suivie jusqu'au résultat). Lecture seule chez Bing.
 */
import { AppWindow, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { suivreFicheBing, synchroniserFicheBing, synchroniserSiteBing } from "@/app/(app)/planner/clients/actions-bing";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { cn } from "@planner/lib/utils";

const CLASSE_MESSAGE = "w-full text-[13px] leading-relaxed font-medium text-foreground";
/** Une fois la fenêtre demandée, l'ancien « elle n'est pas ouverte » ne doit plus rester affiché. */
const SUITE_FENETRE =
  "Quand la liste de tes entreprises s'affiche dans la fenêtre Bing Places, laisse-la ouverte, reviens ici et clique sur « Synchroniser ».";
/** On cesse d'attendre à l'écran après ce délai : la lecture, elle, continue sur le poste. */
const ATTENTE_MAX_MS = 5 * 60_000;

function BoutonSynchro({ enCours, libelle, onClick }: { enCours: boolean; libelle: string; onClick(): void }) {
  return (
    <Button type="button" variant="outline" size="sm" disabled={enCours} onClick={onClick} aria-label={libelle}>
      {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <RefreshCw aria-hidden="true" />}
      {enCours ? "Lecture en cours…" : "Synchroniser"}
    </Button>
  );
}

/** Bouton d'un site : le Planner demande tout de suite ses chiffres à Bing Webmaster. */
export function SynchroSiteBing({ canalId, marqueId, libelle }: { canalId: string; marqueId: string; libelle: string }) {
  const router = useRouter();
  const [absent, setAbsent] = useState(false);
  const [enCours, demarrer] = useTransition();

  function lancer() {
    setAbsent(false);
    demarrer(async () => {
      const resultat = await synchroniserSiteBing({ canalId, marqueId });
      if (!resultat.ok) {
        toast.error(resultat.erreur);
        return;
      }
      if (resultat.trouve) toast.success("Site synchronisé avec Bing : ses chiffres sont à jour.");
      else setAbsent(true);
      router.refresh();
    });
  }

  return (
    <>
      <BoutonSynchro enCours={enCours} libelle={`Synchroniser avec Bing : ${libelle}`} onClick={lancer} />
      {absent && (
        <div role="status" className={CLASSE_MESSAGE}>
          <p>
            Bing a répondu : ce site n&apos;est pas parmi les sites vérifiés de ton compte Bing Webmaster. Ajoute-le là-bas (le plus
            simple : « Importer depuis Google Search Console »), puis clique de nouveau sur « Synchroniser ».
          </p>
          <a
            href="https://www.bing.com/webmasters"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ size: "sm" }), "mt-2")}
          >
            <ExternalLink aria-hidden="true" />
            Ouvrir Bing Webmaster
          </a>
        </div>
      )}
    </>
  );
}

/** Bouton d'une fiche : la lecture se fait dans la fenêtre connectée, on attend son résultat. */
export function SynchroFicheBing({
  canalId,
  marqueId,
  libelle,
  onOuvrirFenetre,
}: {
  canalId: string;
  marqueId: string;
  libelle: string;
  onOuvrirFenetre(): void;
}) {
  const router = useRouter();
  const [attente, setAttente] = useState(false);
  const [message, setMessage] = useState<{ texte: string; fenetre: boolean } | null>(null);
  const [enCours, demarrer] = useTransition();

  useEffect(() => {
    if (!attente) return;
    const debut = Date.now();
    let fini = false;
    const minuteur = setInterval(async () => {
      const suivi = await suivreFicheBing({ canalId, marqueId }).catch(() => null);
      if (fini) return;
      if (suivi?.ok && suivi.etat === "attente") {
        if (Date.now() - debut < ATTENTE_MAX_MS) return;
        setMessage({ texte: "La lecture prend plus de temps que prévu. Elle continue sur ton ordinateur : reviens sur cette page dans quelques minutes.", fenetre: false });
      } else if (suivi?.ok) {
        if ("message" in suivi) setMessage({ texte: suivi.message, fenetre: suivi.etat === "controle" });
        else toast.success("Fiche synchronisée avec Bing Places.");
      } else if (Date.now() - debut < ATTENTE_MAX_MS) {
        return; // coupure passagère : on redemande
      }
      fini = true;
      clearInterval(minuteur);
      setAttente(false);
      router.refresh();
    }, 5_000);
    return () => {
      fini = true;
      clearInterval(minuteur);
    };
  }, [attente, canalId, marqueId, router]);

  function lancer() {
    setMessage(null);
    demarrer(async () => {
      const resultat = await synchroniserFicheBing({ canalId, marqueId });
      if (!resultat.ok) setMessage({ texte: resultat.erreur, fenetre: false });
      else if (resultat.demandee) setAttente(true);
      else setMessage({ texte: resultat.message, fenetre: true });
    });
  }

  function ouvrirFenetre() {
    setMessage({ texte: SUITE_FENETRE, fenetre: false });
    onOuvrirFenetre();
  }

  return (
    <>
      <BoutonSynchro enCours={enCours || attente} libelle={`Synchroniser avec Bing Places : ${libelle}`} onClick={lancer} />
      {message && (
        <div role="status" className={CLASSE_MESSAGE}>
          <p>{message.texte}</p>
          {message.fenetre && (
            <Button type="button" size="sm" className="mt-2" onClick={ouvrirFenetre}>
              <AppWindow aria-hidden="true" />
              Ouvrir la fenêtre
            </Button>
          )}
        </div>
      )}
    </>
  );
}
