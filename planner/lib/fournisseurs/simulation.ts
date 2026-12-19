/**
 * Fournisseur SIMULATION : rien ne sort, jamais. Sert aux essais, aux tests
 * et au garde-fou global (en mode « simulation », tous les canaux passent ici).
 *
 * - le texte contient « #echec »    → erreur définitive ;
 * - le texte contient « #instable » → erreur passagère au premier essai, puis réussite ;
 * - sinon → publiée, avec un lien factice.
 *
 * Fichier pur : aucun appel réseau, aucun accès à la base.
 */
import {
  ErreurFournisseur,
  type ContexteCible,
  type FournisseurPublication,
  type ResultatPublication,
  type ResultatVerification,
} from "@planner/lib/fournisseurs/types";

export const MOT_CLE_ECHEC = "#echec";
export const MOT_CLE_INSTABLE = "#instable";

/** Lien factice d'une publication simulée (domaine réservé aux essais : il ne mène nulle part). */
export function lienSimule(cibleId: string): string {
  return `https://example.test/simulation/${encodeURIComponent(cibleId)}`;
}

function contient(texte: string, motCle: string): boolean {
  return texte.toLowerCase().includes(motCle);
}

export const fournisseurSimulation: FournisseurPublication = {
  id: "SIMULATION",
  nom: "Simulation",
  delaiPreparationMinutes: 0,
  reseaux: ["FACEBOOK", "INSTAGRAM", "LINKEDIN", "TIKTOK", "YOUTUBE", "GBP", "SITE_WEB"],
  repriseSansRisque: true,

  async etat() {
    return { pret: true };
  },

  async publier(ctx: ContexteCible): Promise<ResultatPublication> {
    if (contient(ctx.texte, MOT_CLE_ECHEC)) {
      throw new ErreurFournisseur({
        code: "SIMULATION_ECHEC",
        definitive: true,
        messageClair:
          "La simulation a refusé cette publication parce que son texte contient « #echec ». C'est un essai : duplique la publication sans ce mot-clé pour la voir partir.",
      });
    }
    if (contient(ctx.texte, MOT_CLE_INSTABLE) && ctx.cible.tentative <= 1) {
      throw new ErreurFournisseur({
        code: "SIMULATION_INSTABLE",
        definitive: false,
        messageClair:
          "La simulation a joué une panne passagère parce que le texte contient « #instable ». Un nouvel essai aura lieu tout seul dans quelques minutes.",
      });
    }
    return {
      statut: "PUBLIE",
      idExterne: `simulation-${ctx.cible.id}`,
      urlPublique: lienSimule(ctx.cible.id),
      note: "Simulation : rien n'a été publié sur le réseau.",
    };
  },

  /** Une cible simulée laissée « envoyée » (données de démonstration) est confirmée telle quelle. */
  async verifier(ctx: ContexteCible): Promise<ResultatVerification> {
    return { statut: "PUBLIE", urlPublique: lienSimule(ctx.cible.id) };
  },
};
