/**
 * Clients (marques), canaux et liens de validation sans compte.
 *
 * Toutes les fonctions prennent un `Acteur`, vérifient qu'il fait partie de
 * l'équipe et qu'il a accès au client (`exigerAccesMarque(…, "ecriture")`),
 * valident la saisie avec zod, écrivent un `Evenement` sur le client et une
 * ligne du journal d'activité, et renvoient des vues (jamais une ligne Prisma).
 *
 * Erreurs : `ErreurMetier` (message français affichable tel quel) ou
 * `ErreurAcces`. Un contact client ou un lien de partage est toujours refusé.
 *
 *   listerClients(acteur)                          cartes de /clients
 *   ficheClient(acteur, id)                        fiche /clients/[id]
 *   definirConfigure(acteur, id, oui)              repère « Tout est configuré » (administrateur)
 *   creerMarque / modifierMarque / archiverMarque / desarchiverMarque / supprimerMarque
 *   ajouterCanal / modifierCanal / definirCanalActif / marquerCanalReconnecte / supprimerCanal
 *   creerLienPartage / listerLiensPartage / revoquerLienPartage
 */
import { Prisma, type Canal, type LienPartage, type Marque } from "@myc/planner-prisma";
import type { z } from "zod";

import { audit } from "@planner/lib/audit";
import { etatBlog, regleDeRelais } from "@planner/lib/blog/reglages";
import { etatWordpress } from "@planner/lib/wordpress/connexion";
import { cleAgencePrete, etatNetlify } from "@planner/lib/netlify/connexion";
import { hebergementReel } from "@planner/lib/wordpress/regles";
import { chiffrer, dechiffrer, genererJeton, hacherJeton } from "@planner/lib/chiffrement";
import { urlApplication } from "@planner/lib/config";
import { couleurSure } from "@planner/lib/couleurs";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { comptesRelies } from "@planner/lib/google-ads/connexion";
import { pluriel } from "@planner/lib/format";
import { cleAgent } from "@planner/lib/agent";
import { cleTendances } from "@planner/lib/tendances";
import { prefixeFait } from "@planner/lib/fait";
import { cleFicheMarque } from "@planner/lib/fiche-marque";
import { cleHebergement, hebergementsDesSites } from "@planner/lib/hebergement";
import type { Hebergement } from "@planner/lib/hebergement/regles";
import { clePlanSite } from "@planner/lib/plan-site";
import { cleInspiration } from "@planner/lib/inspiration";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import {
  couleurParDefaut,
  etatLienPartage,
  normaliserRecherche,
  slugLibre,
} from "@planner/lib/marques/regles";
import {
  GROUPE_MAX,
  reglerCanal,
  SchemaCreationCanal,
  SchemaCreationLien,
  SchemaCreationMarque,
  SchemaModificationCanal,
  SchemaModificationMarque,
  type SaisieCreationCanal,
  type SaisieCreationLien,
  type SaisieCreationMarque,
  type SaisieModificationCanal,
  type SaisieModificationMarque,
} from "@planner/lib/marques/schemas";
import { bilanSynchro } from "@planner/lib/marques/synchro";
import type { CanalFiche, ClientCarte, FicheClient, LienPartageVue, SiteFiche } from "@planner/lib/marques/vues";
import {
  estAdmin,
  estEquipe,
  exigerAccesMarque,
  whereMarques,
  wherePublications,
  type Acteur,
  type ActeurUtilisateur,
} from "@planner/lib/permissions";
import { listerMarques, marqueParId } from "@planner/lib/publications/requetes";
import { messageDeValidation } from "@planner/lib/publications/schemas";
import type { MarqueVue } from "@planner/lib/publications/vues";
import { chargerBingFiches, type ResumeBingFiche } from "@planner/lib/bing/lecture";
import { lirePlusieursBing } from "@planner/lib/bing/stockage";
import { chargerFichesBingCanaux, type ResumeFicheBingCanaux } from "@planner/lib/bing-places/lecture";
import { etatRecherche } from "@planner/lib/recherche/connexion";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { slugifier } from "@planner/lib/texte";

export type { CanalFiche, ClientCarte, FicheClient, LienPartageVue } from "@planner/lib/marques/vues";
export type {
  SaisieCreationCanal,
  SaisieCreationLien,
  SaisieCreationMarque,
  SaisieModificationCanal,
  SaisieModificationMarque,
} from "@planner/lib/marques/schemas";

type Tx = Prisma.TransactionClient;

const JOUR = 24 * 60 * 60 * 1000;

// ───────────────────────── Outils internes ─────────────────────────

const INTERDIT = "Cet accès ne permet pas de faire cette modification.";
const CANAL_INTROUVABLE = "Ce canal est introuvable ou n'est pas accessible avec ce compte.";
const LIEN_INTROUVABLE = "Ce lien est introuvable ou n'est pas accessible avec ce compte.";

/** Seule l'équipe gère les clients : un contact client ou un lien est refusé d'emblée. */
function exigerMembreEquipe(acteur: Acteur): ActeurUtilisateur {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", INTERDIT);
  return acteur;
}

/** Valide une saisie ; lève `ErreurMetier` avec le premier message français. */
function lire<S extends z.ZodType>(schema: S, saisie: unknown): z.output<S> {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(messageDeValidation(lu.error));
  return lu.data;
}

function estConflitUnique(erreur: unknown): boolean {
  return erreur instanceof Prisma.PrismaClientKnownRequestError && erreur.code === "P2002";
}

async function journal(
  tx: Tx,
  acteur: ActeurUtilisateur,
  marqueId: string,
  action: string,
  detail?: Record<string, unknown>,
): Promise<void> {
  await tx.evenement.create({
    data: {
      marqueId,
      auteurId: acteur.id,
      auteurNom: acteur.nom,
      action,
      detail: detail ? (detail as Prisma.InputJsonObject) : undefined,
    },
  });
}

