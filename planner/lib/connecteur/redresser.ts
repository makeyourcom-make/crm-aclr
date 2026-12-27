/**
 * Un identifiant de client mal recopié par un robot est redressé ici (contrat, section 91).
 *
 * Deux matins de suite, le robot de Media Geek a mélangé la fin de l'identifiant du client
 * avec celle d'un de ses comptes : rien n'était trouvé, aucune vidéo préparée. Le début d'un
 * identifiant (instant de création + compteur) est propre à chaque client : il suffit.
 *
 * Aucun droit n'est donné ici : l'outil vérifie ensuite l'accès au client redressé, comme toujours.
 */
import { prisma } from "@planner/lib/db";

/** « c », huit caractères d'horloge, quatre de compteur. */
const DEBUT_UNIQUE = 13;
const IDENTIFIANT = /^c[a-z0-9]{19,31}$/;

/** L'identifiant du client visé, ou celui reçu s'il est juste ou si rien ne permet de trancher. */
export async function redresserMarque(recu: string): Promise<string> {
  if (!IDENTIFIANT.test(recu)) return recu;
  if (await prisma.marque.findUnique({ where: { id: recu }, select: { id: true } })) return recu;
  // L'identifiant d'un compte donné à la place de celui du client.
  const canal = await prisma.canal.findUnique({ where: { id: recu }, select: { marqueId: true } });
  if (canal) return canal.marqueId;
  const proches = await prisma.marque.findMany({
    where: { id: { startsWith: recu.slice(0, DEBUT_UNIQUE) } },
    select: { id: true },
    take: 2,
  });
  return proches.length === 1 ? proches[0].id : recu;
}

/** La saisie d'un outil, avec son `marqueId` redressé s'il y en a un. */
export async function redresserSaisie<T>(saisie: T): Promise<T> {
  const marqueId = (saisie as { marqueId?: unknown } | null | undefined)?.marqueId;
  if (typeof marqueId !== "string") return saisie;
  const juste = await redresserMarque(marqueId);
  if (juste === marqueId) return saisie;
  console.warn(`[connecteur] identifiant de client redressé : ${marqueId} → ${juste}`);
  return { ...saisie, marqueId: juste };
}
