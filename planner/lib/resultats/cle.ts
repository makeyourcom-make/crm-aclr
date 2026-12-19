/**
 * Relier un contenu lu sur un réseau à la publication du Planner (contrat,
 * section 41) : l'adresse publique porte le même identifiant des deux côtés,
 * même si sa forme change (« /reel/123/ », « ?v=123 »). Sans accès à la base.
 */
import type { Reseau } from "@myc/planner-prisma";

import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { localVersUtc } from "@planner/lib/dates";

const MOTIFS: Partial<Record<Reseau, readonly RegExp[]>> = {
  INSTAGRAM: [/instagram\.com\/(?:[^/]+\/)?(?:reel|p|tv)\/([\w-]+)/i],
  TIKTOK: [/tiktok\.com\/@[^/]+\/(?:video|photo)\/(\d+)/i],
  YOUTUBE: [/[?&]v=([\w-]+)/, /youtu\.be\/([\w-]+)/i, /youtube\.com\/shorts\/([\w-]+)/i],
  FACEBOOK: [/\/reel\/(\d+)/i, /\/videos\/(?:[^/]+\/)?(\d+)/i, /\/posts\/(?:[^/?]+\/)?(\w+)/i, /story_fbid=(\w+)/i, /[?&]fbid=(\d+)/i],
};

export function cleDuContenu(reseau: Reseau, url: string | null): string | null {
  if (!url) return null;
  for (const motif of MOTIFS[reseau] ?? []) {
    const trouve = url.match(motif);
    if (trouve) return trouve[1];
  }
  return null;
}

const MOIS: readonly RegExp[] = [/^jan/, /^f[ée][vb]/, /^mar/, /^a[vp]r/, /^ma[iy]/, /^jui?n/, /^jui?l/, /^ao[uû]|^aug/, /^sep/, /^oct/, /^nov/, /^d[ée]c/];

/**
 * Date de parution d'une vidéo TikTok : celle que la liste « Publications »
 * affiche (« 16 déc., 18:00 », « Dec 16, 6:00 PM », avec l'année pour les plus
 * anciennes). À défaut, le moment du dépôt, que TikTok écrit dans le numéro de la vidéo.
 */
export function dateTikTok(affichee: string, numero: string, maintenant: Date): Date | null {
  const texte = affichee.toLowerCase();
  const francais = texte.match(/(\d{1,2}) (\p{L}+)\.?,?(?: (\d{4}))?,? (?:à )?(\d{1,2}):(\d{2})/u);
  const anglais = texte.match(/(\p{L}+)\.? (\d{1,2})(?:, (\d{4}))?,? (?:at )?(\d{1,2}):(\d{2})(?: ?([ap])m)?/u);
  const g = francais
    ? { jour: francais[1], mois: francais[2], annee: francais[3], h: francais[4], m: francais[5], demi: undefined }
    : anglais && { jour: anglais[2], mois: anglais[1], annee: anglais[3], h: anglais[4], m: anglais[5], demi: anglais[6] };
  const mois = g ? MOIS.findIndex((motif) => motif.test(g.mois)) : -1;
  if (g && mois >= 0) {
    const heure = g.demi ? (Number(g.h) % 12) + (g.demi === "p" ? 12 : 0) : Number(g.h);
    const deux = (n: number | string) => String(n).padStart(2, "0");
    const en = (annee: number) => localVersUtc(`${annee}-${deux(mois + 1)}-${deux(g.jour)}T${deux(heure)}:${g.m}`, FUSEAU_PAR_DEFAUT);
    const annee = g.annee ? Number(g.annee) : maintenant.getUTCFullYear();
    const date = en(annee);
    // Sans année : la plus récente qui ne soit pas des mois plus tard (une vidéo programmée peut être à quelques jours).
    return !g.annee && date.getTime() > maintenant.getTime() + 31 * 86_400_000 ? en(annee - 1) : date;
  }
  if (!/^\d{18,20}$/.test(numero)) return null;
  return new Date(Number(BigInt(numero) >> BigInt(32)) * 1000);
}
