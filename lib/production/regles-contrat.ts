/**
 * Ce qu'un contrat apporte à la Production : nom du client, notes de départ,
 * site à suivre. Règles pures, testées ; l'écriture est dans contrat.ts.
 */

export interface ContratPourProduction {
  numero: string;
  dateDebut: Date;
  dureeMois: number;
  /** Services lisibles (lib/portal-contract, servicesOf). */
  services: string[];
  categories: string[];
}

export interface ClientExistant {
  id: string;
  nom: string;
  crmProspectId: string | null;
}

const NOM_MAX = 80;
const cle = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const jour = (d: Date) =>
  new Intl.DateTimeFormat("fr-CH", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Zurich" }).format(d);

/**
 * Déjà un client de la Production du même nom, relié à aucune fiche : on le
 * relie au lieu d'en créer un deuxième.
 */
export function aRelier(raisonSociale: string, existants: ClientExistant[]): ClientExistant | null {
  return existants.find((m) => !m.crmProspectId && cle(m.nom) === cle(raisonSociale)) ?? null;
}

/** Nom libre : la ville, puis le numéro de contrat, départagent deux entreprises du même nom. */
export function nomProduction(raisonSociale: string, ville: string | null, numero: string, existants: ClientExistant[]): string {
  const pris = new Set(existants.map((m) => cle(m.nom)));
  const base = raisonSociale.replace(/\s+/g, " ").trim();
  const avec = (suffixe: string) => `${base.slice(0, NOM_MAX - suffixe.length - 3)} (${suffixe})`;
  const essais = [base.slice(0, NOM_MAX), ...(ville?.trim() ? [avec(ville.trim())] : []), avec(numero)];
  return essais.find((n) => !pris.has(cle(n))) ?? avec(numero);
}

export function notesDuContrat(c: ContratPourProduction): string {
  return [
    `Contrat ${c.numero}, dès le ${jour(c.dateDebut)}, ${c.dureeMois} mois.`,
    c.services.length ? `Services prévus :\n${c.services.map((s) => `- ${s}`).join("\n")}` : "Services à préciser : le contrat n'en détaille aucun.",
  ].join("\n");
}

/** Le site du client n'est suivi que si le contrat porte sur le site ou le référencement. */
export function suitLeSite(categories: string[]): boolean {
  return categories.some((c) => c === "SITE" || c === "SEO");
}
