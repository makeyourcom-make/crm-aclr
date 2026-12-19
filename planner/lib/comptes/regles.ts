/**
 * Règles de forme et d'état des comptes. Fichier pur (ni base, ni session) :
 * les écrans peuvent l'importer pour contrôler une saisie avant l'envoi.
 */
import { z } from "zod";

import { normaliserEmail } from "@planner/lib/auth/schemas";
import type { CompteEquipe, CompteVue } from "@planner/lib/comptes/types";

// ───────────────────────── Saisies ─────────────────────────

export const NOM_MAX = 120;
export const MOT_DE_PASSE_MIN = 12;
/** bcrypt ne lit pas au-delà de 72 octets : inutile d'accepter plus long. */
export const MOT_DE_PASSE_MAX = 72;
/** Liens de connexion non utilisés qu'un même compte peut demander par fenêtre. */
export const LIENS_MAX_PAR_FENETRE = 3;
export const FENETRE_LIENS_MINUTES = 15;

export const SchemaEmail = z
  .string({ error: "L'adresse e-mail est obligatoire." })
  .trim()
  .min(1, "L'adresse e-mail est obligatoire.")
  .max(254, "Cette adresse e-mail est trop longue.")
  .pipe(z.email("Cette adresse e-mail n'a pas la bonne forme."))
  .transform(normaliserEmail);

export const SchemaNom = z
  .string({ error: "Le nom est obligatoire." })
  .trim()
  .min(1, "Le nom est obligatoire.")
  .max(NOM_MAX, `Le nom ne peut pas dépasser ${NOM_MAX} caractères.`);

const SchemaIdentifiant = z
  .string({ error: "Cet élément est introuvable. Recharge la page." })
  .trim()
  .min(1, "Cet élément est introuvable. Recharge la page.")
  .max(80, "Cet élément est introuvable. Recharge la page.");

const SchemaRoleEquipe = z.enum(["ADMIN", "COLLABORATEUR"], {
  error: "Choisis un rôle : administrateur ou community manager.",
});

const SchemaDroit = z.enum(["VALIDATION", "LECTURE"], {
  error: "Choisis ce que le contact peut faire : valider ou consulter.",
});

const SchemaListeMarques = z
  .array(SchemaIdentifiant, { error: "La liste des clients n'est pas valide." })
  .max(500, "La liste des clients est trop longue.");

export const SchemaMembre = z.object({
  nom: SchemaNom,
  email: SchemaEmail,
  role: SchemaRoleEquipe,
  toutesLesMarques: z.boolean({ error: "Précise l'accès aux clients." }),
  marqueIds: SchemaListeMarques.optional(),
});

export const SchemaModificationMembre = z.object({
  nom: SchemaNom.optional(),
  role: SchemaRoleEquipe.optional(),
  toutesLesMarques: z.boolean({ error: "Précise l'accès aux clients." }).optional(),
  marqueIds: SchemaListeMarques.optional(),
});

export const SchemaContact = z.object({
  marqueId: SchemaIdentifiant,
  nom: SchemaNom,
  email: SchemaEmail,
  droit: SchemaDroit,
});

/** Invitation d'un contact sur plusieurs clients d'un coup (page « Équipe »). */
export const SchemaContactClients = z.object({
  nom: SchemaNom,
  email: SchemaEmail,
  droit: SchemaDroit,
  marqueIds: SchemaListeMarques.min(1, "Choisis au moins un client pour cette personne."),
});

export const SchemaDroitContact = z.object({
  marqueId: SchemaIdentifiant,
  userId: SchemaIdentifiant,
  droit: SchemaDroit,
});

export const SchemaRetraitContact = z.object({
  marqueId: SchemaIdentifiant,
  userId: SchemaIdentifiant,
});

/**
 * Clients suivis par un contact, donnés tous d'un coup (page « Équipe »,
 * bouton « Clients ») : ce qui n'est pas dans la liste est retiré.
 */
export const SchemaClientsContact = z.object({
  userId: SchemaIdentifiant,
  clients: z
    .array(z.object({ marqueId: SchemaIdentifiant, droit: SchemaDroit }), {
      error: "La liste des clients n'est pas valide.",
    })
    .max(500, "La liste des clients est trop longue."),
});

export const SchemaMotDePasse = z
  .string({ error: "Le mot de passe est obligatoire." })
  .min(MOT_DE_PASSE_MIN, `Le mot de passe doit compter au moins ${MOT_DE_PASSE_MIN} caractères.`)
  .max(MOT_DE_PASSE_MAX, `Le mot de passe ne peut pas dépasser ${MOT_DE_PASSE_MAX} caractères.`);

/** Premier message d'une erreur de validation (toujours en français). */
export function premierMessage(erreur: z.ZodError): string {
  return (
    erreur.issues[0]?.message ??
    "Les informations envoyées ne sont pas valides. Recharge la page et réessaie."
  );
}

/** Messages par champ (le premier de chaque champ). */
export function messagesParChamp(erreur: z.ZodError): Record<string, string> {
  const messages: Record<string, string> = {};
  for (const probleme of erreur.issues) {
    const champ = String(probleme.path[0] ?? "");
    if (champ && !messages[champ]) messages[champ] = probleme.message;
  }
  return messages;
}

// ───────────────────────── État d'un compte ─────────────────────────

export const ETATS_COMPTE = [
  "actif",
  "invitation",
  "invitation_expiree",
  "invitation_non_partie",
  "bloque",
  "desactive",
] as const;
export type EtatCompte = (typeof ETATS_COMPTE)[number];

export const LIBELLES_ETAT_COMPTE: Record<EtatCompte, string> = {
  actif: "Actif",
  invitation: "Invitation envoyée",
  invitation_expiree: "Invitation expirée",
  invitation_non_partie: "E-mail non parti",
  bloque: "Bloqué",
  desactive: "Désactivé",
};

/**
 * Un seul état affiché par compte, du plus important au moins important :
 * désactivé, bloqué, invitation (e-mail non parti, expirée ou non), actif.
 */
export function etatCompte(
  compte: Pick<CompteVue, "actif" | "bloque" | "invitationEnAttente"> &
    Partial<Pick<CompteEquipe, "invitationExpiree" | "invitationNonPartie">>,
): EtatCompte {
  if (!compte.actif) return "desactive";
  if (compte.bloque) return "bloque";
  if (compte.invitationEnAttente) {
    if (compte.invitationNonPartie) return "invitation_non_partie";
    return compte.invitationExpiree ? "invitation_expiree" : "invitation";
  }
  return "actif";
}

// ───────────────────────── Dernier administrateur ─────────────────────────

/**
 * Peut-on retirer ses droits d'administrateur à un compte (le désactiver ou
 * le passer collaborateur) ? Jamais s'il est le dernier administrateur actif.
 */
export function resteUnAdministrateur(
  cible: { role: string; actif: boolean },
  autresAdminsActifs: number,
): boolean {
  if (cible.role !== "ADMIN" || !cible.actif) return true;
  return autresAdminsActifs >= 1;
}

// ───────────────────────── Journal d'activité ─────────────────────────

/**
 * Codes écrits dans `AuditLog.action` par ce module, avec leur libellé pour
 * le journal d'activité des réglages.
 */
export const LIBELLES_AUDIT_COMPTES = {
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
  "connexion.lien_envoye": "Lien de connexion envoyé",
  "connexion.lien_limite": "Demande de lien refusée : trop de demandes",
  "connexion.lien_ignore": "Demande de lien sans suite",
} as const satisfies Record<string, string>;

export type ActionAuditCompte = keyof typeof LIBELLES_AUDIT_COMPTES;
