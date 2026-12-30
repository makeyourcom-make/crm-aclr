/**
 * « À valider » (contrat, section 84) : ce que les agents ont préparé et qui
 * attend une personne, client par client. Lu pour l'accueil de l'équipe.
 *
 * Côté serveur uniquement. Seuls les clients visibles par l'acteur sont lus.
 */
import { resteATraiter, type ActiviteVue } from "@planner/lib/activites/regles";
import { reponsesProposees } from "@planner/lib/activites/reponses-avis";
import { cleAgent } from "@planner/lib/agent";
import { estPerimee, SchemaAgent } from "@planner/lib/agent/regles";
import { utcVersLocal } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { cleProfil } from "@planner/lib/fiches-google/profil";
import { sansPerimees, SchemaEtatFiche } from "@planner/lib/fiches-google/profil-regles";
import { pluriel } from "@planner/lib/format";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import { exigerMembreEquipe } from "@planner/lib/pilotage/acces";
import { lienClient, lienPublication, lienPublications } from "@planner/lib/pilotage/liens";
import type { MarqueLigne } from "@planner/lib/pilotage/types";
import { cleReferencement } from "@planner/lib/referencement";
import { SchemaEtatReferencement } from "@planner/lib/referencement/regles";

export type GenreAValider = "site" | "fiche" | "agent" | "article" | "avis";

export interface PuceAValider {
  genre: GenreAValider;
  texte: string;
  nombre: number;
  href: string;
}

export interface ClientAValider {
  marque: MarqueLigne;
  total: number;
  puces: PuceAValider[];
}

export interface AValider {
  /** Clients avec quelque chose à valider, les plus chargés d'abord. */
  clients: ClientAValider[];
  /** Avis Google sans réponse, à part : beaucoup sont anciens et noieraient le reste. */
  avis: { marque: MarqueLigne; nombre: number; href: string }[];
}

type Lecteur<T> = { safeParse(v: unknown): { success: true; data: T } | { success: false } };

