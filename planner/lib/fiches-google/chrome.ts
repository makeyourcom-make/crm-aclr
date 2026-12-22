/**
 * Extension Chrome « MYC Planner, fiches Google » (contrat, section 35) : sa clé,
 * son dernier signe de vie, la liste des établissements qu'elle a lue, et la fiche
 * Google de chaque canal. Rangé dans `Reglage`, sans changer le schéma Prisma :
 *
 *   fiches_google:chrome_cle:<empreinte>  la clé (empreinte seulement) et l'état de l'extension
 *   fiches_google:etablissements          les fiches du compte Google connecté
 *
 * L'identifiant de la fiche reliée à un canal est dans `Canal.identifiantExterne`.
 * Tout est réservé aux administrateurs : la liste couvre tous les clients.
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { genererJeton, hacherJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { cleFiche } from "@planner/lib/fiches-google/rapport";
import { lireLiensFiches } from "@planner/lib/fiches-google/stockage";
import { estAdmin, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

const PREFIXE_CLE_CHROME = "fiches_google:chrome_cle:";
const CLE_ETABLISSEMENTS = "fiches_google:etablissements";
const FORME_CLE = /^mycg_[A-Za-z0-9_-]{43}$/;
/** Sans nouvelle depuis ce temps, Chrome est considéré comme fermé (l'extension passe chaque minute). */
const SILENCE_MAX_MS = 4 * 60_000;
export const FORME_FICHE = /^\d{6,25}$/;

const SchemaCle = z.object({
  userId: z.string(),
  creeLe: z.string(),
  vuLe: z.string().nullable(),
  /** Google a demandé une connexion ou un contrôle : plus rien n'est fait tant qu'une personne n'a pas repris. */
  pause: z.string().nullable(),
});
type FicheCle = z.infer<typeof SchemaCle>;

export const SchemaEtablissement = z.object({
  id: z.string().regex(FORME_FICHE),
  code: z.string().trim().max(120).nullable(),
  nom: z.string().trim().min(1).max(300),
  adresse: z.string().trim().max(400).nullable(),
  etat: z.string().trim().max(120).nullable(),
});
export type Etablissement = z.infer<typeof SchemaEtablissement>;
const SchemaListe = z.object({ luLe: z.string(), fiches: z.array(SchemaEtablissement) });

function exigerAdminFiches(acteur: Acteur): asserts acteur is ActeurUtilisateur {
  if (!estAdmin(acteur)) throw new ErreurAcces("interdit", "Les fiches Google par Chrome sont réservées aux administrateurs.");
}

function lireJson<T>(schema: z.ZodType<T>, valeur: string | undefined): T | null {
  if (!valeur) return null;
  try {
    const lu = schema.safeParse(JSON.parse(valeur));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

async function laCle(): Promise<{ cle: string; fiche: FicheCle } | null> {
  const ligne = await prisma.reglage.findFirst({ where: { cle: { startsWith: PREFIXE_CLE_CHROME } }, orderBy: { updatedAt: "desc" } });
  const fiche = lireJson(SchemaCle, ligne?.valeur);
  return ligne && fiche ? { cle: ligne.cle, fiche } : null;
}

/** Crée la clé de l'extension et la rend une seule fois. L'ancienne cesse aussitôt de fonctionner. */
export async function creerCleChrome(acteur: Acteur, maintenant: Date = new Date()): Promise<{ valeur: string }> {
  exigerAdminFiches(acteur);
  const valeur = `mycg_${genererJeton()}`;
  const fiche: FicheCle = { userId: acteur.id, creeLe: maintenant.toISOString(), vuLe: null, pause: null };
  await prisma.$transaction([
    prisma.reglage.deleteMany({ where: { cle: { startsWith: PREFIXE_CLE_CHROME } } }),
    prisma.reglage.create({ data: { cle: `${PREFIXE_CLE_CHROME}${hacherJeton(valeur)}`, valeur: JSON.stringify(fiche), majParId: acteur.id } }),
  ]);
  await audit("fiches_google.cle_chrome_creee", { userId: acteur.id, entite: "Reglage", entiteId: "fiches_google:chrome_cle" });
  return { valeur };
}

/** Coupe l'extension. */
export async function supprimerCleChrome(acteur: Acteur): Promise<void> {
  exigerAdminFiches(acteur);
  const { count } = await prisma.reglage.deleteMany({ where: { cle: { startsWith: PREFIXE_CLE_CHROME } } });
  if (count > 0) await audit("fiches_google.cle_chrome_supprimee", { userId: acteur.id, entite: "Reglage", entiteId: "fiches_google:chrome_cle" });
}

/** L'extension derrière une clé, ou null. Vaut signe de vie. */
export async function ouvrirParCle(valeur: string | null, maintenant: Date = new Date()): Promise<{ pause: string | null } | null> {
  if (!valeur || !FORME_CLE.test(valeur)) return null;
  const cle = `${PREFIXE_CLE_CHROME}${hacherJeton(valeur)}`;
  const fiche = lireJson(SchemaCle, (await prisma.reglage.findUnique({ where: { cle }, select: { valeur: true } }))?.valeur);
  if (!fiche) return null;
  const user = await prisma.user.findUnique({ where: { id: fiche.userId }, select: { role: true, actif: true } });
  if (!user?.actif || user.role !== "ADMIN") return null;
  await prisma.reglage.updateMany({ where: { cle }, data: { valeur: JSON.stringify({ ...fiche, vuLe: maintenant.toISOString() }) } });
  return { pause: fiche.pause };
}

async function changerPause(pause: string | null): Promise<void> {
  const actuelle = await laCle();
  if (actuelle) await prisma.reglage.updateMany({ where: { cle: actuelle.cle }, data: { valeur: JSON.stringify({ ...actuelle.fiche, pause }) } });
}

/** Google a demandé quelque chose à la personne : tout s'arrête jusqu'à `reprendre`. */
export const mettreEnPause = (motif: string) => changerPause(motif);

export async function reprendre(acteur: Acteur): Promise<void> {
  exigerAdminFiches(acteur);
  await changerPause(null);
}

// ───────────────────────── Établissements ─────────────────────────

export async function lireEtablissements(): Promise<{ luLe: string; fiches: Etablissement[] } | null> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_ETABLISSEMENTS }, select: { valeur: true } });
  return lireJson(SchemaListe, ligne?.valeur);
}

