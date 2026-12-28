/**
 * Appliquer une amélioration sur un site WordPress (contrat, section 82), et
 * pouvoir remettre l'ancien contenu.
 *
 * Seuls changent : le titre et la description Google (Yoast), ou UNE phrase d'un
 * contenu existant (texte simple, Elementor, ou bloc de code Elementor hors menu,
 * en-tête, pied de page et formulaire). Jamais une page entière, le
 * design, un prix, un menu, un réglage ni une extension. Une phrase absente, ou
 * présente plusieurs fois, arrête tout : rien n'est deviné. Après écriture, le
 * site est relu ; s'il n'a pas gardé exactement ce qui était prévu, l'ancien
 * contenu est remis.
 */
import { ErreurMetier } from "@planner/lib/erreurs";
import { echapper, motsEntiers, parcourirElementor, placesDe, type Place } from "@planner/lib/referencement/fragment";
import { zonesDeContenu } from "@planner/lib/referencement/netlify";
import { memeAdresse } from "@planner/lib/referencement/page";
import type { Amelioration, Analyse, Retour } from "@planner/lib/referencement/regles";
import { appeler, ErreurWordpress, transportReel, type AccesWordpress, type Transport } from "@planner/lib/wordpress/api";

export type TypeContenu = "pages" | "posts" | "product";
export interface ContenuWordpress {
  type: TypeContenu;
  id: number;
}

interface Contenu {
  id: number;
  link: string;
  status: string;
  modified_gmt?: string;
  content?: { raw?: string };
  meta?: Record<string, unknown> | unknown[];
}

export const CHAMP_FERME =
  "Le site ne laisse pas encore modifier les titres et descriptions Google de cette sorte de page. Ajoute le petit réglage indiqué dans « Référencement du site », ou fais ce changement à la main dans WordPress.";
const CLE_YOAST = { titre: "_yoast_wpseo_title", description: "_yoast_wpseo_metadesc" } as const;
const NOM: Record<TypeContenu, string> = { pages: "pages", posts: "articles", product: "produits" };

const metaDe = (c: Contenu, cle: string): unknown => (c.meta && !Array.isArray(c.meta) ? c.meta[cle] : undefined);
const estElementor = (c: Contenu) => metaDe(c, "_elementor_edit_mode") === "builder" && typeof metaDe(c, "_elementor_data") === "string" && String(metaDe(c, "_elementor_data")).length > 2;

async function lire(acces: AccesWordpress, page: ContenuWordpress, transport: Transport): Promise<Contenu> {
  try {
    return await appeler<Contenu>(acces, `wp/v2/${page.type}/${page.id}`, { params: { context: "edit" } }, transport);
  } catch (erreur) {
    if (erreur instanceof ErreurWordpress && erreur.statut === 403) throw new ErreurMetier(`Le compte WordPress relié n'a pas le droit de modifier les ${NOM[page.type]} de ce site.`);
    throw erreur;
  }
}
const ecrire = (acces: AccesWordpress, page: ContenuWordpress, json: unknown, transport: Transport) =>
  appeler<Contenu>(acces, `wp/v2/${page.type}/${page.id}`, { params: { context: "edit" }, json }, transport);

/** Les titres et descriptions Google sont-ils ouverts à la clé, par sorte de contenu ? Lecture seule. */
export async function champsOuverts(acces: AccesWordpress, transport: Transport = transportReel): Promise<NonNullable<Analyse["champs"]>> {
  const ouvert = async (type: TypeContenu): Promise<boolean | null> => {
    try {
      const [un] = await appeler<Contenu[]>(acces, `wp/v2/${type}`, { params: { context: "edit", per_page: "1", _fields: "id,meta" } }, transport);
      return un ? metaDe(un, CLE_YOAST.titre) !== undefined && metaDe(un, CLE_YOAST.description) !== undefined : null;
    } catch (erreur) {
      if (erreur instanceof ErreurWordpress && erreur.statut === 404) return null;
      if (erreur instanceof ErreurWordpress && !erreur.passagere && !erreur.acces) return false;
      throw erreur;
    }
  };
  const [pages, posts, product] = await Promise.all([ouvert("pages"), ouvert("posts"), ouvert("product")]);
  return { pages: pages === true, posts: posts === true, product };
}

