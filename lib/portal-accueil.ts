/** « Accueil » de l'espace client : ce qui attend le client et ce qui vient. Fichier pur, testé. */
import type { MarqueEspace, PublicationEspace } from "@/lib/planner-espace";
import type { PlanningBlog } from "@/lib/portal-blog";

const RESEAU: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  TIKTOK: "TikTok",
  YOUTUBE: "YouTube",
  GBP: "Fiche Google",
  SITE_WEB: "Site internet",
};

export interface LigneAccueil {
  id: string;
  /** « Mercredi 30 décembre à 17h00 », ou le jour seul pour un article pas encore écrit. */
  quand: string;
  titre: string;
  /** Réseaux, ou « Article de blog » ; l'entité devant quand le client en a plusieurs. */
  detail: string;
  vignette: string | null;
  href: string | null;
  /** « Correction en cours », sinon null. */
  note: string | null;
}

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function jourLong(d: Date, fuseau: string): string {
  return majuscule(new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: fuseau }).format(d));
}

function quandPublication(p: PublicationEspace): string {
  if (!p.dateProgrammee) return "Date à définir";
  const d = new Date(p.dateProgrammee);
  const heure = new Intl.DateTimeFormat("fr-CH", { hour: "2-digit", minute: "2-digit", timeZone: p.fuseau }).format(d).replace(":", "h");
  return `${jourLong(d, p.fuseau)} à ${heure}`;
}

const estArticle = (p: PublicationEspace) => p.reseaux.some((r) => r.format === "ARTICLE");

/** Le titre d'un article est dans le planning du blog ; la publication n'a que son texte. */
const titresDesArticles = (plannings: readonly PlanningBlog[]) =>
  new Map(plannings.flatMap((b) => b.lignes.flatMap((l) => (l.articleId ? [[l.articleId, l.titre] as const] : []))));

function ligne(p: PublicationEspace, nomMarque: string | null, onglet: "a-valider" | "programmees", titres: Map<string, string>): LigneAccueil {
  const article = estArticle(p);
  const premier = p.medias[0];
  const reseaux = article ? "Article de blog" : [...new Set(p.reseaux.map((r) => RESEAU[r.reseau] ?? r.reseau))].join(", ");
  const premiereLigne = (p.texte.trim() || p.reseaux.find((r) => r.texte?.trim())?.texte?.trim() || "").split("\n")[0];
  return {
    id: p.id,
    quand: quandPublication(p),
    titre: titres.get(p.id) || premiereLigne || (article ? "Article" : p.reseaux.some((r) => r.format === "STORY") ? "Story" : "Publication"),
    detail: [nomMarque, reseaux].filter(Boolean).join(" · "),
    vignette: premier ? (premier.vignetteUrl ?? (premier.type === "IMAGE" ? premier.url : null)) : null,
    href: article ? `/espace-client/blog/${p.id}` : `/espace-client/publications?onglet=${onglet}&marque=${p.marqueId}`,
    note: p.attendReponse ? "Votre réponse est attendue" : p.retour === "en_cours" ? "Correction en cours" : null,
  };
}

const parDate = (a: PublicationEspace, b: PublicationEspace) => (a.dateProgrammee ?? "9").localeCompare(b.dateProgrammee ?? "9");

/** Ce qui attend l'avis du client, le plus pressé d'abord. */
export function aValider(marques: readonly MarqueEspace[], plannings: readonly PlanningBlog[]): LigneAccueil[] {
  const titres = titresDesArticles(plannings);
  const nom = (m: MarqueEspace) => (marques.length > 1 ? m.nom : null);
  return marques
    .flatMap((m) => m.aValider.map((p) => ({ p, m })))
    .sort((a, b) => parDate(a.p, b.p))
    .map(({ p, m }) => ligne(p, nom(m), "a-valider", titres));
}

/** Les publications où l'équipe attend une précision du client. */
export function aRepondre(marques: readonly MarqueEspace[]): LigneAccueil[] {
  const nom = (m: MarqueEspace) => (marques.length > 1 ? m.nom : null);
  return marques
    .flatMap((m) => m.programmees.filter((p) => p.attendReponse).map((p) => ({ p, m })))
    .sort((a, b) => parDate(a.p, b.p))
    .map(({ p, m }) => ligne(p, nom(m), "programmees", new Map()));
}

/** Les publications programmées et les prochains articles du planning, dans l'ordre. Un article programmé ne compte qu'une fois. */
export function aVenir(marques: readonly MarqueEspace[], plannings: readonly PlanningBlog[], maintenant: Date): LigneAccueil[] {
  const titres = titresDesArticles(plannings);
  const plusieurs = new Set([...marques.map((m) => m.id), ...plannings.map((p) => p.marqueId)]).size > 1;
  const publications = marques.flatMap((m) =>
    m.programmees
      .filter((p) => p.dateProgrammee !== null && new Date(p.dateProgrammee) >= maintenant)
      .map((p) => ({ le: p.dateProgrammee as string, ligne: ligne(p, plusieurs ? m.nom : null, "programmees", titres) })),
  );
  const aujourdhui = maintenant.toISOString().slice(0, 10);
  const articles = plannings.flatMap((b) =>
    b.lignes
      // Lisible : il est déjà parmi les publications, programmées ou à valider.
      .filter((l) => l.articleId === null && l.titre && l.date >= aujourdhui && (l.etat === "a_venir" || l.etat === "preparation"))
      .map((l) => ({
        le: `${l.date}T00:00:00.000Z`,
        ligne: {
          id: l.id,
          quand: jourLong(new Date(`${l.date}T00:00:00Z`), "UTC"),
          titre: l.titre,
          detail: [plusieurs ? b.marque : null, "Article de blog"].filter(Boolean).join(" · "),
          vignette: null,
          href: "/espace-client/blog",
          note: l.etat === "preparation" ? "En préparation" : null,
        },
      })),
  );
  return [...publications, ...articles].sort((a, b) => a.le.localeCompare(b.le)).map((x) => x.ligne);
}
