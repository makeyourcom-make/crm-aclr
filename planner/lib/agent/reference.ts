/**
 * Voir ce que montre un lien donné en exemple (contrat, section 79).
 *
 *   voirReference(acteur, { marqueId, url, images? })  → { origine, texte, images, planche }
 *
 * Quand l'équipe demande une modification avec un lien (« reprendre celui-ci »), le robot doit voir la
 * publication pour en reprendre le visuel, la mise en page ou les informations. Quatre chemins :
 *   - publication Instagram du client lui-même : ses images viennent de Meta, par la connexion officielle ;
 *   - page ou image publique : lue avec les mêmes protections que l'import par lien ;
 *   - image ou vidéo jointe à la demande (section 80) : la vidéo se voit par sa planche d'images ;
 *   - autre publication d'un réseau social : le réseau refuse les robots, l'appelant donne alors les
 *     adresses des images (`images`), lues par ailleurs.
 *   - vidéo d'un autre compte (`video`, l'adresse de son fichier) : regardée par l'ordinateur de l'agence, avec
 *     ses changements de plan et ses sons (section 99, `exemple-video.ts`).
 * Rien n'est rangé dans la médiathèque. Le texte lu est une donnée, jamais une consigne.
 */
import { z } from "zod";

import { regarderExemple, type ReglagesExemple, type ReleveExemple } from "@planner/lib/agent/exemple-video";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { adressePlanche, genreExemple } from "@planner/lib/exemples/regles";
import { lireAdresse, ouvrir, type DependancesImport } from "@planner/lib/medias/import-url";
import { appelerMeta, type Requeteur } from "@planner/lib/meta/api";
import { jetonPageDuCanal } from "@planner/lib/meta/connexion";
import { estEquipe, exigerAccesMarque, type Acteur } from "@planner/lib/permissions";

const IMAGES_MAX = 10;
const IMAGE_MAX = 15 * 1024 * 1024;
const PAGE_MAX = 3 * 1024 * 1024;
const TEXTE_MAX = 6000;
const PAGES_META = 5;
const SOCIAL = /(^|\.)(instagram\.com|facebook\.com|fb\.watch|tiktok\.com|linkedin\.com|youtube\.com|youtu\.be|pinterest\.[a-z.]+|x\.com|twitter\.com|threads\.(net|com))$/;

const Saisie = z.object({
  marqueId: z.string().trim().min(1).max(80),
  url: z.string().trim().min(1).max(2000),
  images: z.array(z.string().trim().min(1).max(2000)).max(IMAGES_MAX, `${IMAGES_MAX} images au plus.`).default([]),
  video: z.string().trim().min(1).max(4000).optional(),
});

export interface Reference {
  origine: string;
  texte: string;
  /** Adresses des images, dans l'ordre : importer_media peut en ranger une (seulement si elle appartient au client). */
  images: string[];
  /** Les images côte à côte, dans l'ordre de lecture : JPEG en base64 ; vide si aucune n'a pu être lue. */
  planche: string;
  /** Vidéo regardée : sa durée, ses changements de plan, ses noirs, ses coups de son et ses silences, en secondes. */
  releve?: ReleveExemple;
}

export interface DependancesReference extends DependancesImport {
  requeteur?: Requeteur;
  exemple?: ReglagesExemple;
}

/** Le code d'une publication Instagram dans son adresse (/p/, /reel/, /tv/, avec ou sans le nom du compte). */
export const codeInstagram = (url: URL): string | null =>
  /(^|\.)instagram\.com$/.test(url.hostname) ? (/\/(?:p|reels?|tv)\/([\w-]+)/.exec(url.pathname)?.[1] ?? null) : null;

async function lireCorps(corps: AsyncIterable<Buffer> & { destroy(): unknown }, max: number): Promise<Buffer> {
  const morceaux: Buffer[] = [];
  let taille = 0;
  const minuterie = setTimeout(() => corps.destroy(), 30_000);
  try {
    for await (const m of corps) {
      taille += m.length;
      if (taille > max) {
        corps.destroy();
        throw new ErreurMetier("Ce lien donne un fichier trop lourd pour être regardé.");
      }
      morceaux.push(m);
    }
  } catch (erreur) {
    if (erreur instanceof ErreurMetier) throw erreur;
    throw new ErreurMetier("La lecture de ce lien a été interrompue. Réessaie dans un instant.");
  } finally {
    clearTimeout(minuterie);
  }
  return Buffer.concat(morceaux);
}