export async function rangerEtablissements(fiches: Etablissement[], maintenant: Date = new Date()): Promise<void> {
  // Une lecture vide vient d'une page mal chargée : elle n'efface pas la liste connue.
  if (fiches.length === 0) return;
  const valeur = JSON.stringify({ luLe: maintenant.toISOString(), fiches });
  await prisma.reglage.upsert({ where: { cle: CLE_ETABLISSEMENTS }, create: { cle: CLE_ETABLISSEMENTS, valeur }, update: { valeur } });
}

/** La liste est à relire : jamais lue, ou plus vieille qu'un jour (un client donne son accès à tout moment). */
export async function listeARelire(maintenant: Date = new Date()): Promise<boolean> {
  const liste = await lireEtablissements();
  return !liste || maintenant.getTime() - Date.parse(liste.luLe) > 24 * 3600_000;
}

/** Oublie la date de lecture : l'extension relit la liste à son prochain passage. */
export async function demanderListe(acteur: Acteur): Promise<void> {
  exigerAdminFiches(acteur);
  const liste = await lireEtablissements();
  if (!liste) return;
  await prisma.reglage.update({ where: { cle: CLE_ETABLISSEMENTS }, data: { valeur: JSON.stringify({ ...liste, luLe: new Date(0).toISOString() }) } });
}

export interface EtatChrome {
  cleCreee: boolean;
  enLigne: boolean;
  vuLe: string | null;
  pause: string | null;
  nbFiches: number;
  nbCanauxRelies: number;
}

export async function etatChrome(acteur: Acteur, maintenant: Date = new Date()): Promise<EtatChrome | null> {
  if (!estAdmin(acteur)) return null;
  const [cle, liste, nbCanauxRelies] = await Promise.all([
    laCle(),
    lireEtablissements(),
    prisma.canal.count({ where: { reseau: "GBP", fournisseur: "NAVIGATEUR", identifiantExterne: { not: null }, actif: true } }),
  ]);
  const vuLe = cle?.fiche.vuLe ?? null;
  return {
    cleCreee: cle !== null,
    enLigne: vuLe !== null && maintenant.getTime() - Date.parse(vuLe) < SILENCE_MAX_MS,
    vuLe,
    pause: cle?.fiche.pause ?? null,
    nbFiches: liste?.fiches.length ?? 0,
    nbCanauxRelies,
  };
}

// ───────────────────────── Fiche d'un canal ─────────────────────────

export interface ChoixFiches {
  fiches: { id: string; nom: string; adresse: string | null }[];
  /** Fiche déjà reliée, par canal. */
  reliees: Record<string, string>;
  /** Fiche proposée, par canal : celle de son identifiant d'origine, sinon celle déjà donnée à ce client pour ses chiffres, si elle est seule. */
  propositions: Record<string, string>;
}

