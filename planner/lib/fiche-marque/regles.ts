/** Fiche de marque d'un client (contrat, section 43) : rubriques et limites. Fichier pur. */
import { z } from "zod";

export const RUBRIQUE_MAX = 1500;

export const RUBRIQUES = [
  { cle: "activite", titre: "Qui est ce client", aide: "Ce qu'il fait, où, et ce qui le rend différent." },
  { cle: "publicVise", titre: "À qui on parle", aide: "Âge, région, centres d'intérêt, ce que ces gens cherchent." },
  { cle: "objectifs", titre: "Objectifs", aide: "Ce que les publications doivent apporter : abonnés, appels, réservations…" },
  { cle: "ton", titre: "Ton et langue", aide: "Langue, tu ou vous, longueur des textes, émojis, hashtags." },
  { cle: "sujets", titre: "Sujets à traiter", aide: "Les thèmes qui reviennent, et ceux qui marchent le mieux." },
  { cle: "interdits", titre: "Interdits", aide: "Sujets, mots, images ou promesses à ne jamais publier." },
  { cle: "rythme", titre: "Rythme", aide: "Combien de publications, sur quels réseaux, à quelles heures." },
  { cle: "exemples", titre: "Textes réussis", aide: "Deux ou trois textes qui sonnent juste, à prendre comme modèle." },
] as const;

export type CleRubrique = (typeof RUBRIQUES)[number]["cle"];
export type ContenuFiche = Record<CleRubrique, string>;

export const FICHE_VIDE: ContenuFiche = { activite: "", publicVise: "", objectifs: "", ton: "", sujets: "", interdits: "", rythme: "", exemples: "" };

const rubrique = z.string().trim().max(RUBRIQUE_MAX, `${RUBRIQUE_MAX} caractères au plus par rubrique.`);
export const SchemaContenu = z.object({
  activite: rubrique,
  publicVise: rubrique,
  objectifs: rubrique,
  ton: rubrique,
  sujets: rubrique,
  interdits: rubrique,
  rythme: rubrique,
  exemples: rubrique,
});

export const SchemaFiche = z.object({
  contenu: SchemaContenu,
  /** Faux : texte préparé par Claude, qu'aucune personne n'a encore relu. */
  relue: z.boolean(),
  modifieLe: z.string(),
  modifiePar: z.string(),
});
export type FicheMarque = z.infer<typeof SchemaFiche>;