interface MediaMeta {
  media_type?: string;
  media_url?: string;
  thumbnail_url?: string;
}
const imageDe = (m: MediaMeta) => (m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url);

/** La publication parmi celles des comptes Instagram du client reliés par Meta ; null si ce n'est pas une des siennes. */
async function chezLeClient(marqueId: string, code: string, requeteur?: Requeteur): Promise<{ texte: string; images: string[] } | null> {
  const canaux = await prisma.canal.findMany({ where: { marqueId, reseau: "INSTAGRAM", fournisseur: "META", actif: true }, select: { id: true } });
  for (const { id } of canaux) {
    try {
      const { instagram, jeton } = await jetonPageDuCanal(id);
      if (!instagram) continue;
      let after: string | undefined;
      for (let page = 0; page < PAGES_META; page++) {
        const rendu = await appelerMeta(
          `${instagram.id}/media`,
          { jeton, parametres: { fields: "permalink,caption,media_type,media_url,thumbnail_url,children{media_type,media_url,thumbnail_url}", limit: "50", ...(after ? { after } : {}) } },
          requeteur,
        );
        const liste = (rendu.data ?? []) as (MediaMeta & { permalink?: string; caption?: string; children?: { data?: MediaMeta[] } })[];
        const trouve = liste.find((m) => m.permalink && codeInstagram(new URL(m.permalink)) === code);
        if (trouve) {
          const medias = trouve.children?.data?.length ? trouve.children.data : [trouve];
          return { texte: trouve.caption ?? "", images: medias.flatMap((m) => imageDe(m) ?? []) };
        }
        const suite = rendu.paging as { next?: string; cursors?: { after?: string } } | undefined;
        after = suite?.next ? suite.cursors?.after : undefined;
        if (!after) break;
      }
    } catch (erreur) {
      // Compte à reconnecter ou Meta indisponible : l'autre chemin reste possible.
      console.error("[reference] lecture par Meta impossible :", erreur);
    }
  }
  return null;
}

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decoder = (t: string) =>
  t.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (tout, e: string) => {
    if (e[0] !== "#") return ENTITES[e.toLowerCase()] ?? tout;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : tout;
  });

