/**
 * Comptes d'inspiration d'un client (contrat, section 36) : formes et lecture
 * d'un lien. Sans base : utilisable dans le navigateur comme sur le serveur.
 */
import { z } from "zod";

/** Comptes par client, ceux en pause compris. */
export const INSPIRATION_MAX = 15;
export const CE_QUI_PLAIT_MAX = 1000;
export const VIDEOS_MAX = 10;
export const NOTE_MAX = 300;

export const RESEAUX_INSPIRATION = ["INSTAGRAM", "TIKTOK", "YOUTUBE"] as const;
export type ReseauInspiration = (typeof RESEAUX_INSPIRATION)[number];
export const PRIORITES = ["HAUTE", "NORMALE"] as const;

export const SchemaVideo = z.object({ lien: z.string(), note: z.string() });
export type VideoAimee = z.infer<typeof SchemaVideo>;

export const SchemaCompte = z.object({
  id: z.string().min(1),
  reseau: z.enum(RESEAUX_INSPIRATION),
  identifiant: z.string().min(1),
  lien: z.string().min(1),
  ceQuiPlait: z.string(),
  priorite: z.enum(PRIORITES),
  actif: z.boolean(),
  videosAimees: z.array(SchemaVideo),
  modifieLe: z.string(),
});
export type CompteInspiration = z.infer<typeof SchemaCompte>;

export type LectureLien =
  | { ok: true; reseau: ReseauInspiration; identifiant: string; lien: string }
  | { ok: false; erreur: string };

const DOMAINES: Record<string, ReseauInspiration> = {
  "instagram.com": "INSTAGRAM",
  "tiktok.com": "TIKTOK",
  "youtube.com": "YOUTUBE",
  "youtu.be": "YOUTUBE",
};

/** Pages d'Instagram qui ne sont pas un compte. */
const PAGES_INSTAGRAM = new Set(["p", "reel", "reels", "stories", "explore", "tv", "accounts", "direct", "share", "s"]);

function adresse(saisie: string): { url: URL; reseau: ReseauInspiration } | null {
  const texte = saisie.trim();
  if (!texte || /\s/.test(texte)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(texte) ? texte : `https://${texte}`);
    const hote = url.hostname.toLowerCase();
    const domaine = Object.keys(DOMAINES).find((d) => hote === d || hote.endsWith(`.${d}`));
    return domaine && !url.username && !url.port ? { url, reseau: DOMAINES[domaine] } : null;
  } catch {
    return null;
  }
}

/** Reconnaît le réseau et le compte dans l'adresse d'un profil, et rend une adresse propre (sans suivi). */
export function lireLienCompte(saisie: string): LectureLien {
  const lu = adresse(saisie);
  const abrege = saisie.trim().slice(0, 80);
  if (!lu) return { ok: false, erreur: `« ${abrege} » n'est pas un lien Instagram, TikTok ou YouTube.` };
  const pasUnCompte: LectureLien = {
    ok: false,
    erreur: `« ${abrege} » ne mène pas à un compte. Ouvre la page du compte et copie son adresse, par exemple tiktok.com/@nom.`,
  };
  let parties: string[];
  try {
    parties = lu.url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return pasUnCompte;
  }
  const premier = parties[0] ?? "";

  if (lu.reseau === "INSTAGRAM") {
    const nom = premier.toLowerCase();
    if (PAGES_INSTAGRAM.has(nom) || !/^[a-z0-9._]{1,30}$/.test(nom)) return pasUnCompte;
    return { ok: true, reseau: "INSTAGRAM", identifiant: `@${nom}`, lien: `https://www.instagram.com/${nom}/` };
  }
  if (lu.reseau === "TIKTOK") {
    const nom = premier.toLowerCase();
    if (!/^@[a-z0-9._]{1,30}$/.test(nom)) return pasUnCompte;
    return { ok: true, reseau: "TIKTOK", identifiant: nom, lien: `https://www.tiktok.com/${nom}` };
  }
  if (/^@[^\s/?#]{1,60}$/.test(premier)) {
    const nom = premier.toLowerCase();
    return { ok: true, reseau: "YOUTUBE", identifiant: nom, lien: `https://www.youtube.com/@${encodeURIComponent(nom.slice(1))}` };
  }
  const second = parties[1] ?? "";
  if (premier === "channel" && /^UC[A-Za-z0-9_-]{22}$/.test(second)) {
    return { ok: true, reseau: "YOUTUBE", identifiant: second, lien: `https://www.youtube.com/channel/${second}` };
  }
  if ((premier === "c" || premier === "user") && /^[^\s/?#]{1,100}$/.test(second)) {
    const nom = second.toLowerCase();
    return { ok: true, reseau: "YOUTUBE", identifiant: `${premier}/${nom}`, lien: `https://www.youtube.com/${premier}/${encodeURIComponent(nom)}` };
  }
  return pasUnCompte;
}

/** Lien d'une vidéo aimée, rendu en https ; null s'il ne vient pas du même réseau que le compte. */
export function lireLienVideo(saisie: string, reseau: ReseauInspiration): string | null {
  const lu = adresse(saisie);
  if (!lu || lu.reseau !== reseau || lu.url.pathname.length < 2) return null;
  lu.url.protocol = "https:";
  return lu.url.toString();
}