async function vueMarque(acteur: Acteur, id: string): Promise<MarqueVue> {
  const vue = await marqueParId(acteur, id);
  if (!vue) {
    throw new ErreurAcces("introuvable", "Ce client est introuvable ou n'est pas accessible avec ce compte.");
  }
  return vue;
}

/** La ligne existe : un administrateur a coché « Tout est configuré » pour ce client. */
const cleConfigure = (marqueId: string) => `configure:${marqueId}`;

/** Statuts de publication « pas encore partie, mais prévue ». */
const STATUTS_PREVUS = ["PROGRAMME", "EN_COURS"] as const;

// ───────────────────────── Lectures ─────────────────────────

/**
 * Clients accessibles à l'acteur, archives comprises, par ordre alphabétique,
 * avec ce qu'il faut pour une carte : réseaux, publications programmées, en
 * attente du client, canaux à reconnecter.
 */
export async function listerClients(acteur: Acteur): Promise<ClientCarte[]> {
  exigerMembreEquipe(acteur);
  const [marques, programmees, enAttente] = await Promise.all([
    listerMarques(acteur, { avecArchives: true }),
    prisma.publication.groupBy({
      by: ["marqueId"],
      where: { AND: [wherePublications(acteur), { statut: "PROGRAMME" }] },
      _count: { _all: true },
    }),
    prisma.publication.groupBy({
      by: ["marqueId"],
      where: { AND: [wherePublications(acteur), { statut: "PROGRAMME", validation: "EN_ATTENTE" }] },
      _count: { _all: true },
    }),
  ]);
  const nbProgrammees = new Map(programmees.map((l) => [l.marqueId, l._count._all]));
  const nbEnAttente = new Map(enAttente.map((l) => [l.marqueId, l._count._all]));
  const [ads, configures] = await Promise.all([
    comptesRelies(marques.map((m) => m.id)),
    estAdmin(acteur)
      ? prisma.reglage
          .findMany({ where: { cle: { in: marques.map((m) => cleConfigure(m.id)) } }, select: { cle: true } })
          .then((lignes) => new Set(lignes.map((l) => l.cle)))
      : null,
  ]);

  // Un site relié à Search Console compte comme synchronisé (contrat section 27). Les vues
  // de la carte ne portent pas la config chiffrée : on lit l'état des sites actifs à part.
  const sitesActifs = marques.flatMap((m) => m.canaux.filter((c) => c.actif && c.reseau === "SITE_WEB").map((c) => c.id));
  const sitesRelies = new Set<string>();
  const sitesBing = new Set<string>();
  if (sitesActifs.length > 0) {
    const [lignes, bing] = await Promise.all([
      prisma.canal.findMany({ where: { id: { in: sitesActifs } }, select: { id: true, configChiffree: true } }),
      lirePlusieursBing(sitesActifs),
    ]);
    for (const ligne of lignes) {
      if (etatRecherche(ligne.configChiffree).etat === "RELIE") sitesRelies.add(ligne.id);
    }
    for (const id of bing.keys()) sitesBing.add(id);
  }

  return marques.map((marque) => {
    const actifs = marque.canaux
      .filter((c) => c.actif)
      .map((c) => ({ ...c, rechercheReliee: sitesRelies.has(c.id), bingPresent: sitesBing.has(c.id) }));
    const synchro = bilanSynchro(actifs);
    return {
      id: marque.id,
      nom: marque.nom,
      couleur: marque.couleur,
      logoUrl: marque.logoUrl,
      groupe: marque.groupe,
      archive: marque.archive,
      validationRequise: marque.validationRequise,
      reseaux: LISTE_RESEAUX.filter((r) => actifs.some((c) => c.reseau === r)),
      nbCanaux: actifs.length,
      googleAds: ads.has(marque.id),
      nbProgrammees: nbProgrammees.get(marque.id) ?? 0,
      nbEnAttente: nbEnAttente.get(marque.id) ?? 0,
      nbCanauxAReconnecter: actifs.filter((c) => c.statutConnexion === "A_RECONNECTER").length,
      nbCanauxSynchronises: synchro.synchronises,
      nbCanauxASynchroniser: synchro.aFaire,
      configure: configures?.has(cleConfigure(marque.id)) ?? null,
    };
  });
}

/** Coche ou décoche « Tout est configuré » : un repère pour l'administrateur, sans effet sur les publications. */
export async function definirConfigure(acteur: Acteur, id: string, configure: boolean): Promise<void> {
  const membre = exigerMembreEquipe(acteur);
  if (!estAdmin(membre)) throw new ErreurAcces("interdit", INTERDIT);
  const marque = await exigerAccesMarque(membre, id, "ecriture");
  const cle = cleConfigure(marque.id);
  if (configure) {
    const donnees = { valeur: new Date().toISOString(), majParId: membre.id };
    await prisma.reglage.upsert({ where: { cle }, create: { cle, ...donnees }, update: donnees });
  } else {
    await prisma.reglage.deleteMany({ where: { cle } });
  }
  await audit(configure ? "marque.configuree" : "marque.a_configurer", { userId: membre.id, entite: "Marque", entiteId: marque.id });
}

const SELECTION_CANAL_FICHE = {
  id: true,
  marqueId: true,
  reseau: true,
  sousType: true,
  libelle: true,
  urlPublique: true,
  actif: true,
  ordre: true,
  fournisseur: true,
  statutConnexion: true,
  erreurConnexion: true,
  metricoolBlogId: true,
  aBlanc: true,
  // Lu seulement pour un canal « site web » (Search Console, blog) : rien de secret n'en sort.
  configChiffree: true,
  _count: { select: { cibles: true } },
} satisfies Prisma.CanalSelect;

type CanalLu = Prisma.CanalGetPayload<{ select: typeof SELECTION_CANAL_FICHE }>;

