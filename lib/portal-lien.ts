/**
 * Ce que les e-mails doivent savoir de l'espace client.
 *
 * `lienEspacePortail` : où envoyer un contact du client depuis un e-mail de la Production : dans son
 * espace client quand il en a un, sinon null (il garde l'ancien écran de
 * validation). Appelé par planner/lib/notifications.ts (retouche de
 * scripts/sync-planner.mjs).
 *
 * `contenuInvitation` : ce que ce client trouvera vraiment dans son espace.
 */
import { prisma } from "@/lib/db";
import { appBaseUrl } from "@/lib/google-calendar";
import { aUnBlog } from "@/lib/portal-blog";
import { entreprisesDuGroupe } from "@/lib/portal-groupe";
import { limiterAuxMarques } from "@/lib/portal-groupe-regles";
import type { DonneesInvitation } from "@/lib/portal-invitation";
import { marquesDuClient } from "@/lib/portal-statistiques";
import { cheminAvecConnexion } from "@/lib/portal-suite";
import { prisma as production } from "@planner/lib/db";

export async function lienEspacePortail(marqueId: string, email: string, publicationIds: string[]): Promise<string | null> {
  try {
    const marque = await production.marque.findUnique({ where: { id: marqueId }, select: { crmProspectId: true } });
    if (!marque?.crmProspectId) return null;
    const entreprises = await entreprisesDuGroupe(marque.crmProspectId);
    const acces = await prisma.clientAccount.findFirst({
      where: { prospectId: { in: entreprises.map((e) => e.id) }, isActive: true, email: { equals: email.trim(), mode: "insensitive" } },
      select: { marqueIds: true },
    });
    // Cette personne ne voit pas ce compte dans son espace : le lien n'y mènerait à rien.
    if (!acces || (acces.marqueIds.length > 0 && !acces.marqueIds.includes(marqueId))) return null;
    // Un seul article : droit à sa lecture. Sinon, la liste de ce qui attend son avis.
    const article =
      publicationIds.length === 1
        ? await production.cible.findFirst({ where: { publicationId: publicationIds[0], format: "ARTICLE" }, select: { id: true } })
        : null;
    return `${appBaseUrl()}${cheminAvecConnexion(article ? `/espace-client/blog/${publicationIds[0]}` : "/espace-client/publications")}`;
  } catch (erreur) {
    console.error("[lien espace client]", erreur);
    return null;
  }
}

export async function contenuInvitation(prospectId: string, marqueIds: string[]): Promise<Omit<DonneesInvitation, "url">> {
  const entreprises = limiterAuxMarques(await entreprisesDuGroupe(prospectId), marqueIds);
  const ids = (await marquesDuClient(entreprises)).map((m) => m.id);
  const [canaux, marques, blog, publicite] = await Promise.all([
    production.canal.findMany({ where: { marqueId: { in: ids }, actif: true }, select: { reseau: true } }),
    production.marque.findMany({ where: { id: { in: ids } }, select: { validationRequise: true, validationTaciteHeures: true } }),
    aUnBlog(entreprises),
    prisma.planningLigne.count({ where: { prospectId: { in: entreprises.map((e) => e.id) }, service: "ADS", actif: true } }),
  ]);
  const validantes = marques.filter((m) => m.validationRequise);
  // Des règles différentes d'une société à l'autre : on n'annonce pas de mise en ligne automatique.
  const delais = new Set(validantes.map((m) => m.validationTaciteHeures));
  return {
    societes: entreprises.map((e) => e.nom),
    site: canaux.some((c) => c.reseau === "SITE_WEB"),
    ficheGoogle: canaux.some((c) => c.reseau === "GBP"),
    reseaux: canaux.some((c) => !["SITE_WEB", "GBP"].includes(c.reseau)),
    blog,
    publicite: publicite > 0,
    valide: validantes.length > 0 && validantes.length === marques.length,
    accordAutomatique: delais.size === 1 ? ([...delais][0] ?? null) : null,
  };
}
