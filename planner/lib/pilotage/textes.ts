/**
 * Phrases du tableau de bord et des réglages : dates courtes, jours de
 * l'agenda, résumé d'un passage du moteur, libellés du journal d'activité.
 *
 * Fichier pur (aucune lecture en base) : tout est testé sans décor.
 */
import type { Reseau } from "@myc/planner-prisma";

import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { formatDansFuseau, utcVersLocal, villeDuFuseau } from "@planner/lib/dates";
import { formatHeure, formatJourRelatif, pluriel } from "@planner/lib/format";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import type { ModePublication } from "@planner/lib/mode";
import type { ResumePassage } from "@planner/lib/moteur";

// ───────────────────────── Dates ─────────────────────────

function versDate(valeur: string | Date | null | undefined): Date | null {
  if (!valeur) return null;
  const date = typeof valeur === "string" ? new Date(valeur) : valeur;
  return Number.isFinite(date.getTime()) ? date : null;
}

/** Mention du fuseau quand ce n'est pas celui de l'agence : « (heure de Paris) ». */
export function mentionFuseau(fuseau: string): string {
  return fuseau === FUSEAU_PAR_DEFAUT ? "" : ` (heure de ${villeDuFuseau(fuseau)})`;
}

/**
 * Date courte d'une publication, dans le fuseau de sa marque :
 * « aujourd'hui à 09:00 », « demain à 18:30 », « hier à 10:00 », puis
 * « jeu. 4 déc. à 09:00 ».
 */
export function quandCourt(
  valeur: string | Date | null | undefined,
  fuseau: string,
  maintenant: Date = new Date(),
): string {
  const date = versDate(valeur);
  if (!date) return "sans date";
  const heure = formatHeure(date, fuseau);
  if (heure === "-") return "sans date";
  const jour = formatJourRelatif(date, maintenant, fuseau);
  const proche = jour === "aujourd'hui" || jour === "demain" || jour === "hier";
  const debut = proche ? jour : formatDansFuseau(date, fuseau, "EEE d MMM");
  return `${debut} à ${heure}${mentionFuseau(fuseau)}`;
}

/** Jour d'un instant dans un fuseau, « 2026-12-07 ». */
export function cleJour(valeur: string | Date, fuseau: string): string {
  const date = versDate(valeur);
  if (!date) return "";
  try {
    return utcVersLocal(date, fuseau).slice(0, 10);
  } catch {
    return "";
  }
}

/**
 * Titre d'un jour de l'agenda : « Aujourd'hui · mardi 1 décembre »,
 * « Demain · mercredi 2 décembre », puis « jeudi 3 décembre ».
 * `cle` et `cleAujourdhui` sont des jours « 2026-12-01 ».
 */