function canalVersFiche(
  canal: CanalLu,
  bingParSite?: Map<string, ResumeBingFiche>,
  fichesBing?: Map<string, ResumeFicheBingCanaux>,
  hebergements?: Map<string, Hebergement>,
  clePrete = false,
): CanalFiche {
  return {
    id: canal.id,
    marqueId: canal.marqueId,
    reseau: canal.reseau,
    sousType: canal.sousType,
    libelle: canal.libelle,
    urlPublique: canal.urlPublique,
    actif: canal.actif,
    ordre: canal.ordre,
    fournisseur: canal.fournisseur,
    aBlanc: canal.aBlanc,
    statutConnexion: canal.statutConnexion,
    erreurConnexion: canal.erreurConnexion,
    metricoolBlogId: canal.metricoolBlogId,
    nbPublications: canal._count.cibles,
    site: canal.reseau === "SITE_WEB" ? siteVersFiche(canal.id, canal.configChiffree, bingParSite?.get(canal.id) ?? null, hebergements?.get(canal.id) ?? null, clePrete) : null,
    ficheBing: canal.reseau === "GBP" ? (fichesBing?.get(canal.id) ?? null) : null,
  };
}

/** Search Console, Bing et blog d'un canal « site web », sans aucun secret (contrat, sections 23, 24 et 31). */
function siteVersFiche(canalId: string, configChiffree: string | null, bing: ResumeBingFiche | null, hebergement: Hebergement | null, clePrete: boolean): SiteFiche {
  const recherche = etatRecherche(configChiffree);
  const blog = etatBlog(configChiffree);
  const wordpress = etatWordpress(configChiffree);
  const netlify = etatNetlify(configChiffree, clePrete);
  return {
    recherche: recherche.etat,
    propriete: recherche.propriete,
    bing: bing ? { siteUrl: bing.siteUrl, clics: bing.clics, impressions: bing.impressions, majLe: bing.majLe } : null,
    blog: blog ? { ...blog, relais: regleDeRelais(canalId, blog.adresse) } : null,
    wordpress,
    netlify,
    hebergement: hebergementReel(hebergement, wordpress.etat === "RELIE" || netlify.etat === "RELIE"),
  };
}

async function canalFiche(canalId: string): Promise<CanalFiche> {
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: SELECTION_CANAL_FICHE });
  if (!canal) throw new ErreurAcces("introuvable", CANAL_INTROUVABLE);
  const aujourdhui = cleDuJour(new Date());
  const bingParSite = canal.reseau === "SITE_WEB" ? await chargerBingFiches([canal.id], aujourdhui) : undefined;
  const fichesBing = canal.reseau === "GBP" ? await chargerFichesBingCanaux([canal.id], aujourdhui) : undefined;
  const hebergements = canal.reseau === "SITE_WEB" ? await hebergementsDesSites([canal.id]) : undefined;
  return canalVersFiche(canal, bingParSite, fichesBing, hebergements, canal.reseau === "SITE_WEB" && (await cleAgencePrete()));
}

/** Fiche d'un client pour l'équipe, ou null s'il n'existe pas ou n'est pas accessible. */
export async function ficheClient(acteur: Acteur, id: string): Promise<FicheClient | null> {
  exigerMembreEquipe(acteur);
  const marque = await marqueParId(acteur, id);
  if (!marque) return null;

  const [canaux, nbPublications, nbProgrammees, nbMedias] = await Promise.all([
    prisma.canal.findMany({
      where: { marqueId: marque.id },
      orderBy: [{ ordre: "asc" }, { createdAt: "asc" }],
      select: SELECTION_CANAL_FICHE,
    }),
    prisma.publication.count({ where: { marqueId: marque.id } }),
    prisma.publication.count({ where: { marqueId: marque.id, statut: "PROGRAMME" } }),
    prisma.media.count({ where: { marqueId: marque.id } }),
  ]);

  // Chiffres Bing des sites web (Webmaster) et des fiches Google (Bing Places) du client (contrat section 31).
  const aujourdhui = cleDuJour(new Date());
  const sitesWeb = canaux.filter((c) => c.reseau === "SITE_WEB").map((c) => c.id);
  const fichesGoogle = canaux.filter((c) => c.reseau === "GBP").map((c) => c.id);
  const [bingParSite, fichesBing, hebergements, clePrete] = await Promise.all([
    chargerBingFiches(sitesWeb, aujourdhui),
    chargerFichesBingCanaux(fichesGoogle, aujourdhui),
    hebergementsDesSites(sitesWeb),
    cleAgencePrete(),
  ]);

  return {
    marque,
    canaux: canaux.map((c) => canalVersFiche(c, bingParSite, fichesBing, hebergements, clePrete)),
    nbProgrammees,
    nbMedias,
    supprimable: nbPublications === 0 && nbMedias === 0,
  };
}

// ───────────────────────── Clients ─────────────────────────

/** Refuse un nom déjà porté par un autre client (casse et accents ignorés). */
async function exigerNomLibre(nom: string, saufId?: string): Promise<void> {
  const cle = normaliserRecherche(nom);
  const autres = await prisma.marque.findMany({
    where: saufId ? { id: { not: saufId } } : {},
    select: { nom: true, archive: true },
  });
  const homonyme = autres.find((m) => normaliserRecherche(m.nom) === cle);
  if (!homonyme) return;
  throw new ErreurMetier(
    homonyme.archive
      ? `Un client archivé s'appelle déjà « ${homonyme.nom} ». Restaure-le depuis la liste des clients archivés, ou choisis un autre nom.`
      : `Un client s'appelle déjà « ${homonyme.nom} ». Choisis un nom qui les distingue, par exemple en ajoutant la ville.`,
  );
}

/**
 * Crée un client. Tout membre de l'équipe le peut ; un collaborateur limité à
 * certains clients est rattaché d'office à celui qu'il crée. L'identifiant
 * d'adresse est tiré du nom (avec un suffixe s'il est pris) ; sans couleur
 * choisie, la moins utilisée de la palette est prise.
 */