async function changerChamp(acces: AccesWordpress, page: ContenuWordpress, contenu: Contenu, ou: "titre" | "description", texte: string, transport: Transport): Promise<string> {
  const cle = CLE_YOAST[ou];
  const avant = metaDe(contenu, cle);
  if (avant === undefined) throw new ErreurMetier(CHAMP_FERME);
  const apres = await ecrire(acces, page, { meta: { [cle]: texte } }, transport);
  if (metaDe(apres, cle) !== texte) throw new ErreurMetier("WordPress n'a pas gardé ce texte : rien n'a changé dans Google.");
  return typeof avant === "string" ? avant : "";
}

type Remplacer = (code: string, riche: boolean, estCode: boolean) => { code: string; de: string; a: string }[];

/** Change une phrase, à un seul endroit, dans Elementor ou dans le texte de WordPress. */
async function changerContenu(acces: AccesWordpress, page: ContenuWordpress, contenu: Contenu, remplacer: Remplacer, transport: Transport): Promise<Retour> {
  const trouves: { code: string; de: string; a: string }[] = [];
  const absente = "Cette phrase n'est pas dans le contenu modifiable de la page (elle vient peut-être d'un modèle, ou une mise en forme la coupe) : choisis d'autres mots de la page.";
  const plusieurs = "Cette phrase apparaît plusieurs fois dans la page : choisis-en une plus longue.";

  if (estElementor(contenu)) {
    const brut = String(metaDe(contenu, "_elementor_data"));
    let donnees: unknown;
    try {
      donnees = JSON.parse(brut);
    } catch {
      throw new ErreurMetier("Le contenu Elementor de cette page n'est pas lisible : à faire à la main.");
    }
    parcourirElementor(
      donnees,
      (texte, riche, estCode) => {
        const r = remplacer(texte, riche, estCode);
        trouves.push(...r);
        return r.length === 1 ? r[0].code : texte;
      },
      true,
    );
    if (trouves.length === 0) throw new ErreurMetier(absente);
    if (trouves.length > 1) throw new ErreurMetier(plusieurs);
    const prevu = JSON.stringify(donnees);
    const apres = await ecrire(acces, page, { meta: { _elementor_data: prevu } }, transport);
    const garde = metaDe(apres, "_elementor_data");
    let fidele = false;
    try {
      fidele = typeof garde === "string" && JSON.stringify(JSON.parse(garde)) === prevu;
    } catch {
      // illisible : traité comme infidèle
    }
    if (!fidele) {
      await ecrire(acces, page, { meta: { _elementor_data: brut } }, transport);
      throw new ErreurMetier("Le site n'a pas gardé exactement le texte prévu : l'ancien contenu a été remis. À faire à la main.");
    }
    return { ou: "elementor", de: trouves[0].de, a: trouves[0].a };
  }

  const brut = contenu.content?.raw ?? "";
  trouves.push(...remplacer(brut, true, false));
  if (trouves.length === 0) throw new ErreurMetier(absente);
  if (trouves.length > 1) throw new ErreurMetier(plusieurs);
  const apres = await ecrire(acces, page, { content: trouves[0].code }, transport);
  if (!(apres.content?.raw ?? "").includes(trouves[0].a)) {
    await ecrire(acces, page, { content: brut }, transport);
    throw new ErreurMetier("Le site n'a pas gardé exactement le texte prévu : l'ancien contenu a été remis. À faire à la main.");
  }
  return { ou: "contenu", de: trouves[0].de, a: trouves[0].a };
}

