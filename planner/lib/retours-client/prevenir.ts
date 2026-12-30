/**
 * Un seul e-mail par retour (contrat, section 40) : celui de la correction
 * préparée par Claude, qui passe chaque heure de 8 h 15 à 21 h 15. Si la publication sort avant,
 * ou si la correction n'est pas venue, l'équipe reçoit le retour tel quel, pour
 * qu'un client ne reste jamais sans suite.
 *
 * Appelé quand le client écrit, puis chaque minute par /api/cron/tick.
 */
import { ajouterJoursLocal, localVersUtc, utcVersLocal } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { notifierRetourClient } from "@planner/lib/notifications";
import { contenuVerrouille } from "@planner/lib/publications/etat";
import { changerRetour, lireRetours } from "@planner/lib/retours-client/etat";

const HEURE = 60 * 60_000;
/** Heures de passage de la tâche programmée qui prépare les corrections. Les changer ici ne change pas la tâche, et inversement. */
const PASSAGES = Array.from({ length: 14 }, (_, i) => `${String(8 + i).padStart(2, "0")}:15`);
const FUSEAU_PASSAGES = "Europe/Zurich";

/** Le moment où la correction devrait être prête : une heure après le premier passage qui suit le message. */
export function correctionAttendueLe(message: Date): Date {
  const jour = utcVersLocal(message, FUSEAU_PASSAGES).slice(0, 10);
  const passages = [0, 1].flatMap((j) =>
    PASSAGES.map((h) => localVersUtc(ajouterJoursLocal(`${jour}T${h}`, j), FUSEAU_PASSAGES)),
  );
  return new Date(passages.find((p) => p > message)!.getTime() + HEURE);
}

/** Envoie les retours qui ne peuvent plus attendre ; renvoie leur nombre. */
export async function prevenirRetours(publicationIds?: readonly string[], maintenant: Date = new Date()): Promise<number> {
  const enAttente = [...(await lireRetours(publicationIds))].filter(([, r]) => r.ouvert && !r.prevenuLe && !r.proposition);
  if (enAttente.length === 0) return 0;
  const publications = await prisma.publication.findMany({
    where: { id: { in: enAttente.map(([id]) => id) } },
    select: { id: true, statut: true, validation: true, dateProgrammee: true, cibles: true },
  });

  let envoyes = 0;
  for (const [id, retour] of enAttente) {
    const p = publications.find((x) => x.id === id);
    if (!p) continue;
    const corrigeable = (p.statut === "BROUILLON" || p.statut === "PROGRAMME") && !contenuVerrouille(p.cibles);
    const attendue = correctionAttendueLe(new Date(retour.dernier.le));
    // Il faut encore une heure à une personne pour valider avant la sortie.
    // Arrêtée par le retour, elle ne sort pas : rien ne presse.
    const sortAvant = p.validation !== "MODIFS_DEMANDEES" && p.dateProgrammee !== null && p.dateProgrammee.getTime() < attendue.getTime() + HEURE;
    if (corrigeable && !sortAvant && maintenant < attendue) continue;

    // Réservé d'abord : deux passages en même temps n'envoient pas deux e-mails.
    let aMoi = false;
    await prisma.$transaction((tx) =>
      changerRetour(tx, id, (r) => {
        aMoi = r !== null && r.ouvert && !r.prevenuLe && !r.proposition && r.dernier.le === retour.dernier.le;
        return aMoi ? { ...r!, prevenuLe: maintenant.toISOString() } : null;
      }),
    );
    if (!aMoi) continue;
    await notifierRetourClient(id, { demandeur: retour.dernier.auteurNom, message: retour.dernier.texte });
    envoyes += 1;
  }
  return envoyes;
}