export async function creerMarque(acteur: Acteur, saisie: SaisieCreationMarque): Promise<MarqueVue> {
  const membre = exigerMembreEquipe(acteur);
  const donnees = lire(SchemaCreationMarque, saisie);
  await exigerNomLibre(donnees.nom);

  const base = slugifier(donnees.nom);
  let couleur = donnees.couleur ? couleurSure(donnees.couleur) : null;
  if (!couleur) {
    const existantes = await prisma.marque.findMany({ select: { couleur: true } });
    couleur = couleurParDefaut(existantes.map((m) => m.couleur));
  }

  let marque: Marque | null = null;
  // Deux créations simultanées du même nom : l'unicité de l'identifiant
  // d'adresse tranche, on réessaie avec le suffixe suivant.
  for (let essai = 0; essai < 4 && !marque; essai += 1) {
    const pris = await prisma.marque.findMany({
      where: { slug: { startsWith: base } },
      select: { slug: true },
    });
    const slug = slugLibre(base, new Set(pris.map((m) => m.slug)));
    try {
      marque = await prisma.$transaction(async (tx) => {
        const creee = await tx.marque.create({
          data: {
            nom: donnees.nom,
            slug,
            groupe: donnees.groupe,
            fuseau: donnees.fuseau,
            couleur: couleur ?? undefined,
            siteWeb: donnees.siteWeb,
            validationRequise: donnees.validationRequise,
            notes: donnees.notes,
          },
        });
        if (membre.role === "COLLABORATEUR" && !membre.toutesLesMarques) {
          await tx.appartenance.create({ data: { userId: membre.id, marqueId: creee.id } });
        }
        await journal(tx, membre, creee.id, "marque.creee", { nom: creee.nom });
        return creee;
      });
    } catch (erreur) {
      if (!estConflitUnique(erreur)) throw erreur;
    }
  }
  if (!marque) {
    throw new ErreurMetier("Le client n'a pas pu être créé. Réessaie dans un instant.");
  }

  await audit("marque.creee", {
    userId: membre.id,
    entite: "Marque",
    entiteId: marque.id,
    metadata: { nom: marque.nom, slug: marque.slug },
  });
  return vueMarque(membre, marque.id);
}

/**
 * Modifie la fiche d'un client. Un champ absent n'est pas touché ; sans
 * changement réel, rien n'est écrit. L'identifiant d'adresse ne change pas
 * quand le nom change. Le fuseau et la règle de validation ne s'appliquent
 * qu'aux publications créées ensuite.
 */
export async function modifierMarque(
  acteur: Acteur,
  id: string,
  saisie: SaisieModificationMarque,
): Promise<MarqueVue> {
  const membre = exigerMembreEquipe(acteur);
  const marque = await exigerAccesMarque(membre, id, "ecriture");
  const donnees = lire(SchemaModificationMarque, saisie);

  const changements: Prisma.MarqueUpdateInput = {};
  const champs: string[] = [];
  if (donnees.nom !== undefined && donnees.nom !== marque.nom) {
    await exigerNomLibre(donnees.nom, marque.id);
    changements.nom = donnees.nom;
    champs.push("nom");
  }
  if (donnees.groupe !== undefined && donnees.groupe !== marque.groupe) {
    changements.groupe = donnees.groupe;
    champs.push("groupe");
  }
  if (donnees.fuseau !== undefined && donnees.fuseau !== marque.fuseau) {
    changements.fuseau = donnees.fuseau;
    champs.push("fuseau");
  }
  if (donnees.couleur !== undefined && couleurSure(donnees.couleur) !== couleurSure(marque.couleur, "")) {
    changements.couleur = couleurSure(donnees.couleur);
    champs.push("couleur");
  }
  if (donnees.siteWeb !== undefined && donnees.siteWeb !== marque.siteWeb) {
    changements.siteWeb = donnees.siteWeb;
    champs.push("siteWeb");
  }
  if (
    donnees.validationRequise !== undefined &&
    donnees.validationRequise !== marque.validationRequise
  ) {
    changements.validationRequise = donnees.validationRequise;
    champs.push("validationRequise");
  }
  if (
    donnees.validationTaciteHeures !== undefined &&
    donnees.validationTaciteHeures !== marque.validationTaciteHeures
  ) {
    changements.validationTaciteHeures = donnees.validationTaciteHeures;
    champs.push("validationTaciteHeures");
  }
  if (donnees.notes !== undefined && donnees.notes !== marque.notes) {
    changements.notes = donnees.notes;
    champs.push("notes");
  }
  if (champs.length === 0) return vueMarque(membre, marque.id);

  await prisma.$transaction(async (tx) => {
    await tx.marque.update({ where: { id: marque.id }, data: changements });
    await journal(tx, membre, marque.id, "marque.modifiee", { champs });
  });
  await audit("marque.modifiee", {
    userId: membre.id,
    entite: "Marque",
    entiteId: marque.id,
    metadata: { champs },
  });
  return vueMarque(membre, marque.id);
}

/**
 * Renomme une rubrique d'un coup : tous les clients rangés sous `ancien` (à la
 * casse et aux accents près, comme la liste les regroupe) passent sous
 * `nouveau`. Ne touche que les clients visibles par l'équipe. Renvoie le nom
 * retenu et le nombre de clients déplacés.
 */
