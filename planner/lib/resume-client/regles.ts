/**
 * « Ce qui tourne » pour un client (demande d'Arthur, 18.12, contrat section 68) :
 * sous son nom, une phrase et des pastilles qui disent d'un coup d'œil ce que fait
 * l'agent et ce qui manque. Tout est calculé à partir des vrais réglages : rien
 * n'est écrit à la main, et rien n'est promis qui ne tourne pas. Équipe seulement.
 */
import { FREQUENCES, type EtatLigne, type PlanSite } from "@planner/lib/plan-site/regles";

export type EtatPoint = "actif" | "partiel" | "absent";
/** L'onglet de la fiche client où se règle le point. */
export type OngletResume = "propositions" | "engagement" | "marque" | "statistiques" | "tendances" | "canaux";

export interface PointResume {
  cle: "publications" | "avis" | "fiche_google" | "referencement" | "blog" | "resultats" | "tendances" | "fiche_marque";
  titre: string;
  etat: EtatPoint;
  /** Le rythme ou ce qui manque, en quelques mots. */
  detail: string;
  onglet: OngletResume;
}

export interface Resume {
  phrase: string;
  points: PointResume[];
}

const JOUR = 86_400_000;

/** Ce que le résumé lit ; chaque partie vaut `null` quand elle n'a pas pu être lue (rien n'est alors affirmé). */
export interface DonneesResume {
  maintenant: Date;
  /** Formate une date pour l'affichage (fuseau du client). */
  date: (iso: string) => string;
  agent: {
    actif: boolean;
    autonome: { actif: boolean; arret: string | null } | null;
    propositions: { creeLe: string }[];
  } | null;
  /** Comptes dont les avis et commentaires peuvent être suivis. */
  suivis: { pret: boolean; actif: boolean; passagesParJour: number; reponsesProgrammees: number }[] | null;
  /** Fiches Google du client (vide : il n'en a pas). */
  fichesGoogle: { reliee: boolean; luLe: string | null; revueLe: string | null; aValider: number }[] | null;
  plan: { plan: PlanSite | null; sites: number; /** Un site peut-il recevoir les articles (blog réglé ou WordPress relié) ? */ articlesPossibles: boolean; /** La prochaine ligne du plan, et où en est son article. */ prochainArticle: { date: string; etat: EtatLigne } | null } | null;
  /** Travail régulier sur le site (section 82) ; null : pas de site, ou pas lu. */
  travailSite: { actif: boolean; relie: boolean; chez: string; revueLe: string | null; aValider: number; aFaire: number; seul: boolean } | null;
  /** null : les résultats de ce client ne sont pas suivis. */
  resultats: { suivis: boolean; dernierBilan: string | null } | null;
  tendances: { videos: number; derniere: string | null } | null;
  ficheMarque: { existe: boolean; relue: boolean } | null;
}

function publications(d: DonneesResume): PointResume | null {
  const base = { cle: "publications" as const, titre: "Publications", onglet: "propositions" as const };
  if (!d.agent) return { ...base, etat: "absent", detail: "pas d'agent" };
  if (!d.agent.actif) return { ...base, etat: "absent", detail: "agent arrêté" };
  const depuis = d.maintenant.getTime() - 7 * JOUR;
  const semaine = d.agent.propositions.filter((p) => Date.parse(p.creeLe) >= depuis).length;
  const qui = d.agent.autonome?.actif ? (d.agent.autonome.arret ? "arrêt de sécurité" : "publie tout seul") : "l'équipe valide";
  if (semaine === 0) return { ...base, etat: "partiel", detail: `aucune proposition ces 7 jours · ${qui}` };
  return {
    ...base,
    etat: d.agent.autonome?.arret ? "partiel" : "actif",
    detail: `${semaine} proposée${semaine > 1 ? "s" : ""} ces 7 jours · ${qui}`,
  };
}