export function titreJour(cle: string, cleAujourdhui: string): string {
  const jour = new Date(`${cle}T12:00:00Z`);
  if (!Number.isFinite(jour.getTime())) return cle;
  const texte = formatDansFuseau(jour, "UTC", "EEEE d MMMM");
  const aujourdhui = new Date(`${cleAujourdhui}T12:00:00Z`);
  const ecart = Math.round((jour.getTime() - aujourdhui.getTime()) / 86_400_000);
  if (ecart === 0) return `Aujourd'hui · ${texte}`;
  if (ecart === 1) return `Demain · ${texte}`;
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/**
 * Range des publications par jour (celui du fuseau de chaque marque), du plus
 * proche au plus lointain, et par heure affichée dans chaque jour.
 */
export function grouperParJour<T extends { dateProgrammee: string | null; fuseau: string }>(
  lignes: readonly T[],
): { jour: string; publications: T[] }[] {
  const jours = new Map<string, { heure: string; ligne: T }[]>();
  for (const ligne of lignes) {
    if (!ligne.dateProgrammee) continue;
    const date = versDate(ligne.dateProgrammee);
    if (!date) continue;
    let locale: string;
    try {
      locale = utcVersLocal(date, ligne.fuseau);
    } catch {
      continue;
    }
    const cle = locale.slice(0, 10);
    const liste = jours.get(cle) ?? [];
    liste.push({ heure: locale.slice(11), ligne });
    jours.set(cle, liste);
  }
  return [...jours.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([jour, liste]) => ({
      jour,
      publications: liste
        .map((entree, rang) => ({ ...entree, rang }))
        .sort((a, b) => (a.heure < b.heure ? -1 : a.heure > b.heure ? 1 : a.rang - b.rang))
        .map((entree) => entree.ligne),
    }));
}

/** Durée d'un passage : « moins d'une seconde », « 1,2 seconde », « 14 secondes ». */
export function dureeEnMots(dureeMs: number | null | undefined): string {
  if (dureeMs === null || dureeMs === undefined || !Number.isFinite(dureeMs) || dureeMs < 0) {
    return "-";
  }
  if (dureeMs < 1000) return "moins d'une seconde";
  const secondes = dureeMs / 1000;
  if (secondes < 10) {
    const arrondi = Math.round(secondes * 10) / 10;
    return `${String(arrondi).replace(".", ",")} ${arrondi >= 2 ? "secondes" : "seconde"}`;
  }
  if (secondes < 90) return `${Math.round(secondes)} secondes`;
  return `${Math.round(secondes / 60)} minutes`;
}

/** Durée entre deux instants ISO, en mots ; « en cours » si le passage n'est pas terminé. */
export function dureePassage(demarreLe: string, termineLe: string | null): string {
  if (!termineLe) return "en cours";
  const debut = versDate(demarreLe);
  const fin = versDate(termineLe);
  if (!debut || !fin) return "-";
  return dureeEnMots(fin.getTime() - debut.getTime());
}

// ───────────────────────── Moteur ─────────────────────────

/** D'où vient un passage du moteur, en clair. */
export function libelleSourcePassage(source: string): string {
  switch (source) {
    case "cron":
      return "Automatique";
    case "manuel":
      return "Lancé à la main";
    case "test":
      return "Essai";
    default:
      return "Autre";
  }
}

const NOTE_MODE: Record<ModePublication, string | null> = {
  simulation: "Mode simulation : rien n'est sorti sur les réseaux.",
  brouillon: "Mode essai à blanc : tout a été rempli dans les fenêtres, sans être publié.",
  reel: null,
};

function accorder(n: number, singulier: string, plurielMot: string): string {
  return `${n} ${n > 1 ? plurielMot : singulier}`;
}

/**
 * Le résumé d'un passage du moteur, en phrases. Un « envoi » est une
 * publication sur un canal.
 */
export function resumePassageEnMots(resume: ResumePassage): string {
  const phrases: string[] = [];

  const details: string[] = [];
  if (resume.publiees > 0) details.push(accorder(resume.publiees, "publié", "publiés"));
  if (resume.envoyees > 0) {
    details.push(
      `${accorder(resume.envoyees, "remis au réseau", "remis au réseau")} (confirmation à venir)`,
    );
  }
  if (resume.aPublierManuellement > 0) {
    details.push(`${resume.aPublierManuellement} à publier à la main (rappel envoyé)`);
  }
  if (resume.erreurs > 0) details.push(`${resume.erreurs} en échec`);
  if (resume.reprises > 0) {
    details.push(
      accorder(resume.reprises, "à réessayer automatiquement", "à réessayer automatiquement"),
    );
  }
  // Le passage suit aussi les envois remis lors d'un passage précédent : leurs
  // confirmations s'ajoutent aux chiffres sans être de nouveaux envois.
  const issues =
    resume.publiees + resume.envoyees + resume.aPublierManuellement + resume.erreurs + resume.reprises;
  const avecSuivi = issues > Math.max(0, resume.ciblesPrises);

  if (resume.ciblesPrises <= 0) {
    phrases.push(
      details.length > 0
        ? `Le moteur a tourné : aucun nouvel envoi. Suivi des envois déjà remis : ${details.join(", ")}.`
        : "Le moteur a tourné : rien n'était à envoyer pour l'instant.",
    );
  } else if (avecSuivi) {
    const nouveaux = accorder(resume.ciblesPrises, "nouvel envoi traité", "nouveaux envois traités");
    phrases.push(
      `Le moteur a tourné : ${nouveaux}. Avec le suivi des envois déjà remis : ${details.join(", ")}.`,
    );
  } else {
    const traites = accorder(resume.ciblesPrises, "envoi traité", "envois traités");
    phrases.push(
      details.length > 0
        ? `Le moteur a tourné : ${traites}, dont ${details.join(", ")}.`
        : `Le moteur a tourné : ${traites}.`,
    );
  }

  if (resume.alertesRetard > 0) {
    phrases.push(
      `${accorder(resume.alertesRetard, "alerte de validation en retard envoyée", "alertes de validation en retard envoyées")} à l'équipe.`,
    );
  }
  if (resume.alertesEchec > 0) {
    phrases.push(
      `${accorder(resume.alertesEchec, "alerte d'échec envoyée", "alertes d'échec envoyées")} à l'équipe.`,
    );
  }
  if (resume.erreurs > 0) {
    phrases.push("Les échecs sont détaillés sur le tableau de bord.");
  }
  if (resume.ciblesPrises > 0 || details.length > 0) {
    const note = NOTE_MODE[resume.mode];
    if (note) phrases.push(note);
  }
  return phrases.join(" ");
}

/** Raison d'un échec à afficher : celle du moteur, sinon une phrase d'attente. */
export function raisonEchec(erreur: string | null | undefined): string {
  const texte = (erreur ?? "").replace(/\s+/g, " ").trim();
  return texte || "Le réseau n'a pas donné de raison. Ouvre la publication pour relancer l'envoi.";
}

// ───────────────────────── Journal d'activité ─────────────────────────

/**
 * Libellés des actions du journal d'audit (lib/audit.ts). Un code absent de
 * cette table s'affiche par sa famille (« Connexion », « Compte »…), jamais
 * tel quel.
 */
export const LIBELLES_AUDIT: Record<string, string> = {
  // Connexions (lib/auth, lib/comptes)
  "connexion.reussie": "Connexion",
  "connexion.echec": "Mot de passe refusé",
  "connexion.bloquee": "Connexion refusée : compte bloqué après plusieurs essais",
  "connexion.lien_refuse": "Lien de connexion refusé (déjà utilisé ou expiré)",
  "connexion.lien_envoye": "Lien de connexion envoyé",
  "connexion.lien_limite": "Demande de lien refusée : trop de demandes",
  "connexion.lien_ignore": "Demande de lien sans suite",
  // Comptes (lib/comptes)
  "compte.invite": "Membre de l'équipe invité",
  "compte.modifie": "Compte de l'équipe modifié",
  "compte.desactive": "Compte désactivé",
  "compte.reactive": "Compte réactivé",
  "compte.debloque": "Compte débloqué",
  "compte.invitation_renvoyee": "Invitation renvoyée",
  "compte.lien_mot_de_passe_envoye": "Lien de nouveau mot de passe envoyé",
  "compte.mot_de_passe_choisi": "Mot de passe choisi",
  "contact.invite": "Contact client invité",
  "contact.rattache": "Contact rattaché à un client de plus",
  "contact.droit_modifie": "Droit d'un contact modifié",
  "contact.retire": "Contact retiré d'un client",
  // Clients et canaux (lib/marques)
  "marque.creee": "Client créé",
  "marque.modifiee": "Fiche client modifiée",
  "marque.archivee": "Client archivé",
  "marque.restauree": "Client restauré",
  "marque.supprimee": "Client supprimé",
  "canal.ajoute": "Canal ajouté",
  "canal.modifie": "Canal modifié",
  "canal.active": "Canal réactivé",
  "canal.desactive": "Canal désactivé",
  "canal.reconnecte": "Canal reconnecté",
  "canal.supprime": "Canal supprimé",
  "lien.cree": "Lien de partage créé",
  "lien.revoque": "Lien de partage révoqué",
  // Médiathèque (lib/medias)
  "media.ajoute": "Média ajouté",
  "media.renomme": "Média renommé",
  "media.supprime": "Média supprimé",
  // Moteur (lib/pilotage)
  "moteur.passage_manuel": "Moteur lancé à la main",
  // Connecteur Claude (lib/connecteur)
  "apercu.ouvert": "Aperçu « Voir comme » ouvert",
  "connecteur.cle_creee": "Clé du connecteur Claude créée",
  "connecteur.cle_remplacee": "Clé du connecteur Claude remplacée",
  "connecteur.cle_supprimee": "Clé du connecteur Claude supprimée",
};

/**
 * Familles d'actions que les modules écrivent à la fois dans le journal
 * d'audit et dans l'historique d'un client (Evenement). Le journal d'activité
 * ne les montre qu'une fois, par l'historique, qui porte le client et le
 * détail. Exception : la suppression d'un client, dont l'historique disparaît
 * avec lui.
 */
export const FAMILLES_AUDIT_DANS_L_HISTORIQUE = ["marque.", "canal.", "lien.", "contact."] as const;
export const AUDIT_HORS_HISTORIQUE = ["marque.supprimee"] as const;

const FAMILLES_AUDIT: Record<string, string> = {
  connexion: "Connexion",
  deconnexion: "Déconnexion",
  compte: "Compte modifié",
  contact: "Contact client modifié",
  invitation: "Invitation",
  marque: "Fiche client modifiée",
  canal: "Canal modifié",
  lien: "Lien de partage modifié",
  media: "Médiathèque modifiée",
  moteur: "Moteur de publication",
  connecteur: "Connecteur Claude",
  apercu: "Aperçu « Voir comme »",
  reglage: "Réglage modifié",
  publication: "Publication modifiée",
};

/** Libellé d'une action d'audit ; jamais le code lui-même. */
export function libelleAudit(action: string): string {
  const connu = LIBELLES_AUDIT[action];
  if (connu) return connu;
  const famille = action.split(/[._:]/)[0] ?? "";
  return FAMILLES_AUDIT[famille] ?? "Action enregistrée";
}

function objet(valeur: unknown): Record<string, unknown> | null {
  return valeur !== null && typeof valeur === "object" && !Array.isArray(valeur)
    ? (valeur as Record<string, unknown>)
    : null;
}

/** Texte entre guillemets, rogné ; null s'il n'y a rien à citer. */
function guillemets(valeur: unknown, longueur = 80): string | null {
  if (typeof valeur !== "string") return null;
  const texte = valeur.replace(/\s+/g, " ").trim();
  return texte ? `« ${texte.slice(0, longueur)} »` : null;
}

/**
 * Complément lisible d'une ligne d'audit, tiré de quelques clés connues de
 * ses métadonnées. Rien d'autre n'en sort : ni identifiant, ni valeur brute.
 * `cible` est le nom du compte visé, quand la ligne en vise un.
 */
export function precisionAudit(
  action: string,
  metadata: unknown,
  contexte: { cible?: string | null } = {},
): string | null {
  const m = objet(metadata) ?? {};
  if (action === "connexion.reussie") {
    if (m.moyen === "lien") return "par lien de connexion";
    if (m.moyen === "mot_de_passe") return "par mot de passe";
    return null;
  }
  if (action === "connexion.echec") {
    return m.bloque === true ? "compte bloqué pendant 15 minutes" : null;
  }
  if (action === "moteur.passage_manuel") {
    if (m.reussi === false) return "le passage n'a pas abouti";
    if (typeof m.ciblesPrises !== "number") return null;
    return m.ciblesPrises > 0
      ? pluriel(m.ciblesPrises, "envoi traité", "envois traités")
      : "rien à envoyer";
  }
  if (action === "media.renomme") {
    const avant = guillemets(m.avant, 60);
    const apres = guillemets(m.apres, 60);
    return avant && apres ? `${avant} devient ${apres}` : apres;
  }
  if (action.startsWith("media.") || action === "marque.supprimee") return guillemets(m.nom);
  if (action.startsWith("compte.") || action.startsWith("contact.")) {
    return guillemets(contexte.cible);
  }
  return null;
}

function estReseau(valeur: unknown): valeur is Reseau {
  return typeof valeur === "string" && valeur in LIBELLES_RESEAU;
}

/**
 * Complément lisible d'un événement d'historique : réseau d'un envoi, nom d'une
 * publication supprimée, canal, lien de partage ou contact concerné.
 */
export function precisionEvenement(action: string, detail: unknown): string | null {
  const d = objet(detail);
  if (!d) return null;
  if (action.startsWith("cible.") && estReseau(d.reseau)) return LIBELLES_RESEAU[d.reseau];
  if (action === "publication.supprimee") return guillemets(d.nom);
  if (action.startsWith("canal.")) {
    const champs = Array.isArray(d.champs) ? d.champs : [];
    let geste: string | null = null;
    if (champs.length === 1 && champs[0] === "actif" && typeof d.actif === "boolean") {
      geste = d.actif ? "réactivé" : "désactivé";
    } else if (champs.length === 1 && champs[0] === "statutConnexion") {
      geste = "reconnecté";
    }
    const morceaux = [
      estReseau(d.reseau) ? LIBELLES_RESEAU[d.reseau] : null,
      guillemets(d.libelle),
      geste,
    ].filter(Boolean);
    return morceaux.length > 0 ? morceaux.join(", ") : null;
  }
  if (action.startsWith("lien.")) return guillemets(d.libelle);
  if (action.startsWith("contact.")) return guillemets(d.contact);
  return null;
}
