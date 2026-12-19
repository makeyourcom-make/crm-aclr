"use server";

/**
 * Boîte « Demandes clients » (équipe). Le statut d'une demande suit sa tâche
 * de production : on change donc la tâche. Rien n'est envoyé au client par
 * e-mail ici : il voit la réponse dans son espace.
 */
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";
import { creerTacheDemande, type TypeDemande } from "@/lib/demandes";
import { requireUser } from "@/lib/session";

type Result = { ok: boolean; error?: string };

async function autorise(demandeId: string) {
  const user = await requireUser();
  const d = await prisma.clientDemande.findUnique({
    where: { id: demandeId },
    select: {
      id: true,
      type: true,
      message: true,
      prospectId: true,
      planningTacheId: true,
      prospect: { select: { assigneAId: true } },
    },
  });
  if (!d) return null;
  if (user.role !== "ADMIN" && d.prospect.assigneAId !== user.id) return null;
  return d;
}

function rafraichir() {
  revalidatePath("/demandes");
  revalidatePath("/dossiers/planning");
  revalidatePath("/espace-client/demandes");
}

export async function repondreDemande(
  id: string,
  reponse: string,
): Promise<Result> {
  const d = await autorise(id);
  if (!d) return { ok: false, error: "Accès refusé." };
  const texte = (reponse ?? "").trim().slice(0, 4000);
  await prisma.clientDemande.update({
    where: { id },
    data: { reponse: texte || null },
  });
  rafraichir();
  return { ok: true };
}

const VERS_TACHE = {
  RECUE: "A_FAIRE",
  EN_COURS: "EN_COURS",
  TERMINEE: "FAIT",
  CLOTUREE: "ABANDONNEE",
} as const;

export async function changerStatutDemande(
  id: string,
  statut: keyof typeof VERS_TACHE,
): Promise<Result> {
  if (!(statut in VERS_TACHE)) return { ok: false, error: "Statut inconnu." };
  const d = await autorise(id);
  if (!d) return { ok: false, error: "Accès refusé." };
  let tacheId = d.planningTacheId;
  if (!tacheId) {
    tacheId = await creerTacheDemande({
      id: d.id,
      prospectId: d.prospectId,
      type: d.type as TypeDemande,
      message: d.message,
    }).catch(() => null);
  }
  const maintenant = new Date();
  if (tacheId) {
    const st = VERS_TACHE[statut];
    await prisma.planningTache.update({
      where: { id: tacheId },
      data: { statut: st, faitLe: st === "FAIT" ? maintenant : null },
    });
  }
  await prisma.clientDemande.update({
    where: { id },
    data: { statut, termineeLe: statut === "TERMINEE" ? maintenant : null },
  });
  rafraichir();
  return { ok: true };
}
