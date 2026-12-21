"use server";

/**
 * L'œil « Voir comme » de la rubrique Production, version CRM : la vue
 * COMPLÈTE de la personne, pas seulement le Planner.
 *
 *   contact client          → son espace client (contrat, publications, demandes,
 *                             statistiques, rapports, factures, coordonnées) ;
 *   membre avec compte CRM  → tout le CRM comme lui, Production comprise ;
 *   membre sans compte CRM  → le Planner seul : c'est tout ce qu'il a.
 *
 * L'espace client et la Production restent en lecture seule. Un seul aperçu à
 * la fois : en ouvrir un ferme les autres.
 *
 * Écrit pour le CRM : jamais écrasé par scripts/sync-planner.mjs (préfixe crm-).
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { APERCU_PLANNER, APERCU_PLANNER_RETOUR, APERCU_PLANNER_VISIBLE, effacerApercuPlanner } from "@/lib/apercu-cookies";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { clearPortalPreview, createPortalPreview } from "@/lib/portal-session";
import { getRealSessionUser, IMPERSONATE_COOKIE } from "@/lib/session";
import { ouvrirApercu } from "@planner/lib/comptes/apercu";
import { ACCUEIL_CLIENT, ACCUEIL_EQUIPE } from "@planner/lib/constants";
import { prisma as planner } from "@planner/lib/db";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { acteurCourant, DUREE_APERCU_SECONDES, messageSansSession } from "@planner/lib/session";

const Saisie = z.object({
  userId: z.string().trim().min(1).max(80),
  marqueId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).optional(),
});

/** L'entreprise du CRM reliée au client regardé ; sans client précis, la première de ce contact. */
async function entrepriseDuContact(userId: string, marqueId: string | undefined): Promise<string | null> {
  const marque = await planner.marque.findFirst({
    where: {
      ...(marqueId ? { id: marqueId } : {}),
      appartenances: { some: { userId } },
      crmProspectId: { not: null },
      archive: false,
    },
    orderBy: { nom: "asc" },
    select: { crmProspectId: true },
  });
  if (!marque?.crmProspectId) return null;
  const prospect = await prisma.prospect.findUnique({
    where: { id: marque.crmProspectId },
    select: { id: true },
  });
  return prospect?.id ?? null;
}

export async function voirComme(saisie: unknown): Promise<ResultatAction> {
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Les informations envoyées ne sont pas lisibles. Recharge la page et réessaie." };
  const { userId, marqueId } = lu.data;

  const [reel, acteur] = await Promise.all([getRealSessionUser(), acteurCourant()]);
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (!reel || reel.role !== "ADMIN") {
    return { ok: false, erreur: "Cette vue est réservée à l'administrateur." };
  }

  let arrivee: string;
  try {
    // Contrôles et journal du Planner : administrateur, compte actif, jamais un autre administrateur.
    const compte = await ouvrirApercu(acteur, userId);
    const temoins = await cookies();
    const options = {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: DUREE_APERCU_SECONDES,
    } as const;

    const prospectId = compte.role === "CLIENT" ? await entrepriseDuContact(compte.id, marqueId) : null;
    if (prospectId) {
      await effacerApercuPlanner();
      temoins.delete(IMPERSONATE_COOKIE);
      await createPortalPreview(prospectId, marqueId ? `/planner/clients/${marqueId}?onglet=reglages` : "/planner/equipe");
      arrivee = "/espace-client";
    } else {
      await clearPortalPreview();
      temoins.set(APERCU_PLANNER, compte.id, options);
      temoins.set(APERCU_PLANNER_VISIBLE, compte.id, { ...options, httpOnly: false });
      if (marqueId) temoins.set(APERCU_PLANNER_RETOUR, marqueId, options);
      else temoins.delete(APERCU_PLANNER_RETOUR);

      if (compte.role === "CLIENT") {
        // Client pas encore relié à une entreprise du CRM : il n'a que son espace Planner.
        temoins.delete(IMPERSONATE_COOKIE);
        arrivee = marqueId ? `${ACCUEIL_CLIENT}/${marqueId}` : ACCUEIL_CLIENT;
      } else {
        const { email } = await planner.user.findUniqueOrThrow({ where: { id: compte.id }, select: { email: true } });
        const membre = await prisma.user.findFirst({
          where: { email: { equals: email.trim(), mode: "insensitive" }, isActive: true, role: { not: "ADMIN" } },
          select: { id: true },
        });
        if (membre) {
          temoins.set(IMPERSONATE_COOKIE, membre.id, options);
          await audit("user.impersonate.start", { userId: reel.id, entity: "User", entityId: membre.id });
          arrivee = "/";
        } else {
          temoins.delete(IMPERSONATE_COOKIE);
          arrivee = ACCUEIL_EQUIPE;
        }
      }
    }
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[voirComme]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
  redirect(arrivee);
}
