import { ChartColumn, History, MessageSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { BadgeStatut } from "@planner/components/commun/badge-statut";
import { CarteSection } from "@planner/components/commun/carte-section";
import { EntetePage } from "@planner/components/commun/entete-page";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { PageShell } from "@planner/components/commun/page-shell";
import { Commentaires } from "@planner/components/publications/commentaires";
import { EditeurPublication } from "@planner/components/publications/editeur-publication";
import { aujourdhuiLocal } from "@planner/components/publications/formulaire";
import { Historique } from "@planner/components/publications/historique";
import { PanneauRetour } from "@planner/components/publications/panneau-retour";
import { estModifiable } from "@planner/components/publications/textes";
import { VueVerrouillee } from "@planner/components/publications/vue-verrouillee";
import { formatLongDansFuseau, utcVersLocal } from "@planner/lib/dates";
import { formatDateHeure, formatNombre, pluriel } from "@planner/lib/format";
import { visibleParClient } from "@planner/lib/permissions";
import { preuvesDesCibles } from "@planner/lib/poste";
import {
  listerMarques,
  marqueParId,
  nomPublication,
  publicationParId,
} from "@planner/lib/publications/requetes";
import { retourDePublication } from "@planner/lib/publications/retour";
import { resultatsDePublication } from "@planner/lib/resultats/lecture";
import { retourDe } from "@planner/lib/retours-client";
import { exigerEquipe } from "@planner/lib/session";

export const metadata: Metadata = { title: "Publication" };

/**
 * Une publication : l'éditeur tant qu'elle se modifie (brouillon, ou
 * programmée dont rien n'est parti), une vue en lecture seule ensuite (envoi
 * commencé, publiée, en échec, annulée). Dessous : commentaires et historique.
 */
export default async function PagePublication({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ retour?: string | string[] }>;
}) {
  const acteur = await exigerEquipe();
  const { id } = await params;
  const { retour: origine } = await searchParams;

  // L'identifiant vient du navigateur : la requête ne renvoie que ce que la personne peut voir.
  const publication = await publicationParId(acteur, id);
  if (!publication) notFound();

  const [marque, marques, preuves, retourClient, resultats] = await Promise.all([
    marqueParId(acteur, publication.marque.id),
    listerMarques(acteur),
    // Captures prises par les fenêtres connectées, canal par canal.
    preuvesDesCibles(
      acteur,
      publication.cibles.map((c) => c.id),
    ),
    retourDe(acteur, publication),
    resultatsDePublication(publication.cibles.map((c) => ({ canalId: c.canalId, reseau: c.reseau, urlPublique: c.urlPublique }))),
  ]);
  if (!marque) notFound();

  // Son client figure toujours dans la liste, même archivé.
  const choix = marques.some((m) => m.id === marque.id) ? marques : [marque, ...marques];
  const modifiable = estModifiable(publication);
  const retour = retourDePublication(
    origine,
    marque,
    publication.dateProgrammee
      ? utcVersLocal(new Date(publication.dateProgrammee), publication.fuseau).slice(0, 10)
      : null,
  );
  const quand = publication.dateProgrammee
    ? formatLongDansFuseau(new Date(publication.dateProgrammee), publication.fuseau)
    : "Pas encore de date";

  const apres = (
    <>
      {resultats.length > 0 && (
        <CarteSection titre="Résultats" icone={ChartColumn} teinte="bleu" description={`Relevés le ${formatDateHeure(resultats[0].releveLe)}`}>
          <ul className="flex flex-col divide-y divide-border">
            {resultats.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-[13px] font-semibold">
                <span className="font-bold text-foreground">{r.canal.libelle}</span>
                <span className="text-muted-foreground tabular-nums">
                  {[
                    r.vues !== null && pluriel(r.vues, "vue"),
                    r.jaime !== null && `${formatNombre(r.jaime)} J'aime`,
                    r.commentaires !== null && pluriel(r.commentaires, "commentaire"),
                    r.partages !== null && pluriel(r.partages, "partage"),
                    r.enregistrements !== null && pluriel(r.enregistrements, "enregistrement"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </CarteSection>
      )}
      <CarteSection
        titre="Commentaires"
        icone={MessageSquare}
        teinte="or"
        description={
          publication.commentaires.length > 0
            ? pluriel(publication.commentaires.length, "message")
            : "Échanges avec le client et notes de l'équipe."
        }
      >
        <Commentaires
          publicationId={publication.id}
          commentaires={publication.commentaires}
          visibleDuClient={visibleParClient(publication)}
        />
      </CarteSection>
      <CarteSection titre="Historique" icone={History} teinte="navy">
        <Historique evenements={publication.evenements} />
      </CarteSection>
    </>
  );

  return (
    <PageShell largeur="large">
      <EntetePage
        titre={nomPublication(publication, 80)}
        filAriane={<LienRetour href={retour.href}>{retour.libelle}</LienRetour>}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Link
              href={`/planner/clients/${marque.id}`}
              className="inline-flex min-h-10 items-center gap-2 rounded-[8px] font-bold text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
            >
              <AvatarMarque marque={marque} taille={24} />
              {marque.nom}
            </Link>
            <span>{quand}</span>
            <BadgeStatut etat={publication.etat} />
            {publication.creePar && <span>Préparée par {publication.creePar.nom}</span>}
          </span>
        }
      />

      {retourClient && (
        <div className="mb-5">
          <PanneauRetour publicationId={publication.id} retour={retourClient} medias={publication.medias} />
        </div>
      )}

      {modifiable ? (
        <EditeurPublication publication={publication} marques={choix} apres={apres} />
      ) : (
        <VueVerrouillee
          publication={publication}
          marques={choix}
          minCopie={aujourdhuiLocal(new Date(), publication.fuseau)}
          preuves={preuves}
          apres={apres}
        />
      )}
    </PageShell>
  );
}
