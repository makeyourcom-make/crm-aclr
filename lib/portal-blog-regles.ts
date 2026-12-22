/** « Mon blog » (espace client) : ce que le client lit de l'état d'un article. Fichier pur. */
export type EtatBlog = "a_definir" | "a_venir" | "preparation" | "a_valider" | "correction" | "programme" | "en_ligne";

export const LIBELLES_BLOG: Record<EtatBlog, string> = {
  a_definir: "Sujet à définir",
  a_venir: "À venir",
  preparation: "En préparation",
  a_valider: "À valider",
  correction: "Correction en cours",
  programme: "Programmé",
  en_ligne: "En ligne",
};

/** Un brouillon n'est jamais montré : le client ne lit que ce que l'équipe a relu et programmé. */
export function etatBlog(sujet: string, article: { statut: string; validation: string } | null): EtatBlog {
  if (!article || article.statut === "ANNULE") return sujet ? "a_venir" : "a_definir";
  if (article.statut === "PUBLIE" || article.statut === "PARTIEL") return "en_ligne";
  if (article.statut !== "PROGRAMME") return "preparation";
  if (article.validation === "EN_ATTENTE") return "a_valider";
  if (article.validation === "MODIFS_DEMANDEES") return "correction";
  return article.validation === "A_ENVOYER" ? "preparation" : "programme";
}

/** Les états où l'article peut être lu en entier. */
export const lisible = (etat: EtatBlog) => ["a_valider", "correction", "programme", "en_ligne"].includes(etat);

/** « 2027 », ou « 2027 - 2028 » pour un plan à cheval sur deux années. */
export function anneesDuPlan(dates: string[]): string {
  const annees = [...new Set(dates.map((d) => d.slice(0, 4)))].sort();
  return annees.length > 1 ? `${annees[0]} - ${annees.at(-1)}` : (annees[0] ?? "");
}