export async function renommerGroupe(
  acteur: Acteur,
  ancien: string,
  nouveau: string,
): Promise<{ nom: string; nbClients: number }> {
  const membre = exigerMembreEquipe(acteur);
  const nom = nouveau.replace(/\s+/g, " ").trim();
  if (nom === "") throw new ErreurMetier("Donne un nom à la rubrique.");
  if (nom.length > GROUPE_MAX) throw new ErreurMetier(`Le nom du groupe dépasse ${GROUPE_MAX} caractères.`);
  const cleAncienne = normaliserRecherche(ancien);
  if (cleAncienne === "") throw new ErreurMetier("Indique la rubrique à renommer.");

  // On lit les clients de l'équipe qui portent un groupe, puis on garde ceux
  // dont le nom correspond en ignorant casse et accents (comme `grouperClients`).
  const candidats = await prisma.marque.findMany({
    where: { AND: [whereMarques(membre), { groupe: { not: null } }] },
    select: { id: true, groupe: true },
  });
  const cibles = candidats.filter((m) => normaliserRecherche(m.groupe ?? "") === cleAncienne);
  if (cibles.length === 0) throw new ErreurMetier("Cette rubrique n'existe plus. Recharge la page.");

  // Déjà sous ce nom exact (même casse, mêmes accents) : rien à faire.
  const aChanger = cibles.filter((m) => m.groupe !== nom);
  if (aChanger.length > 0) {
    await prisma.$transaction(async (tx) => {
      for (const cible of aChanger) {
        await tx.marque.update({ where: { id: cible.id }, data: { groupe: nom } });
        await journal(tx, membre, cible.id, "marque.modifiee", { champs: ["groupe"] });
      }
    });
    for (const cible of aChanger) {
      await audit("marque.modifiee", {
        userId: membre.id,
        entite: "Marque",
        entiteId: cible.id,
        metadata: { champs: ["groupe"] },
      });
    }
  }
  return { nom, nbClients: cibles.length };
}

/**
 * Archive un client : il disparaît des listes, de l'espace client et ses
 * liens de partage cessent de fonctionner. Refusé tant qu'il reste des
 * publications programmées ou en cours : rien n'est abandonné en silence.
 */
export async function archiverMarque(acteur: Acteur, id: string): Promise<MarqueVue> {
  const membre = exigerMembreEquipe(acteur);
  const marque = await exigerAccesMarque(membre, id, "ecriture");
  if (marque.archive) throw new ErreurMetier("Ce client est déjà archivé.");

  const prevues = await prisma.publication.count({
    where: { marqueId: marque.id, statut: { in: [...STATUTS_PREVUS] } },
  });
  if (prevues > 0) {
    throw new ErreurMetier(
      `${pluriel(prevues, "publication est encore programmée", "publications sont encore programmées")} pour ce client. Annule-les ou remets-les en brouillon depuis son calendrier, puis archive-le.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.marque.update({ where: { id: marque.id }, data: { archive: true } });
    await journal(tx, membre, marque.id, "marque.archivee");
  });
  await audit("marque.archivee", { userId: membre.id, entite: "Marque", entiteId: marque.id });
  return vueMarque(membre, marque.id);
}

/** Restaure un client archivé. */
export async function desarchiverMarque(acteur: Acteur, id: string): Promise<MarqueVue> {
  const membre = exigerMembreEquipe(acteur);
  const marque = await exigerAccesMarque(membre, id, "ecriture");
  if (!marque.archive) throw new ErreurMetier("Ce client n'est pas archivé.");

  await prisma.$transaction(async (tx) => {
    await tx.marque.update({ where: { id: marque.id }, data: { archive: false } });
    await journal(tx, membre, marque.id, "marque.restauree");
  });
  await audit("marque.restauree", { userId: membre.id, entite: "Marque", entiteId: marque.id });
  return vueMarque(membre, marque.id);
}

/**
 * Supprime définitivement un client qui n'a ni publication ni média : ses
 * canaux, ses liens de partage, les accès de ses contacts et son historique
 * partent avec lui. Dès qu'il a une publication, c'est l'archivage qui convient.
 */
export async function supprimerMarque(acteur: Acteur, id: string): Promise<{ id: string; nom: string }> {
  const membre = exigerMembreEquipe(acteur);
  const marque = await exigerAccesMarque(membre, id, "ecriture");

  const supprimee = await prisma.$transaction(async (tx) => {
    const [publications, medias] = await Promise.all([
      tx.publication.count({ where: { marqueId: marque.id } }),
      tx.media.count({ where: { marqueId: marque.id } }),
    ]);
    if (publications > 0) {
      throw new ErreurMetier(
        `Ce client a ${pluriel(publications, "publication")} : il ne peut pas être supprimé, pour garder leur historique. Archive-le plutôt : il disparaîtra des listes sans rien perdre.`,
      );
    }
    if (medias > 0) {
      throw new ErreurMetier(
        `Ce client a encore ${pluriel(medias, "média")} dans la médiathèque. Supprime-les d'abord, ou archive le client.`,
      );
    }
    try {
      await tx.marque.delete({ where: { id: marque.id } });
      await tx.reglage.deleteMany({ where: { cle: { in: [cleInspiration(marque.id), cleFicheMarque(marque.id), cleAgent(marque.id), cleTendances(marque.id), clePlanSite(marque.id), cleConfigure(marque.id)] } } });
      await tx.reglage.deleteMany({ where: { cle: { startsWith: prefixeFait(marque.id) } } });
    } catch (erreur) {
      // Une publication créée au même instant retient un canal : on explique.
      if (erreur instanceof Prisma.PrismaClientKnownRequestError && erreur.code === "P2003") {
        throw new ErreurMetier(
          "Ce client vient de recevoir une publication : il ne peut plus être supprimé. Archive-le plutôt.",
        );
      }
      throw erreur;
    }
    return { id: marque.id, nom: marque.nom };
  });

  await audit("marque.supprimee", {
    userId: membre.id,
    entite: "Marque",
    entiteId: supprimee.id,
    metadata: { nom: supprimee.nom, slug: marque.slug },
  });
  return supprimee;
}

// ───────────────────────── Canaux ─────────────────────────

/** Canal visible de l'acteur, avec vérification du droit d'écriture sur son client. */
async function exigerCanal(membre: ActeurUtilisateur, canalId: string): Promise<Canal> {
  if (!canalId) throw new ErreurAcces("introuvable", CANAL_INTROUVABLE);
  const canal = await prisma.canal.findFirst({
    where: { AND: [{ id: canalId }, { marque: whereMarques(membre) }] },
  });
  if (!canal) throw new ErreurAcces("introuvable", CANAL_INTROUVABLE);
  await exigerAccesMarque(membre, canal.marqueId, "ecriture");
  return canal;
}

