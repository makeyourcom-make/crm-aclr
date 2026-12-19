/** Lecture des résultats chez Meta et YouTube (contrat, section 41). TikTok passe par la fenêtre du compte. */
import type { Canal } from "@myc/planner-prisma";

import { contenusInstagram, contenusPage } from "@planner/lib/meta/api";
import { jetonPageDuCanal } from "@planner/lib/meta/connexion";
import { JOURS_SUIVIS, rangerContenus, type ContenuLu } from "@planner/lib/resultats/stockage";
import { chiffresChaine, contenusChaine } from "@planner/lib/youtube/api";
import { jetonAccesDuCanal } from "@planner/lib/youtube/connexion";

export async function releverContenus(
  canal: Pick<Canal, "id" | "reseau">,
  source: "YOUTUBE" | "META",
  requeteur: typeof fetch = fetch,
  maintenant: Date = new Date(),
): Promise<number> {
  const depuis = new Date(maintenant.getTime() - JOURS_SUIVIS * 86_400_000);
  let contenus: ContenuLu[] = [];
  if (source === "YOUTUBE") {
    const { jeton } = await jetonAccesDuCanal(canal.id, requeteur, maintenant);
    const liste = (await chiffresChaine(jeton, requeteur))?.listeEnvois;
    if (liste) contenus = await contenusChaine(jeton, liste, depuis, requeteur);
  } else {
    const connexion = await jetonPageDuCanal(canal.id);
    if (canal.reseau !== "INSTAGRAM") contenus = await contenusPage(connexion.pageId, connexion.jeton, depuis, requeteur);
    else if (connexion.instagram) contenus = await contenusInstagram(connexion.instagram.id, connexion.jeton, depuis, requeteur);
  }
  return rangerContenus(canal, contenus, maintenant);
}
