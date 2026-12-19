/**
 * Aperçu « Voir comme » (contrat, section 21) : l'administrateur regarde le
 * Planner comme un collaborateur ou un contact client, pour voir ce qu'il voit.
 *
 *   ouvrirApercu(acteur, userId)  → le compte à regarder, après contrôle
 *
 * Ce fichier ne fait que décider si l'aperçu est permis, et l'écrire au
 * journal d'activité. Le témoin et la lecture seule sont dans lib/session.ts.
 */
import type { Role } from "@myc/planner-prisma";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estAdmin, type Acteur } from "@planner/lib/permissions";

export interface CompteRegarde {
  id: string;
  nom: string;
  role: Exclude<Role, "ADMIN">;
}

/**
 * Vérifie que `acteur` peut regarder le Planner comme le compte `userId` et
 * l'inscrit au journal. Administrateur uniquement ; jamais soi-même, jamais un
 * autre administrateur (il voit la même chose), jamais un compte désactivé
 * (il ne peut pas se connecter : il n'y a rien à regarder).
 */
export async function ouvrirApercu(acteur: Acteur, userId: string): Promise<CompteRegarde> {
  if (acteur.type !== "utilisateur" || !estAdmin(acteur)) {
    throw new ErreurAcces("interdit", "Regarder le Planner comme quelqu'un d'autre est réservé à l'administrateur.");
  }
  if (userId === acteur.id) {
    throw new ErreurMetier("C'est ton propre compte : tu vois déjà le Planner comme toi.");
  }
  const compte = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, nom: true, role: true, actif: true },
  });
  if (!compte) throw new ErreurAcces("introuvable", "Ce compte est introuvable. Recharge la page.");
  if (compte.role === "ADMIN") {
    throw new ErreurMetier("Un administrateur voit tout, comme toi : il n'y a rien de différent à regarder.");
  }
  if (!compte.actif) {
    throw new ErreurMetier("Ce compte est désactivé : il ne peut pas se connecter. Réactive-le pour voir ce qu'il verrait.");
  }

  await audit("apercu.ouvert", {
    userId: acteur.id,
    entite: "User",
    entiteId: compte.id,
    metadata: { role: compte.role },
  });
  return { id: compte.id, nom: compte.nom, role: compte.role };
}