/** Refuse un second canal du même réseau portant le même nom chez ce client. */
async function exigerLibelleLibre(
  marqueId: string,
  reseau: Canal["reseau"],
  libelle: string,
  saufId?: string,
): Promise<void> {
  const voisins = await prisma.canal.findMany({
    where: { marqueId, reseau, ...(saufId ? { id: { not: saufId } } : {}) },
    select: { libelle: true, actif: true },
  });
  const cle = normaliserRecherche(libelle);
  const double = voisins.find((c) => normaliserRecherche(c.libelle) === cle);
  if (!double) return;
  throw new ErreurMetier(
    double.actif
      ? `Ce client a déjà un canal ${LIBELLES_RESEAU[reseau]} nommé « ${double.libelle} ». Donne un autre nom à celui-ci pour les distinguer.`
      : `Ce client a déjà un canal ${LIBELLES_RESEAU[reseau]} nommé « ${double.libelle} », désactivé. Réactive-le plutôt que d'en créer un second.`,
  );
}

/** État de connexion d'un canal qu'on vient de régler : rien à connecter pour une publication à la main. */
function statutConnexionInitial(fournisseur: Canal["fournisseur"]): Canal["statutConnexion"] {
  return fournisseur === "MANUEL" ? "NON_CONNECTE" : "CONNECTE";
}

/**
 * Ajoute un canal à un client. Plusieurs canaux du même réseau sont permis
 * (deux comptes Instagram, deux fiches Google), à condition de porter des noms
 * différents. Sans moteur choisi : à la main pour un site, par Metricool si un
 * numéro de marque Metricool est donné, à la main sinon.
 */
export async function ajouterCanal(
  acteur: Acteur,
  marqueId: string,
  saisie: SaisieCreationCanal,
): Promise<CanalFiche> {
  const membre = exigerMembreEquipe(acteur);
  const marque = await exigerAccesMarque(membre, marqueId, "ecriture");
  const donnees = lire(SchemaCreationCanal, saisie);

  const fournisseur =
    donnees.fournisseur ??
    (donnees.reseau !== "SITE_WEB" && donnees.metricoolBlogId ? "METRICOOL" : "MANUEL");
  const regle = reglerCanal(donnees.reseau, {
    fournisseur,
    metricoolBlogId: donnees.metricoolBlogId,
    sousType: donnees.sousType ?? null,
  });
  if (!regle.ok) throw new ErreurMetier(regle.erreur);
  await exigerLibelleLibre(marque.id, donnees.reseau, donnees.libelle);

  const canal = await prisma.$transaction(async (tx) => {
    const dernier = await tx.canal.aggregate({ where: { marqueId: marque.id }, _max: { ordre: true } });
    const cree = await tx.canal.create({
      data: {
        marqueId: marque.id,
        reseau: donnees.reseau,
        libelle: donnees.libelle,
        sousType: regle.reglages.sousType,
        urlPublique: donnees.urlPublique,
        fournisseur: regle.reglages.fournisseur,
        metricoolBlogId: regle.reglages.metricoolBlogId,
        statutConnexion: statutConnexionInitial(regle.reglages.fournisseur),
        ordre: (dernier._max.ordre ?? -1) + 1,
      },
    });
    await journal(tx, membre, marque.id, "canal.ajoute", {
      canalId: cree.id,
      reseau: cree.reseau,
      libelle: cree.libelle,
    });
    return cree;
  });

  await audit("canal.ajoute", {
    userId: membre.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: marque.id, reseau: canal.reseau, libelle: canal.libelle, fournisseur: canal.fournisseur },
  });
  return canalFiche(canal.id);
}

/**
 * Modifie un canal (nom, adresse publique, type de compte LinkedIn, façon de
 * publier). Le réseau ne se change pas. Changer la façon de publier ou le
 * numéro Metricool remet l'état de connexion à neuf.
 */
export async function modifierCanal(
  acteur: Acteur,
  canalId: string,
  saisie: SaisieModificationCanal,
): Promise<CanalFiche> {
  const membre = exigerMembreEquipe(acteur);
  const canal = await exigerCanal(membre, canalId);
  const donnees = lire(SchemaModificationCanal, saisie);

  const fournisseur = donnees.fournisseur ?? canal.fournisseur;
  // « Par le blog du site » suit le blog : cela ne se choisit ni ne se quitte ici.
  if (fournisseur !== canal.fournisseur && (fournisseur === "SITE" || canal.fournisseur === "SITE")) {
    throw new ErreurMetier(
      canal.fournisseur === "SITE"
        ? "Ce site publie par son blog. Pour revenir à la main, retire d'abord le blog (bouton « Réglages du blog ») ou la connexion WordPress."
        : "Pour publier par le blog, règle d'abord le blog de ce site (bouton « Régler le blog »).",
    );
  }
  const regle = reglerCanal(canal.reseau, {
    fournisseur,
    metricoolBlogId:
      donnees.metricoolBlogId !== undefined ? donnees.metricoolBlogId : canal.metricoolBlogId,
    sousType: donnees.sousType !== undefined ? donnees.sousType : canal.sousType,
  });
  if (!regle.ok) throw new ErreurMetier(regle.erreur);

  const changements: Prisma.CanalUpdateInput = {};
  const champs: string[] = [];
  if (donnees.libelle !== undefined && donnees.libelle !== canal.libelle) {
    await exigerLibelleLibre(canal.marqueId, canal.reseau, donnees.libelle, canal.id);
    changements.libelle = donnees.libelle;
    champs.push("libelle");
  }
  if (donnees.urlPublique !== undefined && donnees.urlPublique !== canal.urlPublique) {
    changements.urlPublique = donnees.urlPublique;
    champs.push("urlPublique");
  }
  if (regle.reglages.sousType !== canal.sousType) {
    changements.sousType = regle.reglages.sousType;
    champs.push("sousType");
  }
  const moteurChange = regle.reglages.fournisseur !== canal.fournisseur;
  const numeroChange = regle.reglages.metricoolBlogId !== canal.metricoolBlogId;
  if (moteurChange) {
    changements.fournisseur = regle.reglages.fournisseur;
    champs.push("fournisseur");
    // L'accord (YouTube ou Meta) rangé dans le canal ne sert plus dès que le canal publie autrement.
    if (canal.fournisseur === "YOUTUBE" || canal.fournisseur === "META") changements.configChiffree = null;
  }
  if (numeroChange) {
    changements.metricoolBlogId = regle.reglages.metricoolBlogId;
    champs.push("metricoolBlogId");
  }
  if (donnees.aBlanc !== undefined && donnees.aBlanc !== canal.aBlanc) {
    changements.aBlanc = donnees.aBlanc;
    champs.push("aBlanc");
  }
  if (moteurChange || numeroChange) {
    changements.statutConnexion = statutConnexionInitial(regle.reglages.fournisseur);
    changements.erreurConnexion = null;
  }
  if (champs.length === 0) return canalFiche(canal.id);

  await prisma.$transaction(async (tx) => {
    await tx.canal.update({ where: { id: canal.id }, data: changements });
    await journal(tx, membre, canal.marqueId, "canal.modifie", {
      canalId: canal.id,
      libelle: donnees.libelle ?? canal.libelle,
      champs,
    });
  });
  await audit("canal.modifie", {
    userId: membre.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId, champs },
  });
  return canalFiche(canal.id);
}

