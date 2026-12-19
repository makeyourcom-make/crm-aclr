/**
 * Chiffres des fiches Google pour « Statistiques » (contrat, section 34).
 *
 * Google ne rend qu'un total par rapport : seuls comptent les rapports tenus en
 * entier dans la période regardée, et les jours couverts sont toujours écrits.
 * Rien n'est réparti par jour ni ajouté aux Vues ou aux clics du site.
 */
import { prisma } from "@planner/lib/db";
import type { ChiffresFiche, FicheRapport } from "@planner/lib/fiches-google/rapport";
import { lireLiensFiches, lireRapports, listerPeriodesRapports } from "@planner/lib/fiches-google/stockage";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { periodeChoisie, periodeComparee, type CriteresStats, type Periode } from "@planner/lib/statistiques/criteres";

export interface TotauxFiche {
  recherche: number | null;
  maps: number | null;
  appels: number | null;
  itineraires: number | null;
  clicsSite: number | null;
}
const MESURES = ["recherche", "maps", "appels", "itineraires", "clicsSite"] as const;

export interface LigneFicheGoogle {
  cle: string;
  nom: string;
  adresse: string | null;
  marque: { id: string; nom: string };
  totaux: TotauxFiche;
}

export interface StatistiquesFiches {
  periode: Periode;
  /** Rapports comptés ; vide : aucun ne tient dans la période. */
  rapports: Periode[];
  joursCouverts: number;
  /** Le rapport le plus récent, pour dire où regarder quand la période n'en contient aucun. */
  dernier: Periode;
  fiches: LigneFicheGoogle[];
  totaux: TotauxFiche;
  /** Null sans comparaison, ou si les jours couverts ne sont pas aussi nombreux des deux côtés. */
  avant: TotauxFiche | null;
}

function ajouter(valeurs: readonly (number | null)[]): number | null {
  const lues = valeurs.filter((v): v is number => v !== null);
  return lues.length > 0 ? lues.reduce((a, b) => a + b, 0) : null;
}

const resumer = (c: ChiffresFiche): TotauxFiche => ({
  recherche: ajouter([c.rechercheMobile, c.rechercheOrdinateur]),
  maps: ajouter([c.mapsMobile, c.mapsOrdinateur]),
  appels: c.appels,
  itineraires: c.itineraires,
  clicsSite: c.clicsSite,
});

function additionner(lignes: readonly TotauxFiche[]): TotauxFiche {
  return Object.fromEntries(MESURES.map((m) => [m, ajouter(lignes.map((l) => l[m]))])) as unknown as TotauxFiche;
}

const dedans = (rapports: readonly Periode[], p: Periode) => rapports.filter((r) => r.debut >= p.debut && r.fin <= p.fin);
const jours = (rapports: readonly Periode[]) => rapports.reduce((s, r) => s + r.nombre, 0);

/** Null : aucun rapport, aucune fiche reliée à un client visible, ou un filtre sur un autre réseau. */
export async function chargerFichesGoogle(acteur: Acteur, criteres: CriteresStats, maintenant: Date = new Date()): Promise<StatistiquesFiches | null> {
  if (criteres.reseau && criteres.reseau !== "GBP") return null;
  const tous = await listerPeriodesRapports();
  const dernier = tous.at(-1);
  if (!dernier) return null;
  const [liens, marques] = await Promise.all([
    lireLiensFiches(),
    prisma.marque.findMany({
      where: { AND: [{ archive: false }, whereMarques(acteur, maintenant), ...(criteres.marqueId ? [{ id: criteres.marqueId }] : [])] },
      select: { id: true, nom: true },
    }),
  ]);
  const parId = new Map(marques.map((m) => [m.id, m]));
  const marqueDe = (cle: string) => parId.get(liens[cle] ?? "");
  if (!Object.keys(liens).some((cle) => marqueDe(cle))) return null;

  const periode = periodeChoisie(criteres, cleDuJour(maintenant));
  const comparee = periodeComparee(criteres, periode);
  const rapports = dedans(tous, periode);
  const rapportsAvant = comparee ? dedans(tous, comparee) : [];
  const comparable = rapports.length > 0 && jours(rapports) === jours(rapportsAvant);
  const [lus, lusAvant] = await Promise.all([lireRapports(rapports), comparable ? lireRapports(rapportsAvant) : []]);

  // Du plus récent au plus ancien : le nom et l'adresse gardés sont les derniers connus.
  const parFiche = new Map<string, FicheRapport[]>();
  for (const { fiches } of [...lus].reverse()) {
    for (const f of fiches) if (marqueDe(f.cle)) parFiche.set(f.cle, [...(parFiche.get(f.cle) ?? []), f]);
  }
  const lignes = [...parFiche].map(([cle, relevees]): LigneFicheGoogle => ({
    cle,
    nom: relevees[0].nom,
    adresse: relevees[0].adresse,
    marque: marqueDe(cle)!,
    totaux: additionner(relevees.map((f) => resumer(f.chiffres))),
  }));
  lignes.sort((a, b) => a.marque.nom.localeCompare(b.marque.nom, "fr") || a.nom.localeCompare(b.nom, "fr"));

  // Pas de comparaison si une fiche manque avant : son arrivée passerait pour une hausse.
  const avantParFiche = lusAvant.flatMap((r) => r.fiches).filter((f) => parFiche.has(f.cle));
  const memesFiches = new Set(avantParFiche.map((f) => f.cle)).size === parFiche.size;
  return {
    periode,
    rapports,
    joursCouverts: jours(rapports),
    dernier,
    fiches: lignes,
    totaux: additionner(lignes.map((l) => l.totaux)),
    avant: comparable && memesFiches && parFiche.size > 0 ? additionner(avantParFiche.map((f) => resumer(f.chiffres))) : null,
  };
}
