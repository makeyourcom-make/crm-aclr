/**
 * Créer une page de référencement sur le site d'un client (contrat, section 88),
 * d'après une page existante, avec son lien dans le pied de page ; et la retirer.
 *
 * WordPress : la page naît en brouillon, elle est relue, puis publiée ; au
 * moindre écart, elle reste en brouillon. Netlify : la page, les pieds de page et
 * le plan du site partent en une seule mise en ligne, contrôlée sur une copie.
 */
import { randomBytes } from "node:crypto";

import { ErreurMetier } from "@planner/lib/erreurs";
import { fichierDeLaPage, lireEnLigne, lireFichier, publierFichiers, type AccesNetlify, type EnLigne } from "@planner/lib/netlify/api";
import {
  ajouterAuPied,
  ajouterAuPiedHtml,
  ajouterAuPlan,
  codesElementor,
  defautsDeLaPage,
  enTeteDeLaPage,
  remplacerCodes,
  remplirModele,
  retirerDuPied,
  retirerDuPiedHtml,
  retirerDuPlan,
  sansDonneesGoogle,
  textesDuModele,
  type LienPied,
  type TexteModele,
} from "@planner/lib/referencement/nouvelle-page";
import { zonesDeContenu } from "@planner/lib/referencement/netlify";
import { comparable, lirePage, memeAdresse } from "@planner/lib/referencement/page";
import { correspond, pageProtegee, PAGES_PAR_MOIS, type Amelioration, type EtatReferencement, type PageSuivie, type Retour } from "@planner/lib/referencement/regles";
import { parGroupes, type LireAdresse } from "@planner/lib/referencement/site";
import { appeler, ErreurWordpress, transportReel, type AccesWordpress, type Transport } from "@planner/lib/wordpress/api";

const PAGES_MAX = 300;

export type NouvellePage = Extract<Amelioration, { type: "nouvelle_page" }>;
export interface Lieu {
  adresse: string;
  acces: AccesWordpress | null;
  netlify: AccesNetlify | null;
}
interface Outils {
  lire: LireAdresse;
  transport?: Transport;
  attendre?: (ms: number) => Promise<void>;
}

const slugDe = (adresse: string) => new URL(adresse).pathname.replace(/^\/|\/$/g, "");
const EN_COURS = "Une page à cette adresse existe déjà sur le site.";

// ───────────────────────── Modèle ─────────────────────────

interface PageWp {
  id: number;
  link: string;
  slug: string;
  status: string;
  template?: string;
  featured_media?: number;
  title?: { raw?: string };
  content?: { raw?: string };
  meta?: Record<string, unknown> | unknown[];
}
const meta = (p: PageWp, cle: string) => (p.meta && !Array.isArray(p.meta) ? p.meta[cle] : undefined);
const YOAST = { titre: "_yoast_wpseo_title", description: "_yoast_wpseo_metadesc" } as const;

interface Modele {
  codes: string[];
  wp: { page: PageWp; elementor: unknown | null } | null;
  html: string | null;
}

function elementorDe(p: PageWp): unknown | null {
  const brut = meta(p, "_elementor_data");
  if (meta(p, "_elementor_edit_mode") !== "builder" || typeof brut !== "string" || brut.length < 3) return null;
  try {
    return JSON.parse(brut);
  } catch {
    throw new ErreurMetier("Le contenu Elementor de cette page n'est pas lisible : choisis un autre modèle.");
  }
}