function avis(d: DonneesResume): PointResume | null {
  if (!d.suivis) return null;
  const base = { cle: "avis" as const, titre: "Avis et commentaires", onglet: "engagement" as const };
  if (d.suivis.length === 0) return { ...base, etat: "absent", detail: "aucun compte à suivre" };
  const lus = d.suivis.filter((s) => s.pret && s.actif);
  if (lus.length === 0) return { ...base, etat: "absent", detail: "aucun compte relié" };
  const parJour = Math.max(...lus.map((s) => s.passagesParJour));
  const programmees = lus.filter((s) => s.reponsesProgrammees > 0).length;
  const manquent = d.suivis.length - lus.length;
  const morceaux = [
    parJour > 1 ? `relevés ${parJour} fois par jour` : "relevés chaque jour",
    programmees ? `réponses programmées sur ${programmees} compte${programmees > 1 ? "s" : ""}` : "réponses validées par l'équipe",
    ...(manquent ? [`${manquent} compte${manquent > 1 ? "s" : ""} pas lu${manquent > 1 ? "s" : ""}`] : []),
  ];
  return { ...base, etat: manquent ? "partiel" : "actif", detail: morceaux.join(" · ") };
}

function ficheGoogle(d: DonneesResume): PointResume | null {
  if (!d.fichesGoogle || d.fichesGoogle.length === 0) return null;
  const base = { cle: "fiche_google" as const, titre: "Fiche Google", onglet: "marque" as const };
  const reliees = d.fichesGoogle.filter((f) => f.reliee);
  if (reliees.length === 0) return { ...base, etat: "absent", detail: "pas reliée", onglet: "canaux" };
  const lues = reliees.filter((f) => f.luLe);
  if (lues.length === 0) return { ...base, etat: "partiel", detail: "pas encore lue" };
  const revue = lues.map((f) => f.revueLe).filter((x): x is string => Boolean(x)).sort().at(-1);
  const aValider = d.fichesGoogle.reduce((n, f) => n + f.aValider, 0);
  return {
    ...base,
    etat: aValider ? "partiel" : "actif",
    detail: [revue ? `revue le ${d.date(revue)}` : "pas encore revue", "chaque mois", ...(aValider ? [`${aValider} à valider`] : [])].join(" · "),
  };
}

function referencement(d: DonneesResume): PointResume | null {
  if (!d.plan) return null;
  const base = { cle: "referencement" as const, titre: "Référencement", onglet: "marque" as const };
  const r = d.plan.plan?.referencement;
  if (!r || (!r.motsCles.trim() && !r.zones.trim() && !r.attentes.trim())) return { ...base, etat: "absent", detail: "pas encore rempli" };
  if (!r.motsCles.trim()) return { ...base, etat: "partiel", detail: "mots-clés à remplir" };
  // Des objectifs écrits ne sont pas un travail : vert seulement quand le site est repris tous les 15 jours ET connecté (section 82).
  const t = d.travailSite;
  if (!t?.actif) return { ...base, etat: "partiel", detail: `${r.zones.trim() ? "objectifs renseignés" : "zone à remplir"} · ${t ? "travail sur le site à allumer" : "pas de site relié"}` };
  const recent = t.revueLe !== null && d.maintenant.getTime() - Date.parse(t.revueLe) < 23 * JOUR;
  return {
    ...base,
    etat: recent && t.relie && !t.aValider && !t.aFaire ? "actif" : "partiel",
    detail: [
      t.revueLe ? `site revu le ${d.date(t.revueLe)}` : "première revue du site à venir",
      ...(t.relie ? [] : [`${t.chez} à connecter`]),
      ...(t.aValider ? [`${t.aValider} à valider`] : []),
      ...(t.aFaire ? [`${t.aFaire} à faire à la main`] : []),
      ...(!t.aValider && !t.aFaire && t.relie ? [t.seul ? "améliorations automatiques" : "améliorations validées par l'équipe"] : []),
    ].join(" · "),
  };
}

