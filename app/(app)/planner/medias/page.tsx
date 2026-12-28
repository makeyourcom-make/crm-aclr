import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { adresseMedias, typeDepuisAdresse } from "@planner/components/medias/details";
import { Mediatheque } from "@planner/components/medias/mediatheque";
import { ErreurAcces } from "@planner/lib/erreurs";
import { listerMedias } from "@planner/lib/medias";
import { marquesAvecDossiers } from "@planner/lib/medias/dossiers";
import { listerMarques } from "@planner/lib/publications/requetes";
import { exigerEquipe } from "@planner/lib/session";
import { modeStockage } from "@planner/lib/stockage";

export const metadata: Metadata = { title: "Médiathèque" };

type Parametres = Record<string, string | string[] | undefined>;

function premier(valeur: string | string[] | undefined): string {
  return (Array.isArray(valeur) ? valeur[0] : valeur)?.trim() ?? "";
}

/**
 * Médiathèque : les fichiers de chaque client, à ajouter, renommer, supprimer.
 * Un client rangé en dossiers a aussi `&dossier=<id>` ou `&vue=restants`.
 * Les filtres sont dans l'adresse : `?client=<id>&type=images|videos|documents&q=<nom>&page=<n>`.
 */
export default async function PageMedias({ searchParams }: { searchParams: Promise<Parametres> }) {
  const acteur = await exigerEquipe();
  const parametres = await searchParams;

  // `marque` est l'autre nom du même filtre (liens venus des autres écrans).
  const marqueId = premier(parametres.client) || premier(parametres.marque) || null;
  const type = typeDepuisAdresse(premier(parametres.type));
  const recherche = premier(parametres.q).slice(0, 120);
  const numero = Number.parseInt(premier(parametres.page), 10);

  const [marques, idsDossiers, page] = await Promise.all([
    listerMarques(acteur),
    marquesAvecDossiers(),
    listerMedias(acteur, {
      marqueId,
      type,
      recherche,
      rangement: { dossier: premier(parametres.dossier) || null, restants: premier(parametres.vue) === "restants" },
      page: Number.isFinite(numero) && numero > 0 ? numero : 1,
    }).catch((erreur: unknown) => {
      // Client inconnu ou hors de portée : on revient à la vue d'ensemble, sans rien révéler.
      if (erreur instanceof ErreurAcces) return null;
      throw erreur;
    }),
  ]);
  if (!page) redirect(adresseMedias({ type, recherche }));

  // Seuls l'identifiant et le nom des clients traversent vers le navigateur.
  const clients = marques.map((marque) => ({ id: marque.id, nom: marque.nom }));
  // Client archivé : il n'est plus proposé, on revient à la vue d'ensemble.
  if (marqueId && !clients.some((client) => client.id === marqueId)) {
    redirect(adresseMedias({ type, recherche }));
  }

  return (
    <Mediatheque
      page={page}
      clients={clients}
      avecDossiers={clients.filter((client) => idsDossiers.includes(client.id))}
      filtres={{ marqueId, type, recherche }}
      mode={modeStockage()}
    />
  );
}