/**
 * Active ou désactive un canal. Un canal désactivé n'est plus proposé dans
 * l'éditeur ni montré au client ; ses publications passées restent. Refusé
 * tant que des publications programmées l'utilisent encore.
 */
export async function definirCanalActif(
  acteur: Acteur,
  canalId: string,
  actif: boolean,
): Promise<CanalFiche> {
  const membre = exigerMembreEquipe(acteur);
  const canal = await exigerCanal(membre, canalId);
  if (typeof actif !== "boolean") throw new ErreurMetier("Indique si le canal doit être actif.");
  if (canal.actif === actif) return canalFiche(canal.id);

  if (!actif) {
    const prevues = await prisma.cible.count({
      where: {
        canalId: canal.id,
        statut: { in: ["EN_ATTENTE", "PREPARATION", "ENVOYE"] },
        publication: { statut: { in: [...STATUTS_PREVUS] } },
      },
    });
    if (prevues > 0) {
      throw new ErreurMetier(
        `${pluriel(prevues, "publication programmée utilise", "publications programmées utilisent")} encore ce canal. Retire-le de ces publications, ou attends qu'elles soient parties, puis désactive-le.`,
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.canal.update({ where: { id: canal.id }, data: { actif } });
    await journal(tx, membre, canal.marqueId, "canal.modifie", {
      canalId: canal.id,
      libelle: canal.libelle,
      champs: ["actif"],
      actif,
    });
  });
  await audit(actif ? "canal.active" : "canal.desactive", {
    userId: membre.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId },
  });
  return canalFiche(canal.id);
}

/**
 * Lève le signal « à reconnecter » d'un canal, une fois la connexion refaite
 * dans Metricool. Si elle ne l'est pas vraiment, le moteur le signalera de
 * nouveau au prochain envoi.
 */
export async function marquerCanalReconnecte(acteur: Acteur, canalId: string): Promise<CanalFiche> {
  const membre = exigerMembreEquipe(acteur);
  const canal = await exigerCanal(membre, canalId);
  if (canal.statutConnexion !== "A_RECONNECTER") {
    throw new ErreurMetier("Ce canal n'est pas signalé comme à reconnecter.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.canal.update({
      where: { id: canal.id },
      data: {
        statutConnexion: statutConnexionInitial(canal.fournisseur),
        erreurConnexion: null,
        derniereVerifLe: new Date(),
      },
    });
    await journal(tx, membre, canal.marqueId, "canal.modifie", {
      canalId: canal.id,
      libelle: canal.libelle,
      champs: ["statutConnexion"],
    });
  });
  await audit("canal.reconnecte", {
    userId: membre.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId },
  });
  return canalFiche(canal.id);
}

/**
 * Supprime un canal qui n'a servi à aucune publication. Sinon, il se
 * désactive : ses publications gardent ainsi leur historique.
 */
export async function supprimerCanal(
  acteur: Acteur,
  canalId: string,
): Promise<{ id: string; marqueId: string }> {
  const membre = exigerMembreEquipe(acteur);
  const canal = await exigerCanal(membre, canalId);

  const message = (n: number) =>
    `Ce canal a servi à ${pluriel(n, "publication")} : il ne peut pas être supprimé. Désactive-le plutôt : il ne sera plus proposé, et l'historique reste.`;

  await prisma.$transaction(async (tx) => {
    const utilisations = await tx.cible.count({ where: { canalId: canal.id } });
    if (utilisations > 0) throw new ErreurMetier(message(utilisations));
    try {
      await tx.canal.delete({ where: { id: canal.id } });
      await tx.reglage.deleteMany({ where: { cle: cleHebergement(canal.id) } });
    } catch (erreur) {
      if (erreur instanceof Prisma.PrismaClientKnownRequestError && erreur.code === "P2003") {
        throw new ErreurMetier(message(1));
      }
      throw erreur;
    }
    await journal(tx, membre, canal.marqueId, "canal.supprime", {
      reseau: canal.reseau,
      libelle: canal.libelle,
    });
  });
  await audit("canal.supprime", {
    userId: membre.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId, reseau: canal.reseau, libelle: canal.libelle },
  });
  return { id: canal.id, marqueId: canal.marqueId };
}

