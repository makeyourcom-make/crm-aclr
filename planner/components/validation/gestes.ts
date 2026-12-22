/**
 * Les quatre gestes de validation, communs à /espace (session) et à
 * /p/[jeton] (lien de partage). Côté serveur uniquement.
 *
 * Chaque geste reçoit un acteur DÉJÀ résolu côté serveur par l'action qui
 * l'appelle (session ou jeton du lien), valide la forme de la saisie, appelle
 * le workflow, qui revérifie l'accès et le droit, et traduit l'erreur en
 * phrase affichable. Rien d'autre : les règles vivent dans
 * lib/publications/workflow.ts.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import type {
  ResultatCommentaire,
  ResultatToutApprouver,
  ResultatValidation,
} from "@planner/components/validation/types";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { preparerExemple, type EnvoiExemple } from "@planner/lib/exemples";
import { estEquipe, type Acteur } from "@planner/lib/permissions";
import { publicationParId } from "@planner/lib/publications/requetes";
import { COMMENTAIRE_MAX } from "@planner/lib/publications/schemas";
import { ajouterCommentaire, approuver, demanderModifications } from "@planner/lib/publications/workflow";

const identifiant = z.string().trim().min(1).max(80);
const SaisieId = z.object({ id: identifiant });
const SaisieTexte = z.object({ id: identifiant, texte: z.string().max(COMMENTAIRE_MAX * 2) });
const SaisieIds = z.object({ ids: z.array(identifiant).min(1).max(200) });

const INTROUVABLE = "Cette publication est introuvable. Rechargez la page, puis réessayez.";
export const MESSAGE_MODIFICATION_VIDE =
  "Dites ce qu'il faut changer : l'agence en a besoin pour corriger la publication.";
export const MESSAGE_COMMENTAIRE_VIDE = "Écrivez votre commentaire avant de l'envoyer.";
const MESSAGE_TROP_LONG = "Ce texte est trop long : 5 000 caractères au plus.";

function journaliser(geste: string, erreur: unknown): void {
  if (!(erreur instanceof ErreurMetier)) console.error(`[validation.${geste}]`, erreur);
}

/** Texte saisi, rogné, ou le message à afficher s'il ne convient pas. */
function lireTexte(texte: string, messageVide: string): { texte: string } | { erreur: string } {
  const propre = texte.trim();
  if (propre === "") return { erreur: messageVide };
  if (propre.length > COMMENTAIRE_MAX) return { erreur: MESSAGE_TROP_LONG };
  return { texte: propre };
}

/** Les écrans qui montrent ces publications, côté client comme côté équipe. */
function revalider(): void {
  revalidatePath("/planner/espace");
  revalidatePath("/planner/espace/[marqueId]", "page");
  revalidatePath("/p/[jeton]", "page");
  revalidatePath("/planner");
  revalidatePath("/planner/calendrier");
  revalidatePath("/planner/publications");
  revalidatePath("/planner/publications/[id]", "page");
}

/**
 * Un membre de l'équipe regarde l'espace d'un client : il ne valide pas à sa
 * place d'ici (son accord serait enregistré comme celui du client).
 */
export function refusSiEquipe(acteur: Acteur): { ok: false; erreur: string } | null {
  return estEquipe(acteur)
    ? {
        ok: false,
        erreur:
          "Cet aperçu montre ce que voit le client : rien ne peut y être validé. Pour enregistrer son accord, ouvrez la publication dans l'interface de l'équipe.",
      }
    : null;
}

export async function gesteApprouver(acteur: Acteur, saisie: unknown): Promise<ResultatValidation> {
  const lu = SaisieId.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  try {
    const publication = await approuver(acteur, lu.data.id);
    revalider();
    return { ok: true, id: publication.id };
  } catch (erreur) {
    journaliser("approuver", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function gesteDemanderModification(
  acteur: Acteur,
  saisie: unknown,
): Promise<ResultatValidation> {
  const lu = SaisieTexte.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  const texte = lireTexte(lu.data.texte, MESSAGE_MODIFICATION_VIDE);
  if ("erreur" in texte) return { ok: false, erreur: texte.erreur };
  try {
    const publication = await demanderModifications(acteur, lu.data.id, texte.texte);
    revalider();
    return { ok: true, id: publication.id };
  } catch (erreur) {
    journaliser("demanderModification", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function gesteCommenter(acteur: Acteur, saisie: unknown): Promise<ResultatCommentaire> {
  const lu = SaisieTexte.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  const texte = lireTexte(lu.data.texte, MESSAGE_COMMENTAIRE_VIDE);
  if ("erreur" in texte) return { ok: false, erreur: texte.erreur };
  try {
    // Jamais une note interne depuis ces écrans.
    const publication = await ajouterCommentaire(acteur, lu.data.id, texte.texte, false);
    const detail = await publicationParId(acteur, publication.id);
    revalider();
    return { ok: true, id: publication.id, commentaires: detail?.commentaires ?? [] };
  } catch (erreur) {
    journaliser("commenter", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** Le droit d'envoyer une image ou une vidéo d'exemple avec un message (section 80). */
export async function gestePreparerExemple(acteur: Acteur, saisie: unknown): Promise<ResultatAction<EnvoiExemple>> {
  const lu = z.object({ id: identifiant, type: z.string().max(80), taille: z.number() }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  try {
    return { ok: true, ...(await preparerExemple(acteur, { publicationId: lu.data.id, type: lu.data.type, taille: lu.data.taille })) };
  } catch (erreur) {
    journaliser("preparerExemple", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/**
 * Approuve une à une les publications que la personne avait sous les yeux.
 * Celles qui ont changé entre-temps sont laissées de côté et comptées.
 */
export async function gesteToutApprouver(
  acteur: Acteur,
  saisie: unknown,
): Promise<ResultatToutApprouver> {
  const lu = SaisieIds.safeParse(saisie);
  if (!lu.success) {
    return { ok: false, erreur: "Rien à approuver. Rechargez la page, puis réessayez." };
  }
  const ids = [...new Set(lu.data.ids)];
  const approuvees: string[] = [];
  let premiereErreur: unknown = null;
  for (const id of ids) {
    try {
      const publication = await approuver(acteur, id);
      approuvees.push(publication.id);
    } catch (erreur) {
      journaliser("toutApprouver", erreur);
      premiereErreur ??= erreur;
    }
  }
  revalider();
  if (approuvees.length === 0) return { ok: false, erreur: messageErreur(premiereErreur) };
  return { ok: true, approuvees, refusees: ids.length - approuvees.length };
}