function blog(d: DonneesResume): PointResume | null {
  if (!d.plan) return null;
  const base = { cle: "blog" as const, titre: "Blog", onglet: "marque" as const };
  const b = d.plan.plan?.blog;
  if (!b) return { ...base, etat: "absent", detail: d.plan.sites ? "pas de plan d'articles" : "pas de site relié" };
  const rythme = FREQUENCES.find((f) => f.cle === b.frequence)?.libelle.toLowerCase() ?? "";
  if (d.plan.sites === 0) return { ...base, etat: "partiel", detail: `${rythme} · pas de site relié` };
  if (!d.plan.articlesPossibles) return { ...base, etat: "partiel", detail: `${rythme} · en brouillon · site à connecter` };
  const p = d.plan.prochainArticle;
  const suite = p && `${p.etat === "programme" ? "article programmé le" : p.etat === "en_preparation" ? "article à relire pour le" : "prochain à écrire pour le"} ${d.date(p.date)}`;
  return { ...base, etat: "actif", detail: [rythme, ...(suite ? [suite] : [])].join(" · ") };
}

function resultats(d: DonneesResume): PointResume | null {
  if (!d.resultats) return null;
  const base = { cle: "resultats" as const, titre: "Résultats", onglet: "statistiques" as const };
  if (!d.resultats.suivis) return { ...base, etat: "absent", detail: "pas suivis post par post" };
  if (!d.resultats.dernierBilan) return { ...base, etat: "partiel", detail: "suivis post par post · pas encore de bilan" };
  return { ...base, etat: "actif", detail: `suivis post par post · bilan du ${d.date(d.resultats.dernierBilan)}` };
}

function tendances(d: DonneesResume): PointResume | null {
  if (!d.tendances) return null;
  const base = { cle: "tendances" as const, titre: "Tendances", onglet: "tendances" as const };
  if (d.tendances.videos === 0) return { ...base, etat: "absent", detail: "aucune vidéo trouvée" };
  return { ...base, etat: "actif", detail: `${d.tendances.videos} vidéo${d.tendances.videos > 1 ? "s" : ""}${d.tendances.derniere ? ` · dernière le ${d.date(d.tendances.derniere)}` : ""}` };
}

function ficheMarque(d: DonneesResume): PointResume | null {
  if (!d.ficheMarque) return null;
  const base = { cle: "fiche_marque" as const, titre: "Fiche de marque", onglet: "marque" as const };
  if (!d.ficheMarque.existe) return { ...base, etat: "absent", detail: "pas encore écrite" };
  return d.ficheMarque.relue ? { ...base, etat: "actif", detail: "relue par l'équipe" } : { ...base, etat: "partiel", detail: "à relire" };
}

/** La phrase : seulement ce qui tourne vraiment, dans l'ordre du travail. */
function phraseDe(points: PointResume[], d: DonneesResume): string {
  const actif = (cle: PointResume["cle"]) => points.find((p) => p.cle === cle && p.etat !== "absent");
  const morceaux: string[] = [];
  const pub = actif("publications");
  if (pub && d.agent) morceaux.push(d.agent.autonome?.actif && !d.agent.autonome.arret ? "propose et publie tout seul" : "propose des publications que l'équipe valide");
  if (actif("avis")) morceaux.push("relève les avis et commentaires");
  if (actif("fiche_google")) morceaux.push("revoit la fiche Google chaque mois");
  if (d.travailSite?.actif && d.travailSite.revueLe) morceaux.push("améliore le référencement du site tous les 15 jours");
  const b = d.plan?.plan?.blog;
  if (actif("blog") && b) morceaux.push(`prépare ${FREQUENCES.find((f) => f.cle === b.frequence)?.libelle.toLowerCase() ?? "des articles"} pour le blog`);
  if (actif("resultats")) morceaux.push("analyse les résultats");
  if (actif("tendances")) morceaux.push("cherche les tendances");
  if (morceaux.length === 0) return "Rien ne tourne encore pour ce client.";
  const liste = morceaux.length === 1 ? morceaux[0] : `${morceaux.slice(0, -1).join(", ")} et ${morceaux.at(-1)}`;
  return `${pub ? "L'agent" : "Le Planner"} ${liste}.`;
}

export function resumeClient(d: DonneesResume): Resume {
  const points = [publications(d), avis(d), ficheGoogle(d), referencement(d), blog(d), resultats(d), tendances(d), ficheMarque(d)].filter(
    (p): p is PointResume => p !== null,
  );
  return { phrase: phraseDe(points, d), points };
}
