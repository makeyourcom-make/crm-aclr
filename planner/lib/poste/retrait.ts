/**
 * « Annuler » une vidéo déjà programmée chez TikTok (contrat, section 49).
 *
 *   annuler ─► travail du poste (supprime la vidéo programmée chez TikTok) ─► annulation refaite toute seule
 *      └─ poste éteint, fenêtre déconnectée ou suppression ratée ─► à la main, comme avant (section 37)
 *
 * La fenêtre ne supprime qu'une vidéo encore programmée, au même texte et à la même heure.
 */
import { Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { RetraitEnCours } from "@planner/lib/erreurs";
import type { Acteur, ActeurUtilisateur } from "@planner/lib/permissions";
import { etatPoste, VERSION_POSTE_TRAVAUX } from "@planner/lib/poste";
import { chargeDe, FORMAT_CONFIRMER } from "@planner/lib/poste/avance";
import { CODE_PROGRAMME_RESEAU, CODE_RETRAIT_DEMANDE, CODE_RETRAIT_ECHOUE } from "@planner/lib/poste/codes";

const MINUTE = 60_000;
/** Trop près de l'heure prévue : la vidéo pourrait sortir pendant le retrait. */
const MARGE_MINUTES = 5;
/** Un retrait que le poste n'a pas pris au bout de ce temps est abandonné : la personne le fait à la main. */
const ATTENTE_MAX_MINUTES = 10;

const EN_COURS =
  "La fenêtre supprime la vidéo programmée chez TikTok. La publication s'annulera toute seule dans une minute ou deux.";

/**
 * Avant d'annuler : demande à la fenêtre de retirer les vidéos déjà programmées chez TikTok.
 * Lève `RetraitEnCours` tant que c'est en route ; ne fait rien quand il n'y a rien à retirer ainsi.
 */
export async function demanderRetraitTiktok(acteur: Acteur, publicationId: string, maintenant: Date = new Date()): Promise<void> {
  if (acteur.type !== "utilisateur") return;
  const cibles = await prisma.cible.findMany({
    where: { publicationId, statut: "ENVOYE", idExterne: { not: null }, canal: { reseau: "TIKTOK" } },
    select: { id: true, idExterne: true, fournisseur: true, canal: { select: { fournisseur: true, session: { select: { statut: true } } } } },
  });
  let enRoute = false;
  for (const cible of cibles) {
    if ((cible.fournisseur ?? cible.canal.fournisseur) !== "NAVIGATEUR") continue;
    const parent = await prisma.travailPoste.findUnique({ where: { id: cible.idExterne! } });
    if (!parent || parent.statut !== "EN_ATTENTE") continue;
    const charge = chargeDe(parent);
    if (charge.format !== FORMAT_CONFIRMER || charge.retireLe) continue;

    const id = `retrait-${parent.id}`;
    const deja = await prisma.travailPoste.findUnique({ where: { id }, select: { statut: true, createdAt: true } });
    if (deja?.statut === "EN_COURS") {
      enRoute = true;
      continue;
    }
    if (deja?.statut === "EN_ATTENTE") {
      if (maintenant.getTime() - deja.createdAt.getTime() < ATTENTE_MAX_MINUTES * MINUTE) {
        enRoute = true;
        continue;
      }
      const abandonne = await prisma.travailPoste.updateMany({ where: { id, statut: "EN_ATTENTE" }, data: { statut: "ANNULE", termineLe: maintenant } });
      if (abandonne.count === 0) enRoute = true;
      else await marquer(cible.id, CODE_RETRAIT_ECHOUE);
      continue;
    }
    // Déjà tenté une fois : la suite se fait à la main.
    if (deja) continue;

    const poste = await etatPoste(maintenant);
    const prevue = typeof charge.heurePrevue === "string" ? Date.parse(charge.heurePrevue) : 0;
    if (!poste.enLigne || Number.parseInt(poste.version ?? "0", 10) < VERSION_POSTE_TRAVAUX) continue;
    if (cible.canal.session?.statut !== "CONNECTE" || prevue - maintenant.getTime() < MARGE_MINUTES * MINUTE) continue;

    await prisma.travailPoste.createMany({
      data: [
        {
          id,
          type: "SUIVRE_ACTIVITE",
          sessionId: parent.sessionId,
          aBlanc: false,
          createdAt: maintenant,
          charge: {
            mode: "programmees",
            supprimer: true,
            compte: charge.compte,
            texte: charge.texte,
            prevue: charge.heurePrevue,
            travailId: parent.id,
            cibleId: cible.id,
            publicationId,
            parId: acteur.id,
          } as unknown as Prisma.InputJsonValue,
        },
      ],
      skipDuplicates: true,
    });
    await marquer(cible.id, CODE_RETRAIT_DEMANDE);
    enRoute = true;
  }
  if (enRoute) throw new RetraitEnCours(EN_COURS);
}

/** Le code affiché sur le canal ; jamais posé sur une cible qui n'attend plus TikTok. */
async function marquer(cibleId: string, code: string): Promise<void> {
  await prisma.cible.updateMany({
    where: { id: cibleId, statut: "ENVOYE", erreurCode: { in: [CODE_PROGRAMME_RESEAU, CODE_RETRAIT_DEMANDE, CODE_RETRAIT_ECHOUE] } },
    data: { erreurCode: code },
  });
}

/** Le poste a répondu : vidéo supprimée, l'annulation demandée est refaite au nom de la même personne. */
export async function integrerRetrait(travailId: string, maintenant: Date = new Date()): Promise<void> {
  if (!travailId.startsWith("retrait-")) return;
  const travail = await prisma.travailPoste.findUnique({ where: { id: travailId }, select: { issue: true, charge: true } });
  if (!travail) return;
  const lue = chargeDe(travail) as { travailId?: string; cibleId?: string; publicationId?: string; parId?: string };
  if (!lue.travailId || !lue.cibleId || !lue.publicationId || !lue.parId) return;
  if (travail.issue !== "fait") return marquer(lue.cibleId, CODE_RETRAIT_ECHOUE);

  const parent = await prisma.travailPoste.findUnique({ where: { id: lue.travailId }, select: { charge: true } });
  if (!parent) return;
  await prisma.travailPoste.updateMany({
    where: { id: lue.travailId, statut: "EN_ATTENTE" },
    data: { charge: { ...chargeDe(parent), retireLe: maintenant.toISOString() } as unknown as Prisma.InputJsonValue },
  });
  const auteur = await prisma.user.findUnique({ where: { id: lue.parId }, select: { id: true, nom: true, role: true, toutesLesMarques: true, actif: true } });
  if (!auteur?.actif) return;
  const membre: ActeurUtilisateur = { type: "utilisateur", id: auteur.id, nom: auteur.nom, role: auteur.role, toutesLesMarques: auteur.toutesLesMarques };
  // Chargé à la demande : le workflow importe lui-même ce fichier.
  const { annuler } = await import("@planner/lib/publications/workflow");
  try {
    await annuler(membre, lue.publicationId);
  } catch (erreur) {
    // Une autre vidéo TikTok de la même publication est encore en cours de retrait : son résultat finira l'annulation.
    if (erreur instanceof RetraitEnCours) return;
    console.error("[poste] vidéo retirée chez TikTok, annulation à refaire", erreur);
    await marquer(lue.cibleId, CODE_RETRAIT_ECHOUE);
  }
}