/** De quoi choisir la fiche Google des canaux d'un client ; null pour qui n'est pas administrateur. */
export async function choixFiches(acteur: Acteur, marqueId: string): Promise<ChoixFiches | null> {
  if (!estAdmin(acteur)) return null;
  const [liste, liens, canaux] = await Promise.all([
    lireEtablissements(),
    lireLiensFiches(),
    prisma.canal.findMany({ where: { marqueId, reseau: "GBP" }, select: { id: true, fournisseur: true, identifiantExterne: true } }),
  ]);
  const fiches = liste?.fiches ?? [];
  const duClient = fiches.filter((f) => liens[cleFiche(f.code, f.nom, f.adresse)] === marqueId);
  return {
    // Celles du client d'abord, puis les autres par nom.
    fiches: [...fiches]
      .sort((a, b) => Number(duClient.includes(b)) - Number(duClient.includes(a)) || a.nom.localeCompare(b.nom, "fr"))
      .map(({ id, nom, adresse }) => ({ id, nom, adresse })),
    reliees: Object.fromEntries(
      canaux.flatMap((c) =>
        c.fournisseur === "NAVIGATEUR" && c.identifiantExterne && FORME_FICHE.test(c.identifiantExterne) ? [[c.id, c.identifiantExterne]] : [],
      ),
    ),
    propositions: Object.fromEntries(
      canaux.flatMap((c) => {
        const dOrigine = /\/locations\/(\d+)$/.exec(c.identifiantExterne ?? "")?.[1];
        const trouvee = fiches.find((f) => f.id === dOrigine) ?? (canaux.length === 1 && duClient.length === 1 ? duClient[0] : null);
        return trouvee ? [[c.id, trouvee.id]] : [];
      }),
    ),
  };
}

/**
 * Relie un canal « fiche Google » à sa fiche (il publiera pour de vrai par l'extension,
 * sans essai à blanc : décision du propriétaire), ou l'en détache (`ficheId` null : retour à la main).
 */
export async function relierCanalAFiche(acteur: Acteur, saisie: { marqueId: string; canalId: string; ficheId: string | null }): Promise<void> {
  exigerAdminFiches(acteur);
  const canal = await prisma.canal.findFirst({
    where: { id: saisie.canalId, marqueId: saisie.marqueId, reseau: "GBP" },
    select: { id: true, libelle: true, identifiantExterne: true, fournisseur: true },
  });
  if (!canal) throw new ErreurMetier("Cette fiche Google est introuvable. Recharge la page.");
  if (saisie.ficheId !== null) {
    const fiche = (await lireEtablissements())?.fiches.find((f) => f.id === saisie.ficheId);
    if (!fiche) throw new ErreurMetier("Cette fiche n'est pas dans la liste lue par ton Chrome. Relis la liste dans « Connexions », puis réessaie.");
    const autre = await prisma.canal.findFirst({
      where: { id: { not: canal.id }, reseau: "GBP", fournisseur: "NAVIGATEUR", identifiantExterne: fiche.id },
      select: { libelle: true, marque: { select: { nom: true } } },
    });
    if (autre) throw new ErreurMetier(`La fiche « ${fiche.nom} » est déjà reliée au canal « ${autre.libelle} » de ${autre.marque.nom}.`);
  }
  if (canal.fournisseur === "NAVIGATEUR" && canal.identifiantExterne === saisie.ficheId) return;
  await prisma.canal.update({
    where: { id: canal.id },
    data:
      saisie.ficheId === null
        ? // L'identifiant reste noté sous sa forme d'origine, pour reproposer la même fiche.
          { identifiantExterne: canal.identifiantExterne && FORME_FICHE.test(canal.identifiantExterne) ? `accounts/-/locations/${canal.identifiantExterne}` : canal.identifiantExterne, fournisseur: "MANUEL", statutConnexion: "NON_CONNECTE", erreurConnexion: null, aBlanc: false }
        : // `sessionId` null : ce canal ne dépend d'aucune fenêtre du poste.
          { identifiantExterne: saisie.ficheId, fournisseur: "NAVIGATEUR", statutConnexion: "CONNECTE", erreurConnexion: null, sessionId: null, aBlanc: false },
  });
  await audit(saisie.ficheId ? "fiches_google.canal_relie" : "fiches_google.canal_detache", {
    userId: acteur.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: saisie.marqueId, libelle: canal.libelle },
  });
}
