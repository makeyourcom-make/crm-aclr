/**
 * Session de l'ESPACE CLIENT (portail) — totalement séparée de l'auth interne
 * (NextAuth, staff ADMIN/COMMERCIAL). Un client ne partage RIEN avec les users
 * du CRM : table `client_accounts` distincte, cookie distinct, clé de signature
 * distincte.
 *
 * Mécanique : cookie `portal_session` httpOnly signé en HMAC-SHA256
 * (`clientAccountId.expiry.mac`). Vérifié à chaque requête, + relecture DB pour
 * confirmer que le compte existe toujours et est actif.
 *
 * APERÇU ADMIN : un admin du CRM peut « voir en tant que » un client via un
 * cookie `portal_preview` signé. Il n'est honoré QUE si la requête porte AUSSI
 * une session staff ADMIN valide (double contrôle) → lecture seule, les
 * mutations (ex. demande de résiliation) sont bloquées côté action. L'aperçu
 * vise une ENTREPRISE, même si son espace n'est pas encore ouvert : on voit ce
 * que le client verra. Il passe avant une éventuelle session cliente ouverte
 * dans le même navigateur, sinon l'admin verrait un autre client.
 *
 * PLUSIEURS SOCIÉTÉS : un client qui en a deux les retrouve dans le même espace
 * (lib/portal-groupe.ts). `entreprises` est tout ce qu'il a le droit de voir,
 * `regardees` ce qu'il a choisi d'afficher (cookie, toujours revérifié).
 *
 * PLUSIEURS PERSONNES : chacune a son compte (adresse, mot de passe) sur la même
 * fiche. `nom` signe ce qu'elle valide, demande ou répond. L'administrateur peut
 * la limiter à certains comptes (`marqueIds`) : la limite voyage dans
 * `entreprises`, donc dans toutes les lectures (publications, blog, activité).
 * Seules les statistiques sont ouvertes à tous, par `pourStatistiques`. L'aperçu admin peut viser une
 * personne précise, pour voir exactement ce qu'elle verra.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/db";
import { entreprisesDuGroupe } from "@/lib/portal-groupe";
import { entreprisesRegardees, limiterAuxMarques, type EntrepriseClient } from "@/lib/portal-groupe-regles";
import { etatEspace, etatPersonne } from "@/lib/portal-personnes";
import { getRealSessionUser } from "@/lib/session";

const COOKIE = "portal_session";
const PREVIEW_COOKIE = "portal_preview";
const PREVIEW_DOMAIN = "portal-preview-entreprise";
/** Page du CRM d'où l'aperçu a été ouvert : on y revient en le quittant. */
const PREVIEW_RETURN_COOKIE = "portal_preview_retour";
/** Société affichée quand le client en a plusieurs ; absent = toutes. */
const CHOIX_COOKIE = "portal_entreprise";
const TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
const PREVIEW_TTL_MS = 60 * 60 * 1000; // 1 heure

function keyFor(domain: string): Buffer {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET manquant.");
  return createHash("sha256").update(`${s}:${domain}`).digest();
}

function sign(domain: string, payload: string): string {
  return createHmac("sha256", keyFor(domain)).update(payload).digest("base64url");
}

function verifySigned(domain: string, token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [id, expStr, mac] = parts;
  const expected = sign(domain, `${id}.${expStr}`);
  const a = Buffer.from(mac!);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;
  return id!;
}

function makeToken(domain: string, id: string, ttlMs: number): string {
  const exp = Date.now() + ttlMs;
  const payload = `${id}.${exp}`;
  return `${payload}.${sign(domain, payload)}`;
}

export interface PortalClient {
  /** Vide en aperçu d'une entreprise dont l'espace n'est pas encore ouvert. */
  id: string;
  email: string;
  /** La personne connectée, sinon le contact de la fiche. */
  nom: string | null;
  /** La société du compte : elle seule porte l'identité (contact, dossier des fichiers). */
  prospectId: string;
  raisonSociale: string;
  /** Toutes les sociétés de cet espace, celle du compte comprise. */
  entreprises: EntrepriseClient[];
  /** Celles à afficher : la société choisie dans le menu, sinon toutes. */
  regardees: EntrepriseClient[];
  /** Comme `regardees`, avec TOUS les comptes : les chiffres du groupe sont communs. Réservé aux statistiques. */
  pourStatistiques: EntrepriseClient[];
  /** true = aperçu admin (lecture seule). */
  preview: boolean;
  /** Aperçu d'une personne précise : son nom. */
  apercuDe: string | null;
  /** Où en est l'accès du client. */
  acces: "ouvert" | "invite" | "desactive" | "aucun";
}

// ── Session client normale ────────────────────────────────────────────────

export async function createPortalSession(clientAccountId: string): Promise<void> {
  (await cookies()).set(COOKIE, makeToken("portal-session", clientAccountId, TTL_MS), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(TTL_MS / 1000),
  });
}

export async function destroyPortalSession(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE, "", { path: "/", maxAge: 0 });
  store.set(CHOIX_COOKIE, "", { path: "/", maxAge: 0 });
}

/** Retient la société à afficher ; null = toutes. */
export async function retenirEntreprise(prospectId: string | null): Promise<void> {
  (await cookies()).set(CHOIX_COOKIE, prospectId ?? "", {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: prospectId ? Math.floor(TTL_MS / 1000) : 0,
  });
}

