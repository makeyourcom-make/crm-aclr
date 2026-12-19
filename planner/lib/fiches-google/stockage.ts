/**
 * Rapports des fiches Google gardés par le Planner, et client de chaque fiche
 * (contrat, section 34). Rangés dans `Reglage`, sans changer le schéma Prisma :
 *
 *   fiches_google:rapport:<debut>_<fin>  les chiffres de toutes les fiches sur ces jours
 *   fiches_google:liens                  fiche → client (null : fiche à ne pas suivre)
 *
 * Deux rapports ne se chevauchent jamais : les additionner compterait des jours
 * deux fois. Réservé aux administrateurs : un rapport couvre tous les clients.
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { lireRapport, MESURES_FICHE, proposerClient, type FicheRapport, type MesureFiche } from "@planner/lib/fiches-google/rapport";
import { estAdmin, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { JOURS_MAX_PERIODE, jourValide, libelleDates, nombreDeJours, type Periode } from "@planner/lib/statistiques/criteres";

const PREFIXE_RAPPORT = "fiches_google:rapport:";
const CLE_LIENS = "fiches_google:liens";

const Chiffre = z.number().int().min(0).nullable();
const SchemaFiche = z.object({
  cle: z.string().min(1),
  code: z.string().nullable(),
  nom: z.string().min(1),
  adresse: z.string().nullable(),
  chiffres: z.object(Object.fromEntries(MESURES_FICHE.map((m) => [m, Chiffre])) as Record<MesureFiche, typeof Chiffre>),
});
const SchemaRapport = z.object({ importeLe: z.string(), fiches: z.array(SchemaFiche) });
const SchemaLiens = z.record(z.string(), z.string().nullable());
export type LiensFiches = z.infer<typeof SchemaLiens>;

function exigerAdmin(acteur: Acteur): asserts acteur is ActeurUtilisateur {
  if (!estAdmin(acteur)) throw new ErreurAcces("interdit", "Le rapport des fiches Google est réservé aux administrateurs.");
}

function periodeDeCle(cle: string): Periode | null {
  const [debut, fin] = cle.slice(PREFIXE_RAPPORT.length).split("_");
  if (!debut || !fin || !jourValide(debut) || !jourValide(fin)) return null;
  return { debut, fin, nombre: nombreDeJours(debut, fin) };
}

/** Les périodes déjà importées, de la plus ancienne à la plus récente. */
export async function listerPeriodesRapports(): Promise<Periode[]> {
  const lignes = await prisma.reglage.findMany({ where: { cle: { startsWith: PREFIXE_RAPPORT } }, select: { cle: true }, orderBy: { cle: "asc" } });
  return lignes.map((l) => periodeDeCle(l.cle)).filter((p): p is Periode => p !== null);
}

const cleRapport = (p: { debut: string; fin: string }) => `${PREFIXE_RAPPORT}${p.debut}_${p.fin}`;

export async function lireRapports(periodes: readonly Periode[]): Promise<{ periode: Periode; fiches: FicheRapport[] }[]> {
  if (periodes.length === 0) return [];
  const lignes = await prisma.reglage.findMany({ where: { cle: { in: periodes.map(cleRapport) } }, select: { cle: true, valeur: true }, orderBy: { cle: "asc" } });
  return lignes.flatMap((ligne) => {
    const periode = periodeDeCle(ligne.cle);
    try {
      const lu = SchemaRapport.safeParse(JSON.parse(ligne.valeur));
      return periode && lu.success ? [{ periode, fiches: lu.data.fiches }] : [];
    } catch {
      return [];
    }
  });
}

export async function lireLiensFiches(): Promise<LiensFiches> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_LIENS }, select: { valeur: true } });
  if (!ligne) return {};
  // Illisible : on s'arrête, plutôt que d'écraser les liaisons au prochain enregistrement.
  return SchemaLiens.parse(JSON.parse(ligne.valeur));
}

/** Clients dont au moins une fiche figure dans les rapports importés. */
export async function marquesAvecRapport(): Promise<Set<string>> {
  const [periodes, liens] = await Promise.all([listerPeriodesRapports(), lireLiensFiches()]);
  return new Set(periodes.length === 0 ? [] : Object.values(liens).filter((id): id is string => id !== null));
}