function lire<T>(schema: Lecteur<T>, valeur: string | undefined): T | null {
  if (!valeur) return null;
  try {
    const lu = schema.safeParse(JSON.parse(valeur));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

export async function chargerAValider(acteur: Acteur, maintenant: Date = new Date()): Promise<AValider> {
  exigerMembreEquipe(acteur);
  const marques = await prisma.marque.findMany({
    where: { AND: [whereMarques(acteur, maintenant), { archive: false }] },
    orderBy: { nom: "asc" },
    select: { id: true, nom: true, couleur: true, logoUrl: true, fuseau: true, canaux: { where: { actif: true, reseau: { in: ["SITE_WEB", "GBP"] } }, select: { id: true, reseau: true } } },
  });
  const canaux = marques.flatMap((m) => m.canaux);
  const cles = [...marques.map((m) => cleAgent(m.id)), ...canaux.map((c) => (c.reseau === "GBP" ? cleProfil(c.id) : cleReferencement(c.id)))];
  const [reglages, avis, articles] = await Promise.all([
    prisma.reglage.findMany({ where: { cle: { in: cles } }, select: { cle: true, valeur: true } }),
    prisma.activite.findMany({
      where: { type: "COMMENTAIRE", classeeLe: null, reponduLe: null, canalId: { in: canaux.filter((c) => c.reseau === "GBP").map((c) => c.id) } },
      select: { id: true, canalId: true, type: true, classeeLe: true, suiviLe: true, reponduLe: true, aimeLe: true, reponse: true, incident: true },
    }),
    prisma.publication.findMany({
      where: { marqueId: { in: marques.map((m) => m.id) }, statut: "BROUILLON", cibles: { some: { statut: { not: "ANNULE" }, canal: { reseau: "SITE_WEB" } } } },
      select: { id: true, marqueId: true },
    }),
  ]);
  const proposees = await reponsesProposees(avis.filter((a) => !a.reponse).map((a) => a.id));
  const valeurs = new Map(reglages.map((r) => [r.cle, r.valeur]));

  const sansReponse: AValider["avis"] = [];
  const clients = marques.map(({ canaux: siens, fuseau, ...marque }): ClientAValider => {
    const puces: PuceAValider[] = [];
    const ajouter = (genre: GenreAValider, nombre: number, texte: string, href: string) => {
      if (nombre > 0) puces.push({ genre, nombre, texte, href });
    };
    const fiche = lienClient(marque.id);

    const site = siens.filter((c) => c.reseau === "SITE_WEB").flatMap((c) => lire(SchemaEtatReferencement, valeurs.get(cleReferencement(c.id)))?.modifs ?? []);
    const lienSite = `${fiche}?onglet=marque#referencement-mensuel`;
    // Un geste « à la main » ne se valide pas : il se fait.
    const main = site.filter((m) => m.changement.type === "a_la_main");
    const siteAValider = site.filter((m) => m.statut === "a_valider" && !main.includes(m)).length;
    ajouter("site", siteAValider, `${pluriel(siteAValider, "amélioration")} du site`, lienSite);
    const siteAFaire = site.filter((m) => m.statut === "validee" && !main.includes(m)).length;
    ajouter("site", siteAFaire, `${pluriel(siteAFaire, "amélioration validée", "améliorations validées")}, pas encore en ligne`, lienSite);
    const parUnePersonne = main.filter((m) => m.statut === "a_valider" || m.statut === "validee").length;
    ajouter("site", parUnePersonne, `${pluriel(parUnePersonne, "point")} du site à faire par une personne`, lienSite);

    const google = siens.filter((c) => c.reseau === "GBP").flatMap((c) => sansPerimees(lire(SchemaEtatFiche, valeurs.get(cleProfil(c.id)))?.modifs ?? [], maintenant));
    const lienFiche = `${fiche}?onglet=marque#fiche-google`;
    const ficheAValider = google.filter((m) => m.statut === "a_valider").length;
    ajouter("fiche", ficheAValider, `${pluriel(ficheAValider, "modification")} de la fiche Google`, lienFiche);
    const ficheAFaire = google.filter((m) => m.statut === "validee" && m.changement.type === "a_la_main").length;
    ajouter("fiche", ficheAFaire, `${pluriel(ficheAFaire, "modification")} à faire à la main sur la fiche Google`, lienFiche);

    const agent = lire(SchemaAgent, valeurs.get(cleAgent(marque.id)));
    const local = utcVersLocal(maintenant, fuseau);
    // « Publier tout seul » : seules les propositions que l'agent a laissées à l'équipe attendent quelqu'un.
    const propositions = (agent?.propositions ?? []).filter((p) => p.statut === "a_decider" && !estPerimee(p, local) && (!agent?.autonome?.actif || p.seul !== null)).length;
    ajouter("agent", propositions, `${pluriel(propositions, "proposition")} de l'agent`, `${fiche}?onglet=propositions`);

    const reponses = avis.filter((a) => siens.some((c) => c.id === a.canalId) && proposees.has(a.id)).length;
    ajouter("avis", reponses, `${pluriel(reponses, "réponse")} à un avis Google`, `${fiche}?onglet=engagement`);

    // Une réponse déjà validée part au prochain passage : elle n'attend plus personne, sauf si l'envoi a échoué.
    const nombre = avis.filter((a) => siens.some((c) => c.id === a.canalId) && resteATraiter(a as unknown as ActiviteVue) && (!a.reponse || a.incident)).length;
    if (nombre > 0) sansReponse.push({ marque, nombre, href: `${fiche}?onglet=engagement` });

    const brouillons = articles.filter((a) => a.marqueId === marque.id);
    ajouter(
      "article",
      brouillons.length,
      `${pluriel(brouillons.length, "article")} à relire`,
      brouillons.length === 1 ? lienPublication(brouillons[0].id) : lienPublications({ etats: ["brouillon"], marqueId: marque.id, reseau: "SITE_WEB" }),
    );
    return { marque, puces, total: puces.reduce((n, p) => n + p.nombre, 0) };
  });
  return {
    clients: clients.filter((l) => l.total > 0).sort((a, b) => b.total - a.total),
    avis: sansReponse.sort((a, b) => b.nombre - a.nombre),
  };
}