// ───────────────────────── Liens de partage ─────────────────────────

type LienLu = LienPartage & { creePar: { nom: string } | null };

function lienVersVue(lien: LienLu, maintenant: Date, adresseConnue?: string): LienPartageVue {
  const etat = etatLienPartage(lien, maintenant);
  let adresse: string | null = null;
  if (etat === "actif") {
    if (adresseConnue) adresse = adresseConnue;
    else {
      try {
        adresse = adresseDuLien(dechiffrer(lien.tokenChiffre));
      } catch {
        // Lien illisible (clé changée, valeur de test) : il reste révocable, pas recopiable.
        adresse = null;
      }
    }
  }
  return {
    id: lien.id,
    marqueId: lien.marqueId,
    libelle: lien.libelle,
    droit: lien.droit,
    etat,
    expireLe: lien.expireLe?.toISOString() ?? null,
    revoqueLe: lien.revoqueLe?.toISOString() ?? null,
    dernierAccesLe: lien.dernierAccesLe?.toISOString() ?? null,
    creeLe: lien.createdAt.toISOString(),
    creeParNom: lien.creePar?.nom ?? null,
    adresse,
  };
}

function adresseDuLien(jeton: string): string {
  return `${urlApplication()}/p/${jeton}`;
}

/**
 * Crée un lien de validation sans compte pour un client. Le jeton (32 octets
 * aléatoires) n'est jamais stocké en clair : son hachage sert à le retrouver,
 * une copie chiffrée permet à l'équipe de recopier l'adresse plus tard.
 */
export async function creerLienPartage(
  acteur: Acteur,
  marqueId: string,
  saisie: SaisieCreationLien,
  maintenant: Date = new Date(),
): Promise<LienPartageVue> {
  const membre = exigerMembreEquipe(acteur);
  const marque = await exigerAccesMarque(membre, marqueId, "ecriture");
  const donnees = lire(SchemaCreationLien, saisie);
  if (marque.archive) {
    throw new ErreurMetier(
      "Ce client est archivé : un lien ne fonctionnerait pas. Restaure-le d'abord dans ses réglages.",
    );
  }

  const jeton = genererJeton();
  let tokenChiffre: string;
  try {
    tokenChiffre = chiffrer(jeton);
  } catch {
    throw new ErreurMetier(
      "Le lien n'a pas pu être créé : la protection des liens n'est pas configurée sur cette installation. Préviens l'administrateur.",
    );
  }

  const lien = await prisma.$transaction(async (tx) => {
    const cree = await tx.lienPartage.create({
      data: {
        marqueId: marque.id,
        libelle: donnees.libelle,
        droit: donnees.droit,
        tokenHash: hacherJeton(jeton),
        tokenChiffre,
        expireLe:
          donnees.expireDansJours === null
            ? null
            : new Date(maintenant.getTime() + donnees.expireDansJours * JOUR),
        creeParId: membre.id,
      },
      include: { creePar: { select: { nom: true } } },
    });
    await journal(tx, membre, marque.id, "lien.cree", {
      lienId: cree.id,
      libelle: cree.libelle,
      droit: cree.droit,
    });
    return cree;
  });

  // Ni le jeton ni l'adresse ne vont dans le journal.
  await audit("lien.cree", {
    userId: membre.id,
    entite: "LienPartage",
    entiteId: lien.id,
    metadata: { marqueId: marque.id, droit: lien.droit, expireLe: lien.expireLe?.toISOString() ?? null },
  });
  return lienVersVue(lien, maintenant, adresseDuLien(jeton));
}

/**
 * Liens de partage d'un client, les actifs d'abord puis du plus récent au plus
 * ancien. L'adresse complète d'un lien actif est relue pour que l'équipe
 * puisse la recopier : cette fonction est donc réservée à l'équipe.
 */
export async function listerLiensPartage(
  acteur: Acteur,
  marqueId: string,
  maintenant: Date = new Date(),
): Promise<LienPartageVue[]> {
  const membre = exigerMembreEquipe(acteur);
  const marque = await exigerAccesMarque(membre, marqueId, "ecriture");
  const liens = await prisma.lienPartage.findMany({
    where: { marqueId: marque.id },
    orderBy: { createdAt: "desc" },
    include: { creePar: { select: { nom: true } } },
  });
  const vues = liens.map((l) => lienVersVue(l, maintenant));
  return [...vues.filter((l) => l.etat === "actif"), ...vues.filter((l) => l.etat !== "actif")];
}

/** Révoque un lien de partage : il cesse de fonctionner tout de suite, pour de bon. */
export async function revoquerLienPartage(
  acteur: Acteur,
  lienId: string,
  maintenant: Date = new Date(),
): Promise<LienPartageVue> {
  const membre = exigerMembreEquipe(acteur);
  if (!lienId) throw new ErreurAcces("introuvable", LIEN_INTROUVABLE);
  const lien = await prisma.lienPartage.findFirst({
    where: { AND: [{ id: lienId }, { marque: whereMarques(membre) }] },
  });
  if (!lien) throw new ErreurAcces("introuvable", LIEN_INTROUVABLE);
  await exigerAccesMarque(membre, lien.marqueId, "ecriture");
  if (lien.revoqueLe) throw new ErreurMetier("Ce lien est déjà révoqué.");

  const revoque = await prisma.$transaction(async (tx) => {
    const maj = await tx.lienPartage.update({
      where: { id: lien.id },
      data: { revoqueLe: maintenant },
      include: { creePar: { select: { nom: true } } },
    });
    await journal(tx, membre, lien.marqueId, "lien.revoque", { lienId: lien.id, libelle: lien.libelle });
    return maj;
  });
  await audit("lien.revoque", {
    userId: membre.id,
    entite: "LienPartage",
    entiteId: lien.id,
    metadata: { marqueId: lien.marqueId },
  });
  return lienVersVue(revoque, maintenant);
}