/** Range un rapport. Les mêmes dates remplacent ; des dates qui se chevauchent sont refusées. */
export async function importerRapport(
  acteur: Acteur,
  saisie: { texte: string; debut: string; fin: string },
  maintenant: Date = new Date(),
): Promise<{ fiches: number }> {
  exigerAdmin(acteur);
  const { debut, fin } = saisie;
  if (!jourValide(debut) || !jourValide(fin)) throw new ErreurMetier("Il faut les deux dates du rapport.");
  if (debut > fin) throw new ErreurMetier("La première date doit être avant la seconde.");
  if (fin > cleDuJour(maintenant)) throw new ErreurMetier("Le rapport ne peut pas dépasser aujourd'hui.");
  if (nombreDeJours(debut, fin) > JOURS_MAX_PERIODE) throw new ErreurMetier("Le rapport ne peut pas dépasser un an.");
  const gene = (await listerPeriodesRapports()).find((p) => !(p.debut === debut && p.fin === fin) && p.debut <= fin && p.fin >= debut);
  if (gene) {
    throw new ErreurMetier(`Un rapport ${libelleDates(gene)} est déjà là et partage des jours avec celui-ci : ils seraient comptés deux fois. Choisis d'autres dates, ou supprime l'ancien.`);
  }
  const fiches = lireRapport(saisie.texte);
  const valeur = JSON.stringify({ importeLe: maintenant.toISOString(), fiches });
  const cle = cleRapport({ debut, fin });
  await prisma.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId: acteur.id }, update: { valeur, majParId: acteur.id } });
  await audit("fiches_google.rapport_importe", { userId: acteur.id, entite: "Reglage", entiteId: cle, metadata: { fiches: fiches.length } });
  return { fiches: fiches.length };
}

export async function supprimerRapport(acteur: Acteur, periode: { debut: string; fin: string }): Promise<void> {
  exigerAdmin(acteur);
  const cle = cleRapport(periode);
  const { count } = await prisma.reglage.deleteMany({ where: { cle } });
  if (count > 0) await audit("fiches_google.rapport_supprime", { userId: acteur.id, entite: "Reglage", entiteId: cle });
}

export interface FicheARelier {
  cle: string;
  nom: string;
  adresse: string | null;
  /** undefined : pas encore décidé ; null : à ne pas suivre. */
  marqueId: string | null | undefined;
  /** Client dont le nom ressemble, tant que rien n'est décidé. */
  proposition: string | null;
}

export interface ReglagesFiches {
  periodes: Periode[];
  fiches: FicheARelier[];
  clients: { id: string; nom: string }[];
  aRelier: number;
}

/** Tout ce qu'il faut à la fenêtre d'import ; null pour qui n'est pas administrateur. */
export async function chargerReglagesFiches(acteur: Acteur): Promise<ReglagesFiches | null> {
  if (!estAdmin(acteur)) return null;
  const [periodes, liens, clients] = await Promise.all([
    listerPeriodesRapports(),
    lireLiensFiches(),
    prisma.marque.findMany({ where: { archive: false }, select: { id: true, nom: true }, orderBy: { nom: "asc" } }),
  ]);
  // Les fiches du dernier rapport : ce sont celles que Google montre aujourd'hui.
  const [dernier] = await lireRapports(periodes.slice(-1));
  const connus = new Set(clients.map((c) => c.id));
  const fiches = (dernier?.fiches ?? [])
    .map(({ cle, nom, adresse }): FicheARelier => {
      const lien = liens[cle];
      // Un client supprimé ou archivé depuis : la fiche est à relier de nouveau.
      const marqueId = lien && !connus.has(lien) ? undefined : lien;
      return { cle, nom, adresse, marqueId, proposition: marqueId === undefined ? proposerClient(nom, clients) : null };
    })
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  return { periodes, fiches, clients, aRelier: fiches.filter((f) => f.marqueId === undefined).length };
}

/** Enregistre le client de chaque fiche décidée ; les autres fiches ne bougent pas. */
export async function relierFiches(acteur: Acteur, choix: LiensFiches): Promise<void> {
  exigerAdmin(acteur);
  const ids = [...new Set(Object.values(choix).filter((v): v is string => v !== null))];
  const connus = await prisma.marque.count({ where: { id: { in: ids }, archive: false } });
  if (connus !== ids.length) throw new ErreurMetier("Un des clients choisis n'existe plus. Recharge la page et réessaie.");
  const valeur = JSON.stringify({ ...(await lireLiensFiches()), ...choix });
  await prisma.reglage.upsert({
    where: { cle: CLE_LIENS },
    create: { cle: CLE_LIENS, valeur, majParId: acteur.id },
    update: { valeur, majParId: acteur.id },
  });
  await audit("fiches_google.fiches_reliees", { userId: acteur.id, entite: "Reglage", entiteId: CLE_LIENS, metadata: { fiches: Object.keys(choix).length } });
}