async function chargerModele(lieu: Lieu, page: PageSuivie, outils: Outils, site?: EnLigne): Promise<Modele> {
  if (new URL(page.adresse).pathname === "/") throw new ErreurMetier("L'accueil ne sert pas de modèle : choisis une page de service ou de commune.");
  if (lieu.netlify) {
    const enLigne = site ?? (await lireEnLigne(lieu.netlify, outils));
    const fichier = fichierDeLaPage(enLigne.fichiers, page.adresse);
    if (!fichier) throw new ErreurMetier("Cette page n'est pas un fichier du site : choisis un autre modèle.");
    const html = await lireFichier(lieu.netlify, enLigne, fichier, outils);
    if (/<form\b/i.test(html)) throw new ErreurMetier("Cette page contient un formulaire : choisis un autre modèle.");
    return { codes: zonesDeContenu(html).map((z) => sansDonneesGoogle(html.slice(z.debut, z.fin))), wp: null, html };
  }
  if (!lieu.acces) throw new ErreurMetier("Le site n'est pas connecté : aucune page ne peut y être créée.");
  if (page.type !== "pages" || !page.id) throw new ErreurMetier("Le modèle doit être une page du site, pas un article ni un produit.");
  const wp = await appeler<PageWp>(lieu.acces, `wp/v2/pages/${page.id}`, { params: { context: "edit" } }, outils.transport);
  if (wp.status !== "publish" || memeAdresse(wp.link) !== memeAdresse(page.adresse)) throw new ErreurMetier("Cette page a changé depuis la dernière analyse : relance l'analyse du site.");
  const elementor = elementorDe(wp);
  const codes = elementor ? codesElementor(elementor) : [wp.content?.raw ?? ""];
  return { codes: codes.map(sansDonneesGoogle), wp: { page: wp, elementor }, html: null };
}

/** Les textes d'une page qui peut servir de modèle, numérotés. */
export async function lireModele(lieu: Lieu, page: PageSuivie, outils: Outils): Promise<TexteModele[]> {
  const textes = textesDuModele((await chargerModele(lieu, page, outils)).codes);
  if (textes.length < 5) throw new ErreurMetier("Cette page a trop peu de textes modifiables pour servir de modèle.");
  return textes;
}

// ───────────────────────── Contrôles ─────────────────────────

/** Pages créées (ou en route) pendant ce mois. */
export function pagesDuMois(e: EtatReferencement, maintenant: Date): number {
  const mois = maintenant.toISOString().slice(0, 7);
  return e.modifs.filter((m) => m.changement.type === "nouvelle_page" && ["a_valider", "validee", "appliquee", "a_verifier"].includes(m.statut) && (m.appliqueLe ?? m.creeLe).startsWith(mois)).length;
}

/** Refuse une page de trop, sans vraie recherche, ou qui en copie une autre. */
export async function controlerPage(lieu: Lieu, c: NouvellePage, e: EtatReferencement, page: PageSuivie, vises: readonly string[], maintenant: Date, outils: Outils): Promise<void> {
  if (!e.analyse) throw new ErreurMetier("Analyse d'abord le site.");
  if (pagesDuMois(e, maintenant) >= PAGES_PAR_MOIS) throw new ErreurMetier(`${PAGES_PAR_MOIS} pages au plus par mois : attends le mois prochain.`);
  const origine = new URL(lieu.adresse).origin;
  const jumelle = e.modifs.find((m) => m.changement.type === "nouvelle_page" && m.statut !== "echec" && (memeAdresse(m.changement.adresse) === memeAdresse(c.adresse) || comparable(m.changement.recherche) === comparable(c.recherche)));
  if (jumelle) throw new ErreurMetier("Une page pour cette recherche ou à cette adresse a déjà été proposée, créée ou refusée.");
  if (!c.adresse.startsWith(`${origine}/`) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slugDe(c.adresse)) || !c.adresse.endsWith("/")) {
    throw new ErreurMetier(`L'adresse de la page s'écrit ${origine}/des-mots-simples/ (minuscules, sans accent).`);
  }
  if (pageProtegee(c.adresse)) throw new ErreurMetier("Cette adresse est réservée (panier, paiement, compte ou texte légal).");
  const cherchee = [...vises, ...e.analyse.opportunites.map((o) => o.recherche)].find((m) => comparable(m) === comparable(c.recherche));
  if (!cherchee) throw new ErreurMetier("Une page se crée seulement pour un mot-clé visé ou une vraie recherche de l'analyse (`opportunites`), écrit exactement pareil.");
  const deja = e.analyse.pages.find((p) => p.statut === 200 && !p.noindex && correspond(c.recherche, `${p.titre} ${p.h1.join(" ")}`));
  if (deja) throw new ErreurMetier(`Une page répond déjà à cette recherche : ${deja.adresse}. Améliore-la, au lieu d'en créer une qui lui ferait concurrence.`);
  if ((await outils.lire(c.adresse)).statut === 200) throw new ErreurMetier(EN_COURS);

  const modele = await chargerModele(lieu, page, outils);
  const sources = await Promise.all(c.sources.map((a) => (memeAdresse(a).split("/")[0] === memeAdresse(origine) ? outils.lire(a) : Promise.reject(new ErreurMetier("Une page source doit être sur le site du client.")))));
  const textes = textesDuModele(modele.codes);
  const connu = [...textes.map((t) => t.texte), ...sources.map((s) => lirePage(s.corps, s.arrivee).texte)].join("\n");
  const defauts = defautsDeLaPage(textes, c.textes, connu, c.recherche, c.titre);
  if (defauts.length) throw new ErreurMetier(defauts.join(" "));
}

