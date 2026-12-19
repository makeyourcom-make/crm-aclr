/**
 * Gabarits des pages d'un blog (contrat, section 24).
 *
 * Un gabarit est le HTML d'une page du site du client, où des repères disent où
 * poser l'article. Le Planner remplit les repères ; tout le reste (en-tête,
 * menu, pied de page, feuilles de style du site) est rendu tel quel.
 *
 *   {{titre}}            valeur échappée (texte ou attribut)
 *   {{json:titre}}       valeur pour un bloc de données JSON (entre guillemets déjà écrits)
 *   {{corps}}            le corps de l'article, en HTML (seul repère non échappé)
 *   {{#image}}…{{/image}}    partie gardée seulement si la valeur existe
 *   {{^image}}…{{/image}}    partie gardée seulement si elle manque
 *   {{#articles}}…{{/articles}}  partie répétée pour chaque article (page de liste)
 *
 * Repères d'un article : titre, titre_google, description, resume, corps,
 * categorie, image, image_description, date (7 décembre 2026), date_iso
 * (2026-12-07), minutes, adresse (adresse complète de l'article), rubrique
 * (adresse de la liste), site (nom du site).
 *
 * Fichier pur.
 */
import { echapper } from "@planner/lib/blog/mise-en-forme";

export type Valeurs = Record<string, string | null | undefined>;

/** Repères rendus sans échappement : du HTML déjà sûr, fabriqué par le Planner. */
const SANS_ECHAPPEMENT = new Set(["corps"]);

