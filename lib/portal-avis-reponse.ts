/**
 * L'équipe a répondu, ou posé une question, sur une publication : e-mail à la personne qui a
 * écrit, si elle a son espace client. Appelé par planner/lib/notifications.ts (retouche de
 * scripts/sync-planner.mjs). Ne lève jamais : la réponse est déjà dans son espace.
 */
import { prisma } from "@/lib/db";
import { appBaseUrl } from "@/lib/google-calendar";
import { sendMail } from "@/lib/mailer";
import { entreprisesDuGroupe } from "@/lib/portal-groupe";
import { mailReponse } from "@/lib/portal-invitation";
import { cheminAvecConnexion } from "@/lib/portal-suite";
import { prisma as production } from "@planner/lib/db";

const memeNom = (a: string | null, b: string) => (a ?? "").replace(/\s+/g, " ").trim().toLowerCase() === b.trim().toLowerCase();

export async function prevenirEspaceClient(publicationId: string, marqueId: string, auteurs: string[], message: string): Promise<number> {
  try {
    const marque = await production.marque.findUnique({ where: { id: marqueId }, select: { nom: true, crmProspectId: true } });
    if (!marque?.crmProspectId || auteurs.length === 0) return 0;
    const entreprises = await entreprisesDuGroupe(marque.crmProspectId);
    const acces = await prisma.clientAccount.findMany({
      where: { prospectId: { in: entreprises.map((e) => e.id) }, isActive: true, passwordHash: { not: null } },
      select: { nom: true, email: true, marqueIds: true, prospect: { select: { contactPrenom: true, contactNom: true } } },
    });
    let envoyes = 0;
    for (const a of acces) {
      // Le nom qui signe ses messages dans l'espace client (lib/portal-session.ts).
      const nom = a.nom ?? [a.prospect.contactPrenom, a.prospect.contactNom].filter(Boolean).join(" ");
      if ((a.marqueIds.length > 0 && !a.marqueIds.includes(marqueId)) || !auteurs.some((x) => memeNom(nom, x))) continue;
      const mail = mailReponse(marque.nom, message, `${appBaseUrl()}${cheminAvecConnexion("/espace-client/publications")}`);
      const res = await sendMail({ from: "contact@makeyourcom.ch", fromName: "MakeYourCom", to: a.email, ...mail });
      if (res.ok) envoyes += 1;
      else console.error("[espace client : réponse]", publicationId, res.error);
    }
    return envoyes;
  } catch (erreur) {
    console.error("[espace client : réponse]", erreur);
    return 0;
  }
}
