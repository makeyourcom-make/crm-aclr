"use client";

/**
 * Carte « Fiches Google par ton Chrome » de l'écran « Connexions » (contrat,
 * section 35), pour les administrateurs : état de l'extension, clé, installation.
 */
import { Copy, KeyRound, MapPin, Play, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  creerCleFichesGoogle,
  relireFichesGoogle,
  reprendreFichesGoogle,
  supprimerCleFichesGoogle,
} from "@/app/(app)/planner/connexions/actions-fiches-google";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import type { EtatChrome } from "@planner/lib/fiches-google/chrome";
import { formatRelatif, pluriel } from "@planner/lib/format";

const ETAPES = [
  "Dans ton Chrome habituel, celui où tes fiches Google sont ouvertes, va à l'adresse chrome://extensions.",
  "En haut à droite, active « Mode développeur », puis clique sur « Charger l'extension non empaquetée ».",
  "Choisis le dossier « extension-google », dans le dossier « Planner » de ton ordinateur.",
  "Crée la clé ci-dessus et copie-la.",
  "Clique sur l'icône de l'extension (pièce de puzzle, en haut à droite de Chrome), colle la clé, puis « Enregistrer et vérifier ».",
];

export function CarteFichesGoogle({ etat }: { etat: EtatChrome }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [cle, setCle] = useState<string | null>(null);

  // Tant qu'on attend l'extension, la carte se met à jour toute seule.
  const attend = etat.cleCreee && (!etat.enLigne || etat.nbFiches === 0);
  useEffect(() => {
    if (!attend) return;
    const minuteur = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 10_000);
    return () => clearInterval(minuteur);
  }, [attend, router]);

  function creer() {
    if (etat.cleCreee && !window.confirm("Remplacer la clé ? L'ancienne s'arrête tout de suite : il faudra coller la nouvelle dans l'extension.")) return;
    demarrer(async () => {
      const resultat = await creerCleFichesGoogle();
      if (!resultat.ok) toast.error(resultat.erreur);
      else setCle(resultat.valeur);
      router.refresh();
    });
  }

  function lancer(geste: () => Promise<{ ok: true } | { ok: false; erreur: string }>, succes: string) {
    demarrer(async () => {
      const resultat = await geste();
      if (resultat.ok) toast.success(succes);
      else toast.error(resultat.erreur);
      router.refresh();
    });
  }

  const ligneEtat = !etat.cleCreee
    ? "Pas encore installée."
    : etat.enLigne
      ? `Chrome est ouvert et relié. ${pluriel(etat.nbFiches, "fiche lue", "fiches lues")}, ${pluriel(etat.nbCanauxRelies, "canal relié", "canaux reliés")}.`
      : etat.vuLe
        ? `Chrome est fermé ou l'extension est arrêtée. Dernier passage ${formatRelatif(etat.vuLe)}.`
        : "La clé est créée. On attend le premier passage de l'extension.";

  return (
    <CarteSection
      id="fiches-google"
      titre="Fiches Google par ton Chrome"
      icone={MapPin}
      teinte={etat.enLigne && !etat.pause ? "vert" : "bleu"}
      description="Une petite extension programme les posts de tes clients sur leurs fiches, dans ton Chrome déjà connecté. Chrome doit être ouvert au moment de programmer, jusqu'à trois jours avant ; ensuite Google publie tout seul."
    >
      <p role="status" className="text-sm font-bold text-foreground">
        {ligneEtat}
      </p>

      {etat.pause && (
        <Encart teinte="or" icone={TriangleAlert} titre="En pause : Google te demande quelque chose" className="mt-3">
          <p>{etat.pause} Rien ne part en attendant.</p>
          <Button
            type="button"
            size="sm"
            className="mt-2"
            disabled={enCours}
            onClick={() => lancer(reprendreFichesGoogle, "C'est reparti au prochain passage, dans la minute.")}
          >
            <Play aria-hidden /> Reprendre
          </Button>
        </Encart>
      )}

      {cle && (
        <Encart teinte="bleu" titre="Copie la clé maintenant" className="mt-3" vivant>
          <p>Elle ne sera plus affichée. Colle-la seulement dans l&apos;extension.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              type="password"
              readOnly
              value={cle}
              aria-label="Clé de l'extension"
              className="h-9 min-w-0 flex-1 basis-52 rounded-[10px] border border-border bg-background px-3 font-mono text-[13px]"
              onFocus={(e) => e.target.select()}
            />
            <Button
              type="button"
              size="sm"
              onClick={() =>
                navigator.clipboard.writeText(cle).then(
                  () => toast.success("Clé copiée."),
                  () => toast.error("La copie n'a pas marché : clique dans la case, puis Ctrl + C."),
                )
              }
            >
              <Copy aria-hidden /> Copier
            </Button>
          </div>
        </Encart>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant={etat.cleCreee ? "outline" : "default"} disabled={enCours} onClick={creer}>
          <KeyRound aria-hidden /> {etat.cleCreee ? "Remplacer la clé" : "Créer la clé"}
        </Button>
        {etat.nbFiches > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={enCours}
            onClick={() => lancer(relireFichesGoogle, "Ton Chrome relira la liste à son prochain passage, dans la minute s'il est ouvert.")}
          >
            <RefreshCw aria-hidden /> Relire la liste des fiches
          </Button>
        )}
        {etat.cleCreee && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={enCours}
            onClick={() => {
              if (window.confirm("Couper l'extension ? Les posts Google en attente ne partiront plus.")) {
                setCle(null);
                lancer(supprimerCleFichesGoogle, "Extension coupée.");
              }
            }}
          >
            <Trash2 aria-hidden /> Couper
          </Button>
        )}
      </div>

      <details className="mt-4" open={!etat.vuLe}>
        <summary className="cursor-pointer text-sm font-bold text-foreground">Installer l&apos;extension, une seule fois</summary>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-foreground">
          {ETAPES.map((etape) => (
            <li key={etape}>{etape}</li>
          ))}
        </ol>
      </details>
      <p className={CLASSE_AIDE}>
        Ensuite, ouvre un client, onglet « Canaux », et choisis sa fiche. Un canal relié publie pour de vrai : ses prochains posts
        programmés partent sur la fiche.
      </p>
    </CarteSection>
  );
}
