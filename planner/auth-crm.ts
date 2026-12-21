/**
 * Connexion unique : le Planner recopié dans le CRM ne gère plus de session à
 * lui. `auth()` remplace celle de next-auth du Planner (importée par
 * planner/lib/session.ts) : elle lit la session du CRM (y compris « Voir en
 * tant que » d'un admin) et retrouve le compte du Planner qui porte la même
 * adresse e-mail. Sans compte Planner actif, personne : la page renvoie vers
 * /planner/crm-sans-acces.
 *
 * Vue complète d'un collaborateur (l'œil, app/(app)/planner/crm-voir-comme.ts) :
 * le CRM l'endosse, mais ici on garde la session de l'administrateur et c'est
 * l'aperçu du Planner qui montre le collaborateur, en lecture seule.
 *
 * Écrit à la main : jamais écrasé par scripts/sync-planner.mjs.
 */
import { cache } from "react";
import { cookies } from "next/headers";

import { APERCU_PLANNER } from "@/lib/apercu-cookies";
import { getRealSessionUser, getSessionUser } from "@/lib/session";
import { prisma } from "@planner/lib/db";

export const auth = cache(async (): Promise<{ user: { id: string } } | null> => {
  const reel = await getRealSessionUser();
  const enApercu = reel?.role === "ADMIN" && Boolean((await cookies()).get(APERCU_PLANNER)?.value);
  const crm = enApercu ? reel : await getSessionUser();
  if (!crm?.email) return null;
  const compte = await prisma.user.findFirst({
    where: { email: { equals: crm.email.trim(), mode: "insensitive" }, actif: true },
    select: { id: true, role: true },
  });
  // Un contact client du Planner n'entre pas dans l'interface de l'équipe du CRM.
  if (!compte || compte.role === "CLIENT") return null;
  return { user: { id: compte.id } };
});