// ── Aperçu admin ──────────────────────────────────────────────────────────

export async function createPortalPreview(prospectId: string, retour: string, personneId?: string): Promise<void> {
  const store = await cookies();
  const options = {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(PREVIEW_TTL_MS / 1000),
  } as const;
  store.set(PREVIEW_COOKIE, makeToken(PREVIEW_DOMAIN, personneId ? `${prospectId}~${personneId}` : prospectId, PREVIEW_TTL_MS), options);
  store.set(PREVIEW_RETURN_COOKIE, retour, options);
}

/** Ferme l'aperçu et rend la page du CRM où revenir. */
export async function clearPortalPreview(): Promise<string> {
  const store = await cookies();
  const retour = store.get(PREVIEW_RETURN_COOKIE)?.value ?? "";
  store.set(PREVIEW_COOKIE, "", { path: "/", maxAge: 0 });
  store.set(PREVIEW_RETURN_COOKIE, "", { path: "/", maxAge: 0 });
  return retourSur(retour);
}

/** Uniquement une page connue du CRM : jamais une adresse extérieure. */
export function retourSur(retour: string): string {
  return /^\/(planner\/clients|planner\/equipe|prospects)(\/[A-Za-z0-9_-]{1,80})?(\?onglet=[a-z-]{1,30})?$/.test(retour)
    ? retour
    : "/prospects";
}

const SELECT_FICHE = { id: true, email: true, raisonSociale: true, contactPrenom: true, contactNom: true } as const;

function nomDuContact(p: { contactPrenom: string | null; contactNom: string | null }): string | null {
  return [p.contactPrenom, p.contactNom].filter(Boolean).join(" ").trim() || null;
}

// ── Résolution ─────────────────────────────────────────────────────────────

async function societes(prospectId: string, marqueIds: string[]): Promise<Pick<PortalClient, "entreprises" | "regardees" | "pourStatistiques">> {
  const [groupe, store] = await Promise.all([entreprisesDuGroupe(prospectId), cookies()]);
  const entreprises = limiterAuxMarques(groupe, marqueIds);
  const choix = store.get(CHOIX_COOKIE)?.value;
  return { entreprises, regardees: entreprisesRegardees(entreprises, choix), pourStatistiques: entreprisesRegardees(groupe, choix) };
}

async function loadClient(id: string): Promise<PortalClient | null> {
  const acc = await prisma.clientAccount.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      nom: true,
      marqueIds: true,
      isActive: true,
      prospect: { select: SELECT_FICHE },
    },
  });
  if (!acc || !acc.isActive) return null;
  return {
    id: acc.id,
    email: acc.email,
    nom: acc.nom ?? nomDuContact(acc.prospect),
    prospectId: acc.prospect.id,
    raisonSociale: acc.prospect.raisonSociale,
    ...(await societes(acc.prospect.id, acc.marqueIds)),
    preview: false,
    apercuDe: null,
    acces: "ouvert",
  };
}

/** Aperçu admin : l'entreprise, que son espace soit ouvert, en attente, coupé ou pas encore créé. */
async function loadPreview(cible: string): Promise<PortalClient | null> {
  const [prospectId = "", personneId] = cible.split("~");
  const p = await prisma.prospect.findUnique({ where: { id: prospectId }, select: SELECT_FICHE });
  if (!p) return null;
  const suite = await societes(p.id, []);
  // Un accès ouvert depuis une de ses sociétés suffit pour toutes.
  const comptes = await prisma.clientAccount.findMany({
    where: { prospectId: { in: suite.entreprises.map((e) => e.id) } },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    select: { id: true, email: true, nom: true, marqueIds: true, isActive: true, passwordHash: true, inviteTokenHash: true },
  });
  if (personneId) {
    const personne = comptes.find((c) => c.id === personneId);
    // Retirée entre-temps : surtout ne pas montrer l'espace entier à sa place.
    if (!personne) return null;
    return {
      id: personne.id,
      email: personne.email,
      nom: personne.nom ?? nomDuContact(p),
      prospectId: p.id,
      raisonSociale: p.raisonSociale,
      ...(await societes(p.id, personne.marqueIds)),
      preview: true,
      apercuDe: personne.nom ?? personne.email,
      acces: etatEspace([etatPersonne(personne)]),
    };
  }
  return {
    id: comptes[0]?.id ?? "",
    email: comptes[0]?.email ?? p.email ?? "",
    nom: nomDuContact(p),
    prospectId: p.id,
    raisonSociale: p.raisonSociale,
    ...suite,
    preview: true,
    apercuDe: null,
    acces: etatEspace(comptes.map(etatPersonne)),
  };
}

export async function getPortalClient(): Promise<PortalClient | null> {
  const store = await cookies();

  // 1. Aperçu admin : cookie preview valide ET session staff ADMIN réelle.
  const previewId = verifySigned(PREVIEW_DOMAIN, store.get(PREVIEW_COOKIE)?.value);
  if (previewId) {
    const staff = await getRealSessionUser();
    if (staff && staff.role === "ADMIN") return loadPreview(previewId);
  }

  // 2. Session cliente normale.
  const id = verifySigned("portal-session", store.get(COOKIE)?.value);
  return id ? loadClient(id) : null;
}

export async function requirePortalClient(): Promise<PortalClient> {
  const c = await getPortalClient();
  if (!c) redirect("/espace-client/login");
  return c;
}
