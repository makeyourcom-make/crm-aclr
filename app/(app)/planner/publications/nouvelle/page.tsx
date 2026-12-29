import { Building2, PenLine, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { PageShell } from "@planner/components/commun/page-shell";
import { EncartCreations } from "@planner/components/creation/mes-creations";
import { EditeurPublication } from "@planner/components/publications/editeur-publication";
import { heureDepuisAdresse } from "@planner/components/publications/formulaire";
import { buttonVariants } from "@planner/components/ui/button";
import { aAccesCreation } from "@planner/lib/creation";
import { PUBLICATION_MAX } from "@planner/lib/medias/dossiers-regles";
import { listerMarques, mediasDeLaMarque } from "@planner/lib/publications/requetes";
import { exigerEquipe } from "@planner/lib/session";

export const metadata: Metadata = { title: "Nouvelle publication" };

type Parametres = Promise<Record<string, string | string[] | undefined>>;

function premier(valeur: string | string[] | undefined): string | null {
  const v = Array.isArray(valeur) ? valeur[0] : valeur;
  return v ?? null;
}

/**
 * Nouvelle publication. Lien direct accepté depuis les autres écrans :
 * `/planner/publications/nouvelle?marque=<id>&date=<yyyy-MM-dd>&heure=<HH:mm>`
 * (les trois paramètres sont facultatifs).
 */
export default async function PageNouvellePublication({
  searchParams,
}: {
  searchParams: Parametres;
}) {
  const acteur = await exigerEquipe();
  const parametres = await searchParams;
  const [marques, creation] = await Promise.all([listerMarques(acteur), aAccesCreation(acteur)]);

  // Le client de l'adresse n'est retenu que s'il fait partie de ceux de la personne.
  const marqueVoulue = premier(parametres.marque);
  const marque = marques.find((m) => m.id === marqueVoulue) ?? null;
  const marqueId = marque?.id ?? null;
  const heureLocale = heureDepuisAdresse(premier(parametres.date), premier(parametres.heure));
  // Fichiers choisis dans la médiathèque (contrat, section 96) : dans l'ordre choisi, et de ce client seulement.
  const idsMedias = [...new Set((premier(parametres.medias) ?? "").split(",").filter(Boolean))].slice(0, PUBLICATION_MAX);
  const medias = marqueId && idsMedias.length > 0 ? await mediasDeLaMarque(marqueId, idsMedias) : [];
  // Ouverte depuis le calendrier d'un client : on y revient, à la semaine du jour choisi.
  const semaine = heureLocale ? `?semaine=${heureLocale.slice(0, 10)}` : "";

  return (
    <PageShell largeur="large">
      <EntetePage
        titre="Nouvelle publication"
        icone={PenLine}
        teinte="coral"
        filAriane={
          marque ? (
            <LienRetour href={`/planner/clients/${marque.id}${semaine}`}>Calendrier {marque.nom}</LienRetour>
          ) : (
            <LienRetour href="/planner/publications">Publications</LienRetour>
          )
        }
      />

      {marques.length === 0 ? (
        <EtatVide
          icone={Building2}
          teinte="bleu"
          titre="Il faut d'abord un client"
          description="Une publication se prépare toujours pour un client. Crée sa fiche et ajoute ses canaux, puis reviens ici."
          action={
            <Link href="/planner/clients" className={buttonVariants({ size: "lg" })}>
              Ouvrir les clients
            </Link>
          }
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-5">
          {creation && <EncartCreations acteur={acteur} />}
          {creation && (
            <Link
              href={`/planner/publications/creer?${new URLSearchParams({ ...(marqueId ? { marque: marqueId } : {}), ...(heureLocale ? { date: heureLocale.slice(0, 10), heure: heureLocale.slice(11, 16) } : {}) })}`}
              className="flex min-w-0 items-center gap-4 rounded-[20px] bg-navy-700 p-5 text-white shadow-arena outline-none hover:bg-navy-600 focus-visible:ring-4 focus-visible:ring-navy-100"
            >
              <Sparkles aria-hidden="true" className="size-6 shrink-0" />
              <span className="min-w-0">
                <span className="block font-display text-lg font-extrabold">Créer avec Claude</span>
                <span className="block text-sm text-white/80">Montre une inspiration, dis ce que tu veux : Claude prépare le carrousel, le Reel ou l&apos;image, et tu corriges.</span>
              </span>
            </Link>
          )}
          <EditeurPublication publication={null} marques={marques} depart={{ marqueId, heureLocale, medias }} />
        </div>
      )}
    </PageShell>
  );
}