/** Texte pour une chaîne JSON posée dans une balise `<script>` : jamais de « < » ni de fin de chaîne. */
function pourJson(texte: string): string {
  return JSON.stringify(texte).slice(1, -1).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function remplirValeurs(gabarit: string, valeurs: Valeurs): string {
  const avecConditions = gabarit.replace(
    /\{\{([#^])([a-z_]+)\}\}([\s\S]*?)\{\{\/\2\}\}/g,
    (_tout, signe: string, nom: string, contenu: string) => {
      const presente = Boolean(valeurs[nom]);
      return (signe === "#") === presente ? contenu : "";
    },
  );
  return avecConditions.replace(/\{\{(json:)?([a-z_]+)\}\}/g, (_tout, json: string | undefined, nom: string) => {
    const valeur = valeurs[nom] ?? "";
    // Une valeur ne peut jamais faire apparaître un repère : « {{ » y est écrit autrement.
    if (json) return pourJson(valeur).replace(/\{\{/g, "{\u007b");
    return (SANS_ECHAPPEMENT.has(nom) ? valeur : echapper(valeur)).replace(/\{\{/g, "{&#123;");
  });
}

/** Remplit un gabarit de page d'article (ou tout gabarit sans liste). */
export function remplir(gabarit: string, valeurs: Valeurs): string {
  return remplirValeurs(gabarit, valeurs);
}

/**
 * Remplit un gabarit de liste : la partie `{{#articles}}…{{/articles}}` est
 * répétée pour chaque article, `{{^articles}}…{{/articles}}` n'est gardée que
 * s'il n'y en a aucun, et le reste reçoit les valeurs de la page.
 */
export function remplirListe(gabarit: string, page: Valeurs, articles: readonly Valeurs[]): string {
  const avecListe = gabarit
    .replace(/\{\{#articles\}\}([\s\S]*?)\{\{\/articles\}\}/g, (_tout, modele: string) =>
      articles.map((article) => remplirValeurs(modele, { ...page, ...article })).join(""),
    )
    .replace(/\{\{\^articles\}\}([\s\S]*?)\{\{\/articles\}\}/g, (_tout, contenu: string) =>
      articles.length === 0 ? contenu : "",
    );
  return remplirValeurs(avecListe, page);
}

/** Repères qu'un gabarit d'article doit porter pour être accepté. */
export const REPERES_OBLIGATOIRES_ARTICLE = ["titre", "corps"] as const;

/** Ce qui manque à un gabarit d'article, en clair ; liste vide s'il est bon. */
export function defautsGabaritArticle(gabarit: string): string[] {
  const defauts: string[] = [];
  for (const repere of REPERES_OBLIGATOIRES_ARTICLE) {
    if (!gabarit.includes(`{{${repere}}}`)) defauts.push(`Le gabarit de l'article ne contient pas le repère {{${repere}}}.`);
  }
  return defauts;
}

/** Ce qui manque à un gabarit de liste, en clair ; liste vide s'il est bon. */
export function defautsGabaritListe(gabarit: string): string[] {
  return /\{\{#articles\}\}[\s\S]*?\{\{\/articles\}\}/.test(gabarit)
    ? []
    : ["Le gabarit de la liste ne contient pas la partie {{#articles}} … {{/articles}}."];
}

const STYLE_DE_BASE = `
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #16203a; background: #f6f7fb; line-height: 1.65; }
    a { color: #1d4ed8; }
    header.site, footer.site { background: #fff; border-bottom: 1px solid #e4e7ef; padding: 18px 20px; }
    footer.site { border-top: 1px solid #e4e7ef; border-bottom: 0; color: #5d6780; font-size: 14px; text-align: center; margin-top: 56px; }
    header.site a { font-weight: 800; color: inherit; text-decoration: none; }
    main { max-width: 760px; margin: 0 auto; padding: 36px 20px 0; }
    h1 { font-size: clamp(1.9rem, 4vw, 2.6rem); line-height: 1.15; margin: 10px 0 12px; text-wrap: balance; }
    h2 { font-size: 1.5rem; line-height: 1.25; margin: 2em 0 0.5em; }
    h3 { font-size: 1.2rem; margin: 1.6em 0 0.4em; }
    p.meta { color: #5d6780; font-size: 15px; margin: 0 0 24px; }
    .rubrique { display: inline-block; font-size: 13px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #1d4ed8; }
    img { max-width: 100%; height: auto; border-radius: 12px; }
    figure { margin: 28px 0; }
    blockquote { margin: 24px 0; padding: 4px 20px; border-left: 4px solid #c7d2fe; color: #33405e; }
    hr { border: 0; border-top: 1px solid #e4e7ef; margin: 36px 0; }
    ul.articles { list-style: none; margin: 28px 0 0; padding: 0; display: grid; gap: 18px; }
    ul.articles li { background: #fff; border: 1px solid #e4e7ef; border-radius: 14px; padding: 20px; }
    ul.articles h2 { margin: 6px 0 8px; font-size: 1.3rem; }
    ul.articles h2 a { color: inherit; text-decoration: none; }
    ul.articles p { margin: 0 0 8px; }`;

/** Gabarit de secours d'un article : page sobre et autonome, tant que le site n'a pas fourni le sien. */
export const GABARIT_ARTICLE_DE_BASE = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{{titre_google}}{{#site}} - {{site}}{{/site}}</title>
  <meta name="description" content="{{description}}">
  <link rel="canonical" href="{{adresse}}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="{{titre_google}}">
  <meta property="og:description" content="{{description}}">
  <meta property="og:url" content="{{adresse}}">
  {{#image}}<meta property="og:image" content="{{image}}">
  <meta name="twitter:card" content="summary_large_image">{{/image}}
  <meta property="article:published_time" content="{{date_iso}}">
  <script type="application/ld+json">
  {"@context":"https://schema.org","@type":"BlogPosting","headline":"{{json:titre}}","description":"{{json:description}}","datePublished":"{{json:date_iso}}","mainEntityOfPage":"{{json:adresse}}"{{#image}},"image":"{{json:image}}"{{/image}}}
  </script>
  <style>${STYLE_DE_BASE}
  </style>
</head>
<body>
  <header class="site"><a href="{{rubrique}}/">{{#site}}{{site}} · {{/site}}Actualités</a></header>
  <main>
    <article>
      {{#categorie}}<span class="rubrique">{{categorie}}</span>{{/categorie}}
      <h1>{{titre}}</h1>
      <p class="meta">Publié le <time datetime="{{date_iso}}">{{date}}</time> · {{minutes}} min de lecture</p>
      {{#image}}<figure><img src="{{image}}" alt="{{image_description}}"></figure>{{/image}}
      {{corps}}
    </article>
  </main>
  <footer class="site"><a href="{{rubrique}}/">Tous les articles</a></footer>
</body>
</html>
`;

/** Gabarit de secours de la liste des articles. */
export const GABARIT_LISTE_DE_BASE = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Actualités{{#site}} - {{site}}{{/site}}</title>
  <meta name="description" content="Les derniers articles{{#site}} de {{site}}{{/site}}.">
  <link rel="canonical" href="{{rubrique}}/">
  <style>${STYLE_DE_BASE}
  </style>
</head>
<body>
  <header class="site"><a href="{{rubrique}}/">{{#site}}{{site}} · {{/site}}Actualités</a></header>
  <main>
    <h1>Actualités</h1>
    <ul class="articles">
      {{#articles}}<li>
        {{#categorie}}<span class="rubrique">{{categorie}}</span>{{/categorie}}
        <h2><a href="{{adresse}}">{{titre}}</a></h2>
        <p>{{resume}}</p>
        <p class="meta"><time datetime="{{date_iso}}">{{date}}</time> · {{minutes}} min de lecture</p>
      </li>{{/articles}}
    </ul>
    {{^articles}}<p>Le premier article arrive bientôt.</p>{{/articles}}
  </main>
  <footer class="site">{{site}}</footer>
</body>
</html>
`;