/** Dans un bloc de code, une page entière peut être écrite : son menu, son pied de page et ses formulaires restent intouchables. */
function placesOuvertes(code: string, phrase: string, estCode: boolean): Place[] {
  if (!estCode) return placesDe(code, phrase);
  return zonesDeContenu(code).flatMap((z) => placesDe(code.slice(z.debut, z.fin), phrase).map((p) => ({ ...p, debut: p.debut + z.debut, fin: p.fin + z.debut })));
}

function exigerBonnePage(contenu: Contenu, adresse: string): void {
  if (contenu.status !== "publish") throw new ErreurMetier("Cette page n'est plus en ligne sur le site.");
  if (memeAdresse(contenu.link) !== memeAdresse(adresse)) throw new ErreurMetier("Cette page a changé d'adresse depuis la dernière analyse : relance l'analyse du site.");
}

export async function appliquerSurWordpress(
  acces: AccesWordpress,
  page: ContenuWordpress,
  c: Exclude<Amelioration, { type: "a_la_main" | "nouvelle_page" }>,
  transport: Transport = transportReel,
): Promise<Retour> {
  const contenu = await lire(acces, page, transport);
  exigerBonnePage(contenu, c.adresse);
  if (c.type === "titre_google") return { ou: "titre", de: await changerChamp(acces, page, contenu, "titre", c.texte, transport), a: c.texte };
  if (c.type === "description_google") return { ou: "description", de: await changerChamp(acces, page, contenu, "description", c.texte, transport), a: c.texte };

  const poser = (code: string, debut: number, fin: number, a: string) => ({ code: code.slice(0, debut) + a + code.slice(fin), de: code.slice(debut, fin), a });
  if (c.type === "texte") {
    return changerContenu(acces, page, contenu, (code, _riche, estCode) => placesOuvertes(code, c.avant, estCode).map((p) => poser(code, p.debut, p.fin, echapper(c.apres))), transport);
  }
  // Un lien se pose sur la première apparition seulement : les suivantes restent du texte.
  let pose = false;
  return changerContenu(
    acces,
    page,
    contenu,
    (code, riche, estCode) => {
      const p = riche && !pose ? placesOuvertes(code, c.phrase, estCode).find((x) => !x.dansLien && motsEntiers(code, x)) : undefined;
      if (!p) return [];
      pose = true;
      return [poser(code, p.debut, p.fin, `<a href="${echapper(c.vers)}">${code.slice(p.debut, p.fin)}</a>`)];
    },
    transport,
  );
}

/** Remet l'ancien contenu, seulement si personne n'a changé cet endroit depuis. */
export async function remettreSurWordpress(acces: AccesWordpress, page: ContenuWordpress, adresse: string, retour: Retour, transport: Transport = transportReel): Promise<void> {
  const contenu = await lire(acces, page, transport);
  exigerBonnePage(contenu, adresse);
  const change = "Cet endroit a été changé depuis dans WordPress : l'ancien texte n'a pas été remis, pour ne rien écraser.";
  if (retour.ou === "titre" || retour.ou === "description") {
    if (metaDe(contenu, CLE_YOAST[retour.ou]) !== retour.a) throw new ErreurMetier(change);
    await changerChamp(acces, page, contenu, retour.ou, retour.de, transport);
    return;
  }
  const places = (code: string) => {
    const r: { code: string; de: string; a: string }[] = [];
    for (let i = code.indexOf(retour.a); i >= 0; i = code.indexOf(retour.a, i + retour.a.length)) {
      r.push({ code: code.slice(0, i) + retour.de + code.slice(i + retour.a.length), de: retour.a, a: retour.de });
    }
    return r;
  };
  try {
    await changerContenu(acces, page, contenu, places, transport);
  } catch (erreur) {
    if (erreur instanceof ErreurMetier && !(erreur instanceof ErreurWordpress)) throw new ErreurMetier(change);
    throw erreur;
  }
}
