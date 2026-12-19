/**
 * Lecture du tableau de bord de l'équipe : « qu'est-ce qui m'attend
 * aujourd'hui ? ».
 *
 * Toutes les requêtes passent par `wherePublications` / `whereMarques`
 * (lib/permissions.ts) : un collaborateur limité à certains clients ne reçoit
 * que ceux-là. Les clients archivés sont écartés, comme dans les compteurs.
 * Le résultat est sérialisable (dates ISO) et ne contient que ce que l'écran
 * affiche.
 *
 * Côté serveur uniquement (charge Prisma).
 */
import type { EtatValidation, Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { whereMarques, wherePublications, type Acteur } from "@planner/lib/permissions";
import { exigerMembreEquipe } from "@planner/lib/pilotage/acces";
import { lireEtatMoteur } from "@planner/lib/pilotage/moteur";
import { grouperParJour, raisonEchec } from "@planner/lib/pilotage/textes";
import type {
  GroupeCanaux,
  LectureMoteur,
  LigneAttente,
  LigneEchec,
  LigneManuelle,
  LignePublication,
  LigneRetard,
  ListeCoupee,
  TableauDeBord,
} from "@planner/lib/pilotage/types";
import { etatCombine } from "@planner/lib/publications/etat";
import { nomPublication } from "@planner/lib/publications/nom";
import { compteursTableauDeBord } from "@planner/lib/publications/requetes";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";

const HEURE = 60 * 60 * 1000;
const JOUR = 24 * HEURE;

/** Nombre de lignes montrées par bloc. */
export const LIMITE_BLOC = 6;
/** Nombre de publications montrées dans « Les 7 prochains jours ». */
export const LIMITE_AGENDA = 30;
/** En dessous de ce délai, une publication non approuvée est signalée avec les retards. */
export const IMMINENCE_HEURES = 24;
export const JOURS_AGENDA = 7;

const NON_VALIDEES: EtatValidation[] = ["A_ENVOYER", "EN_ATTENTE", "MODIFS_DEMANDEES"];

export interface OptionsTableauDeBord {
  maintenant?: Date;
  /** Lignes par bloc (défaut : LIMITE_BLOC). */
  limite?: number;
  limiteAgenda?: number;
  /** Remplace la lecture de l'état du moteur (tests). */
  lireMoteur?: (maintenant: Date) => Promise<LectureMoteur>;
}

const SELECTION = {
  id: true,
  titre: true,
  texte: true,
  dateProgrammee: true,
  fuseau: true,
  statut: true,
  validation: true,
  validationEnvoyeeLe: true,
  createdAt: true,
  marque: { select: { id: true, nom: true, couleur: true, logoUrl: true } },
  cibles: {
    orderBy: [{ canal: { ordre: "asc" } }, { createdAt: "asc" }],
    select: {
      id: true,
      statut: true,
      erreur: true,
      canal: { select: { reseau: true, libelle: true } },
    },
  },
  // Dernière demande de modification : depuis quand la correction attend.
  evenements: {
    where: { action: "validation.modifs_demandees" },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { createdAt: true },
  },
} satisfies Prisma.PublicationSelect;

type Lue = Prisma.PublicationGetPayload<{ select: typeof SELECTION }>;

function versLigne(p: Lue, maintenant: Date): LignePublication {
  const presents = new Set(p.cibles.filter((c) => c.statut !== "ANNULE").map((c) => c.canal.reseau));
  return {
    id: p.id,
    nom: nomPublication(p, 80),
    marque: p.marque,
    dateProgrammee: p.dateProgrammee ? p.dateProgrammee.toISOString() : null,
    fuseau: p.fuseau,
    etat: etatCombine(p, maintenant),
    reseaux: LISTE_RESEAUX.filter((r) => presents.has(r)),
  };
}

function couper<T>(lignes: T[], limite: number): ListeCoupee<T> {
  return { lignes: lignes.slice(0, limite), plus: lignes.length > limite };
}

/** Tout ce que montre le tableau de bord, pour un membre de l'équipe. */
export async function chargerTableauDeBord(
  acteur: Acteur,
  options: OptionsTableauDeBord = {},
): Promise<TableauDeBord> {
  exigerMembreEquipe(acteur);
  const maintenant = options.maintenant ?? new Date();
  const limite = Math.max(1, Math.floor(options.limite ?? LIMITE_BLOC));
  const limiteAgenda = Math.max(1, Math.floor(options.limiteAgenda ?? LIMITE_AGENDA));
  const bientot = new Date(maintenant.getTime() + IMMINENCE_HEURES * HEURE);
  const horizon = new Date(maintenant.getTime() + JOURS_AGENDA * JOUR);

  const marquesVisibles: Prisma.MarqueWhereInput = {
    AND: [whereMarques(acteur, maintenant), { archive: false }],
  };
  const base: Prisma.PublicationWhereInput = {
    AND: [wherePublications(acteur, maintenant), { marque: { archive: false } }],
  };
  const lister = (
    where: Prisma.PublicationWhereInput,
    ordre: "asc" | "desc",
    combien: number = limite,
  ) =>
    prisma.publication.findMany({
      where: { AND: [base, where] },
      select: SELECTION,
      orderBy: [
        { dateProgrammee: { sort: ordre, nulls: "last" } },
        { createdAt: ordre },
        { id: "asc" },
      ],
      take: combien + 1,
    });
  const enValidation = (validation: EtatValidation) =>
    lister({ statut: "PROGRAMME", validation, dateProgrammee: { gt: bientot } }, "asc");

  const [
    compteurs,
    retards,
    nbBientotEnRetard,
    echecs,
    modifs,
    aEnvoyer,
    enAttente,
    manuelles,
    agenda,
    canaux,
    nbClients,
    nbCanaux,
    nbPublications,
    moteur,
  ] = await Promise.all([
    compteursTableauDeBord(acteur, maintenant),
    lister(
      { statut: "PROGRAMME", validation: { in: NON_VALIDEES }, dateProgrammee: { lte: bientot } },
      "asc",
    ),
    prisma.publication.count({
      where: {
        AND: [
          base,
          {
            statut: "PROGRAMME",
            validation: { in: NON_VALIDEES },
            dateProgrammee: { gt: maintenant, lte: bientot },
          },
        ],
      },
    }),
    lister({ statut: { in: ["ERREUR", "PARTIEL"] } }, "desc"),
    enValidation("MODIFS_DEMANDEES"),
    enValidation("A_ENVOYER"),
    enValidation("EN_ATTENTE"),
    prisma.cible.findMany({
      where: { statut: "A_PUBLIER_MANUELLEMENT", publication: base },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: limite + 1,
      select: {
        id: true,
        updatedAt: true,
        canal: { select: { reseau: true, libelle: true } },
        publication: {
          select: {
            id: true,
            titre: true,
            texte: true,
            dateProgrammee: true,
            fuseau: true,
            marque: { select: { id: true, nom: true, couleur: true, logoUrl: true } },
          },
        },
      },
    }),
    lister(
      { statut: "PROGRAMME", dateProgrammee: { gt: maintenant, lte: horizon } },
      "asc",
      limiteAgenda,
    ),
    prisma.canal.findMany({
      where: { actif: true, statutConnexion: "A_RECONNECTER", marque: marquesVisibles },
      orderBy: [{ marque: { nom: "asc" } }, { ordre: "asc" }, { createdAt: "asc" }],
      take: 200,
      select: {
        id: true,
        reseau: true,
        libelle: true,
        erreurConnexion: true,
        marque: { select: { id: true, nom: true, couleur: true, logoUrl: true } },
      },
    }),
    prisma.marque.count({ where: marquesVisibles }),
    prisma.canal.count({ where: { actif: true, marque: marquesVisibles } }),
    prisma.publication.count({ where: base }),
    (options.lireMoteur ?? lireEtatMoteur)(maintenant),
  ]);

  const lignesRetard: LigneRetard[] = retards.map((p) => ({
    ...versLigne(p, maintenant),
    enRetard: p.dateProgrammee !== null && p.dateProgrammee.getTime() <= maintenant.getTime(),
  }));

  const lignesEchec: LigneEchec[] = echecs.map((p) => ({
    ...versLigne(p, maintenant),
    echecs: p.cibles
      .filter((c) => c.statut === "ERREUR")
      .map((c) => ({
        cibleId: c.id,
        reseau: c.canal.reseau,
        canal: c.canal.libelle,
        raison: raisonEchec(c.erreur),
      })),
    nbPubliees: p.cibles.filter((c) => c.statut === "PUBLIE").length,
  }));

  const enAttenteDe = (lignes: Lue[], depuis: (p: Lue) => Date | null): LigneAttente[] =>
    lignes.map((p) => ({
      ...versLigne(p, maintenant),
      depuis: depuis(p)?.toISOString() ?? null,
    }));

  const lignesManuelles: LigneManuelle[] = manuelles.map((c) => ({
    cibleId: c.id,
    publicationId: c.publication.id,
    nom: nomPublication(c.publication, 80),
    marque: c.publication.marque,
    reseau: c.canal.reseau,
    canal: c.canal.libelle,
    dateProgrammee: c.publication.dateProgrammee
      ? c.publication.dateProgrammee.toISOString()
      : null,
    fuseau: c.publication.fuseau,
    depuis: c.updatedAt.toISOString(),
  }));

  const groupes = new Map<string, GroupeCanaux>();
  for (const canal of canaux) {
    const groupe = groupes.get(canal.marque.id) ?? { marque: canal.marque, canaux: [] };
    groupe.canaux.push({
      id: canal.id,
      reseau: canal.reseau,
      libelle: canal.libelle,
      raison: (canal.erreurConnexion ?? "").trim() || null,
    });
    groupes.set(canal.marque.id, groupe);
  }

  const lignesAgenda = agenda.slice(0, limiteAgenda).map((p) => versLigne(p, maintenant));

  return {
    compteurs,
    nbBientotEnRetard,
    retards: couper(lignesRetard, limite),
    echecs: couper(lignesEchec, limite),
    modifsDemandees: couper(
      enAttenteDe(modifs, (p) => p.evenements[0]?.createdAt ?? null),
      limite,
    ),
    aEnvoyer: couper(
      enAttenteDe(aEnvoyer, (p) => p.createdAt),
      limite,
    ),
    enAttente: couper(
      enAttenteDe(enAttente, (p) => p.validationEnvoyeeLe),
      limite,
    ),
    aPublierALaMain: couper(lignesManuelles, limite),
    agenda: { jours: grouperParJour(lignesAgenda), plus: agenda.length > limiteAgenda },
    canauxAReconnecter: [...groupes.values()],
    demarrage: { nbClients, nbCanaux, nbPublications },
    moteur,
  };
}