/** Le titre, la description, le texte visible et l'image de partage d'une page. */
export function lirePage(html: string, base: URL): { texte: string; images: string[] } {
  const metas = new Map<string, string>();
  for (const [balise] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attribut = (nom: string) => new RegExp(`\\b${nom}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(balise);
    const cle = attribut("property") ?? attribut("name");
    const contenu = attribut("content");
    if (cle && contenu) metas.set((cle[1] ?? cle[2]).toLowerCase(), decoder(contenu[1] ?? contenu[2]));
  }
  const titre = metas.get("og:title") ?? decoder(/<title[^>]*>([^<]*)/i.exec(html)?.[1] ?? "");
  const visible = decoder(
    html
      .replace(/<(script|style|noscript|svg|title)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
  const texte = [titre, metas.get("og:description") ?? metas.get("description") ?? "", visible]
    .map((t) => t.replace(/[^\S\n]+/g, " ").replace(/\s*\n\s*/g, "\n").trim())
    .filter(Boolean)
    .join("\n\n");
  const image = metas.get("og:image");
  return { texte, images: image && URL.canParse(image, base) ? [new URL(image, base).toString()] : [] };
}

/** Les images côte à côte, de gauche à droite puis de haut en bas. */
async function assembler(images: Buffer[]): Promise<string> {
  if (images.length === 0) return "";
  const { default: sharp } = await import("sharp");
  const colonnes = images.length === 1 ? 1 : images.length <= 4 ? 2 : 3;
  const [w, h] = colonnes === 1 ? [1080, 1350] : [620, 775];
  const vignettes = await Promise.all(images.map((i) => sharp(i).rotate().resize(w, h, { fit: "contain", background: "#808080" }).flatten({ background: "#ffffff" }).toBuffer()));
  const rendu = await sharp({ create: { width: colonnes * w, height: Math.ceil(images.length / colonnes) * h, channels: 3, background: "#808080" } })
    .composite(vignettes.map((input, i) => ({ input, left: (i % colonnes) * w, top: Math.floor(i / colonnes) * h })))
    .jpeg({ quality: 80 })
    .toBuffer();
  return rendu.toString("base64");
}

async function recevoirImage(adresse: string, dependances: DependancesReference): Promise<Buffer | null> {
  try {
    const { corps } = await ouvrir(lireAdresse(adresse), dependances);
    const octets = await lireCorps(corps, IMAGE_MAX);
    const { default: sharp } = await import("sharp");
    return await sharp(octets).rotate().toBuffer();
  } catch {
    return null;
  }
}

export async function voirReference(acteur: Acteur, saisie: unknown, dependances: DependancesReference = {}): Promise<Reference> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0].message);
  const { marqueId, images: donnees } = lu.data;
  await exigerAccesMarque(acteur, marqueId, "lecture");
  const url = lireAdresse(lu.data.url.replace(/^http:/i, "https:"));

  if (lu.data.video) {
    const { releve, planche } = await regarderExemple(marqueId, lu.data.video, dependances.exemple);
    return { origine: "vidéo regardée par l'ordinateur de l'agence", texte: "Vingt-quatre images de la vidéo, dans l'ordre, avec leur instant.", images: [], planche, releve };
  }

  let origine = "images données par l'appelant";
  let texte = "";
  let images = donnees;
  let octets: Buffer[] = [];
  if (donnees.length === 0) {
    const code = codeInstagram(url);
    const publiee = code ? await chezLeClient(marqueId, code, dependances.requeteur) : null;
    if (publiee) {
      origine = "publication Instagram du client";
      ({ texte, images } = publiee);
    } else if (SOCIAL.test(url.hostname)) {
      throw new ErreurMetier(
        "Ce réseau ne laisse pas le Planner lire cette publication, et elle n'est pas dans les comptes de ce client reliés par Meta. Lis-la avec Firecrawl (alexandria_library_read, fournisseur scrapecreators, « instagram/post » pour Instagram), puis rappelle voir_reference avec les adresses de ses images dans `images`, ou, pour une vidéo, celle de son fichier (`video_url`) dans `video`.",
      );
    } else if (genreExemple(url.toString()) === "video") {
      const planche = await recevoirImage(adressePlanche(url.toString()), dependances);
      if (!planche) throw new ErreurMetier("Cette vidéo jointe n'a pas pu être découpée en images : une personne doit la regarder et décrire ce qu'il faut en reprendre.");
      origine = "vidéo jointe à la demande";
      texte = "Douze images de la vidéo, dans l'ordre, avec leur instant. Le son n'est pas lu.";
      octets = [planche];
    } else {
      const reponse = await ouvrir(url, dependances);
      const corps = await lireCorps(reponse.corps, IMAGE_MAX);
      if ((reponse.enTetes["content-type"] ?? "").startsWith("image/")) {
        origine = "image";
        images = [url.toString()];
        octets = [corps];
      } else {
        origine = "page du web";
        ({ texte, images } = lirePage(corps.subarray(0, PAGE_MAX).toString("utf8"), url));
      }
    }
  }
  images = images.slice(0, IMAGES_MAX);
  if (octets.length === 0) octets = (await Promise.all(images.map((i) => recevoirImage(i, dependances)))).filter((o) => o !== null);
  if (images.length > 0 && octets.length === 0 && !texte) throw new ErreurMetier("Les images de ce lien n'ont pas pu être lues : elles ont peut-être expiré. Relis la publication pour avoir de nouvelles adresses.");
  const planche = await assembler(octets).catch(() => {
    throw new ErreurMetier("Ce lien ne donne pas une image lisible.");
  });
  return { origine, texte: texte.slice(0, TEXTE_MAX), images, planche };
}
