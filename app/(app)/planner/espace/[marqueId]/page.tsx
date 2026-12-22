import { Eye } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { Encart } from "@planner/components/commun/encart";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { ChainesYoutube } from "@planner/components/validation/chaines-youtube";
import { chargerEspace, chargerMarques } from "@planner/components/validation/chargement";
import { EspaceMarque } from "@planner/components/validation/espace-marque";
import type { ActionsValidation } from "@planner/components/validation/types";
import { prisma } from "@planner/lib/db";
import { COOKIE_RETOUR_YOUTUBE, lireRetourYoutube } from "@planner/lib/google/cookies";
import { estEquipe, whereMarques } from "@planner/lib/permissions";
import { exigerClient } from "@planner/lib/session";
import { chainesDeLEspace } from "@planner/lib/youtube/connexion";

import {
  approuverPublication,
  commenterPublication,
  demanderModificationPublication,
  preparerExemplePublication,
  toutApprouver,
} from "../actions";

export const metadata: Metadata = { title: "Votre espace" };

const ACTIONS: ActionsValidation = {
  approuver: approuverPublication,
  demanderModification: demanderModificationPublication,
  commenter: commenterPublication,
  toutApprouver,
  preparerExemple: preparerExemplePublication,
};

/**
 * Espace d'une marque : à valider, calendrier, publiées. Une marque qui n'est
 * pas celle de la personne répond « introuvable », exactement comme une marque
 * qui n'existe pas.
 */
export default async function PageEspaceMarque({
  params,
  searchParams,
}: {
  params: Promise<{ marqueId: string }>;
  searchParams: Promise<{ [cle: string]: string | string[] | undefined }>;
}) {
  const acteur = await exigerClient();
  const [{ marqueId }, parametres] = await Promise.all([params, searchParams]);

  const apercuEquipe = estEquipe(acteur);

  // Un client voit ses entreprises dans un sélecteur en tête (pour basculer de
  // l'une à l'autre). Pour un membre de l'équipe en aperçu, on garde le simple
  // lien de retour : son vrai sélecteur de clients est dans l'interface agence.
  const [donnees, marquesClient] = await Promise.all([
    chargerEspace(acteur, marqueId, parametres, new Date(), true),
    apercuEquipe ? Promise.resolve(null) : chargerMarques(acteur),
  ]);
  if (!donnees) notFound();

  const marquesSelecteur =
    marquesClient && marquesClient.length > 1
      ? marquesClient.map((m) => ({
          id: m.marque.id,
          nom: m.marque.nom,
          logoUrl: m.marque.logoUrl,
          couleur: m.marque.couleur,
          nbAValider: m.nbAValider,
        }))
      : undefined;

  // Pour l'aperçu équipe, le lien de retour n'a de sens que s'il y a plusieurs marques.
  const plusieurs =
    apercuEquipe &&
    (await prisma.marque.count({
      where: { AND: [whereMarques(acteur), { archive: false }] },
      take: 2,
    })) > 1;

  // Chaînes YouTube que le client peut connecter lui-même, et message au retour de l'écran de Google.
  const [chaines, temoins] = await Promise.all([chainesDeLEspace(acteur, donnees.marque.id), cookies()]);
  const retourYoutube = lireRetourYoutube(temoins.get(COOKIE_RETOUR_YOUTUBE)?.value);

  return (
    <EspaceMarque
      donnees={donnees}
      base={`/planner/espace/${donnees.marque.id}`}
      actions={ACTIONS}
      marques={marquesSelecteur}
      filAriane={plusieurs ? <LienRetour href="/planner/espace">Toutes vos marques</LienRetour> : undefined}
      bandeau={
        <>
          {estEquipe(acteur) && (
            <Encart teinte="bleu" icone={Eye}>
              Vous voyez l&apos;espace tel que le client le voit. Les boutons sont inactifs dans cet
              aperçu.
            </Encart>
          )}
          <ChainesYoutube marqueId={donnees.marque.id} etat={chaines} retour={retourYoutube} />
        </>
      }
    />
  );
}