// ───────────────────────── WordPress ─────────────────────────

const PIED_ELEMENTOR = /data-elementor-type=["']footer["'][^>]*?data-elementor-id=["'](\d+)["']/;

async function chargerPied(acces: AccesWordpress, lieu: Lieu, outils: Outils) {
  const accueil = await outils.lire(`${new URL(lieu.adresse).origin}/`);
  const id = PIED_ELEMENTOR.exec(accueil.corps)?.[1];
  if (!id) throw new ErreurMetier("Le pied de page de ce site n'est pas fait avec Elementor : la page n'a pas été créée. À faire à la main.");
  const pied = await appeler<PageWp>(acces, `wp/v2/elementor_library/${id}`, { params: { context: "edit" } }, outils.transport);
  const brut = meta(pied, "_elementor_data");
  if (typeof brut !== "string") throw new ErreurMetier("Le site ne laisse pas lire son pied de page : la page n'a pas été créée. À faire à la main.");
  return { chemin: `wp/v2/elementor_library/${id}`, brut, donnees: JSON.parse(brut) as unknown };
}

const memesDonnees = (garde: unknown, prevu: string) => {
  try {
    return typeof garde === "string" && JSON.stringify(JSON.parse(garde)) === prevu;
  } catch {
    return false;
  }
};

/** Écrit le pied de page, le relit, et remet l'ancien si le site l'a abîmé. */
async function ecrirePied(acces: AccesWordpress, pied: { chemin: string; brut: string }, donnees: unknown, outils: Outils): Promise<void> {
  const prevu = JSON.stringify(donnees);
  if (prevu === JSON.stringify(JSON.parse(pied.brut))) return;
  const ecrire = (data: string) => appeler<PageWp>(acces, pied.chemin, { params: { context: "edit" }, json: { meta: { _elementor_data: data } } }, outils.transport);
  if (memesDonnees(meta(await ecrire(prevu), "_elementor_data"), prevu)) return;
  await ecrire(pied.brut);
  throw new ErreurMetier("Le site n'a pas gardé exactement le pied de page prévu : l'ancien a été remis.");
}

async function creerSurWordpress(acces: AccesWordpress, lieu: Lieu, c: NouvellePage, modele: Modele, outils: Outils): Promise<Retour> {
  const { page, elementor } = modele.wp!;
  // Le pied de page d'abord vérifié : sans endroit sûr pour le lien, aucune page ne naît.
  const pied = await chargerPied(acces, lieu, outils);
  if (!ajouterAuPied(pied.donnees, { libelle: c.lienPied, adresse: c.adresse }, randomBytes(4).toString("hex").slice(0, 7))) {
    throw new ErreurMetier("Aucun endroit sûr pour le lien dans le pied de page (hors menus) : la page n'a pas été créée.");
  }
  const envoyer = (chemin: string, json: unknown) => appeler<PageWp>(acces, chemin, { params: { context: "edit" }, json }, outils.transport);
  const slug = slugDe(c.adresse);
  const memes = await appeler<PageWp[]>(acces, "wp/v2/pages", { params: { context: "edit", slug, status: "publish,draft,pending,private,future" } }, outils.transport);
  // Seul un brouillon laissé par un essai interrompu se reprend.
  const reprise = memes.find((p) => p.status === "draft" && p.title?.raw === c.nom);
  if (memes.length && !reprise) throw new ErreurMetier(EN_COURS);

  const codes = remplirModele(modele.codes, c.textes);
  let contenu = codes[0];
  let donnees: string | null = null;
  if (elementor) {
    const copie = structuredClone(elementor);
    remplacerCodes(copie, codes);
    donnees = JSON.stringify(copie);
    contenu = "";
  }
  const corps = {
    title: c.nom,
    slug,
    status: "draft",
    template: page.template ?? "",
    ...(page.featured_media ? { featured_media: page.featured_media } : {}),
    comment_status: "closed",
    content: contenu,
    meta: {
      [YOAST.titre]: c.titre,
      [YOAST.description]: c.description,
      ...(donnees ? { _elementor_edit_mode: "builder", _elementor_template_type: "wp-page", _elementor_data: donnees } : {}),
    },
  };
  const nee = await envoyer(reprise ? `wp/v2/pages/${reprise.id}` : "wp/v2/pages", corps);
  const chemin = `wp/v2/pages/${nee.id}`;
  const fidele =
    meta(nee, YOAST.titre) === c.titre &&
    meta(nee, YOAST.description) === c.description &&
    (donnees ? meta(nee, "_elementor_edit_mode") === "builder" && memesDonnees(meta(nee, "_elementor_data"), donnees) : (nee.content?.raw ?? "").trim() === contenu.trim());
  if (!fidele) throw new ErreurMetier("Le site n'a pas gardé exactement la page prévue : elle reste en brouillon dans WordPress, rien n'est en ligne.");

  const enBrouillon = () => envoyer(chemin, { status: "draft" });
  const publiee = await envoyer(chemin, { status: "publish" });
  if (memeAdresse(publiee.link) !== memeAdresse(c.adresse)) {
    await enBrouillon();
    throw new ErreurMetier("WordPress a donné une autre adresse à la page : elle reste en brouillon, rien n'est en ligne.");
  }
  try {
    // Un « ? » neuf évite la copie « page introuvable » qu'un cache aurait gardée.
    const vue = await outils.lire(`${c.adresse}?myc=${nee.id}`);
    const lue = lirePage(vue.corps, vue.arrivee);
    if (vue.statut !== 200 || lue.noindex || lue.mots < 150) throw new ErreurMetier("La page ne s'affiche pas correctement sur le site : elle a été remise en brouillon.");
    await ecrirePied(acces, pied, pied.donnees, outils);
  } catch (erreur) {
    await enBrouillon();
    throw erreur;
  }
  return { ou: "page", de: c.adresse, a: String(nee.id) };
}

/** Un lien peut-il se poser dans le pied de page ? Lecture seule : null si oui, sinon la raison. */
export async function piedPret(lieu: Lieu, outils: Outils): Promise<string | null> {
  const essai: LienPied = { libelle: "Essai", adresse: `${new URL(lieu.adresse).origin}/essai-make-your-com/` };
  try {
    if (lieu.netlify) {
      const site = await lireEnLigne(lieu.netlify, outils);
      return ajouterAuPiedHtml(await lireFichier(lieu.netlify, site, "/index.html", outils), essai) ? null : "Aucune liste de liens dans le pied de page.";
    }
    if (!lieu.acces) return "Le site n'est pas connecté.";
    return ajouterAuPied((await chargerPied(lieu.acces, lieu, outils)).donnees, essai, "essai00") ? null : "Aucun endroit sûr dans le pied de page (hors menus).";
  } catch (erreur) {
    if (erreur instanceof ErreurMetier) return erreur.message;
    throw erreur;
  }
}

// ───────────────────────── Netlify ─────────────────────────

/** Les pages du site qui portent le pied de page. La page d'erreur ne compte pas. */
async function lirePages(acces: AccesNetlify, site: EnLigne, outils: Outils): Promise<[string, string][]> {
  const fichiers = Object.keys(site.fichiers).filter((f) => f.endsWith(".html") && f !== "/404.html");
  // Le pied de page change partout : au-delà, le passage n'aurait pas le temps de finir.
  if (fichiers.length > PAGES_MAX) throw new ErreurMetier(`Ce site compte ${fichiers.length} pages : une page nouvelle s'y ajoute dans le code du site.`);
  return parGroupes(fichiers, 5, async (f): Promise<[string, string]> => [f, await lireFichier(acces, site, f, outils)]);
}

async function creerSurNetlify(acces: AccesNetlify, c: NouvellePage, page: PageSuivie, outils: Outils): Promise<Retour> {
  const site = await lireEnLigne(acces, outils);
  const fichier = `/${slugDe(c.adresse)}/index.html`;
  if (fichierDeLaPage(site.fichiers, c.adresse)) throw new ErreurMetier(EN_COURS);
  const { html, codes } = await chargerModele({ adresse: c.adresse, acces: null, netlify: acces }, page, outils, site);
  // De la dernière zone à la première : les places d'avant restent justes.
  const zones = zonesDeContenu(html!);
  const pleines = remplirModele(codes, c.textes);
  let corps = html!;
  for (let i = zones.length - 1; i >= 0; i--) corps = corps.slice(0, zones[i].debut) + pleines[i] + corps.slice(zones[i].fin);
  const nouvelle = enTeteDeLaPage(corps, { modele: page.adresse, adresse: c.adresse, titre: c.titre, description: c.description });

  const lien: LienPied = { libelle: c.lienPied, adresse: c.adresse };
  const changements: Record<string, string> = {};
  for (const [f, avant] of await lirePages(acces, site, outils)) {
    const apres = ajouterAuPiedHtml(avant, lien);
    if (apres !== null && apres !== avant) changements[f] = apres;
  }
  if (!changements["/index.html"]) throw new ErreurMetier("Aucun endroit sûr pour le lien dans le pied de page : la page n'a pas été créée.");
  changements[fichier] = ajouterAuPiedHtml(nouvelle, lien) ?? nouvelle;
  if (site.fichiers["/sitemap.xml"]) changements["/sitemap.xml"] = ajouterAuPlan(await lireFichier(acces, site, "/sitemap.xml", outils), c.adresse, new Date().toISOString().slice(0, 10));
  await publierFichiers(acces, site, changements, `Make Your Com : nouvelle page ${new URL(c.adresse).pathname}`, outils);
  return { ou: "page", de: c.adresse, a: fichier };
}

// ───────────────────────── Créer et retirer ─────────────────────────

export async function creerPage(lieu: Lieu, c: NouvellePage, page: PageSuivie, outils: Outils): Promise<Retour> {
  if (c.textes.length === 0) throw new ErreurMetier("Les textes de cette page n'ont pas été gardés : propose-la de nouveau.");
  if (lieu.netlify) return creerSurNetlify(lieu.netlify, c, page, outils);
  if (!lieu.acces) throw new ErreurMetier("Le site n'est pas connecté : aucune page ne peut y être créée.");
  return creerSurWordpress(lieu.acces, lieu, c, await chargerModele(lieu, page, outils), { ...outils, transport: outils.transport ?? transportReel });
}

/** Retire la page et son lien. Sur WordPress, elle redevient un brouillon : rien n'est effacé. */
export async function retirerPage(lieu: Lieu, retour: Retour, outils: Outils): Promise<void> {
  if (lieu.netlify) {
    const site = await lireEnLigne(lieu.netlify, outils);
    const changements: Record<string, string | null> = { [retour.a]: null };
    for (const [f, avant] of await lirePages(lieu.netlify, site, outils)) {
      const apres = retirerDuPiedHtml(avant, retour.de);
      if (f !== retour.a && apres !== avant) changements[f] = apres;
    }
    if (site.fichiers["/sitemap.xml"]) changements["/sitemap.xml"] = retirerDuPlan(await lireFichier(lieu.netlify, site, "/sitemap.xml", outils), retour.de);
    return publierFichiers(lieu.netlify, site, changements, `Make Your Com : page retirée ${new URL(retour.de).pathname}`, outils);
  }
  if (!lieu.acces) throw new ErreurMetier("Le site n'est plus connecté : retire la page à la main.");
  const pied = await chargerPied(lieu.acces, lieu, outils);
  retirerDuPied(pied.donnees, retour.de);
  await ecrirePied(lieu.acces, pied, pied.donnees, outils);
  try {
    await appeler<PageWp>(lieu.acces, `wp/v2/pages/${retour.a}`, { params: { context: "edit" }, json: { status: "draft" } }, outils.transport);
  } catch (erreur) {
    // Déjà supprimée dans WordPress : il ne reste rien à retirer.
    if (!(erreur instanceof ErreurWordpress) || erreur.statut !== 404) throw erreur;
  }
}
