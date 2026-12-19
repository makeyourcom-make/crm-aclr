/**
 * Calendrier marketing (contrat, section 66). Les dates intégrées sont dans
 * `dates.ts` ; celles que l'équipe ajoute vivent dans `Reglage`
 * (`calendrier-marketing`), sans changer le schéma. Équipe seulement.
 */
import { randomBytes } from "node:crypto";

import type { Prisma } from "@myc/planner-prisma";

import type { Pays } from "@planner/lib/calendrier-marketing/dates";
import { AJOUTS_MAX, datesEntre, paysDuFuseau, SchemaAjouts, SchemaSaisieAjout, type Ajout, type DateMarketing } from "@planner/lib/calendrier-marketing/regles";
import { audit } from "@planner/lib/audit";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estEquipe, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

export const CLE_CALENDRIER = "calendrier-marketing";

function exigerEquipe(acteur: Acteur): ActeurUtilisateur {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Le calendrier marketing est réservé à l'équipe.");
  return acteur as ActeurUtilisateur;
}

const lireValeur = (valeur: string | undefined): Ajout[] => (valeur ? SchemaAjouts.parse(JSON.parse(valeur)).dates : []);

async function lireAjouts(): Promise<Ajout[]> {
  return lireValeur((await prisma.reglage.findUnique({ where: { cle: CLE_CALENDRIER }, select: { valeur: true } }))?.valeur);
}

async function changer(membre: ActeurUtilisateur, suite: (avant: Ajout[]) => Ajout[]): Promise<void> {
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${CLE_CALENDRIER}))`;
    const avant = lireValeur((await tx.reglage.findUnique({ where: { cle: CLE_CALENDRIER }, select: { valeur: true } }))?.valeur);
    const valeur = JSON.stringify(SchemaAjouts.parse({ dates: suite(avant) }));
    await tx.reglage.upsert({ where: { cle: CLE_CALENDRIER }, create: { cle: CLE_CALENDRIER, valeur, majParId: membre.id }, update: { valeur, majParId: membre.id } });
  });
}

/**
 * Les dates à venir. `marqueId` donné : les dates internationales et celles du
 * pays du client (d'après son fuseau). `pays` donné : celles de ces pays.
 */
export async function calendrierMarketing(
  acteur: Acteur,
  options: { jours?: number; depuis?: string; marqueId?: string; pays?: readonly Pays[] } = {},
  maintenant: Date = new Date(),
): Promise<{ depuis: string; jours: number; pays: Pays[]; dates: DateMarketing[] }> {
  exigerEquipe(acteur);
  let pays = [...(options.pays ?? [])];
  if (options.marqueId) {
    const marque = await exigerAccesMarque(acteur, options.marqueId, "lecture");
    pays = [paysDuFuseau(marque.fuseau)];
  }
  const depuis = options.depuis && /^\d{4}-\d{2}-\d{2}$/.test(options.depuis) ? options.depuis : cleDuJour(maintenant);
  const jours = Math.min(Math.max(Math.trunc(options.jours ?? 365), 1), 366);
  return { depuis, jours, pays, dates: datesEntre(depuis, jours, pays, await lireAjouts()) };
}

export async function ajouterDateMarketing(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<Ajout> {
  const membre = exigerEquipe(acteur);
  const lu = SchemaSaisieAjout.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  const s = lu.data;
  const ajout: Ajout = {
    id: randomBytes(6).toString("hex"),
    quand: s.chaqueAnnee ? s.date.slice(5) : s.date,
    nom: s.nom,
    pays: s.pays,
    type: s.type,
    lieu: s.lieu || null,
    note: s.note || null,
    ajoutePar: membre.nom,
    ajouteLe: maintenant.toISOString(),
  };
  await changer(membre, (avant) => {
    if (avant.length >= AJOUTS_MAX) throw new ErreurMetier(`${AJOUTS_MAX} dates ajoutées au plus.`);
    if (avant.some((a) => a.quand === ajout.quand && a.nom.toLowerCase() === ajout.nom.toLowerCase())) throw new ErreurMetier("Cette date existe déjà.");
    return [...avant, ajout];
  });
  await audit("calendrier_marketing.ajout", { userId: membre.id, entite: "Reglage", entiteId: CLE_CALENDRIER });
  return ajout;
}

export async function retirerDateMarketing(acteur: Acteur, ajoutId: string): Promise<void> {
  const membre = exigerEquipe(acteur);
  await changer(membre, (avant) => {
    if (!avant.some((a) => a.id === ajoutId)) throw new ErreurMetier("Cette date n'existe plus.");
    return avant.filter((a) => a.id !== ajoutId);
  });
}
