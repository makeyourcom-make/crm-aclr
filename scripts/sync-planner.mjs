/**
 * Recopie le MYC Planner dans le CRM (rubrique « Production », sous /planner).
 *
 *   node scripts/sync-planner.mjs [chemin du Planner]
 *
 * Source par défaut : ../Planner. Le script est REJOUABLE : il efface puis
 * recopie les dossiers générés, en adaptant le code au CRM :
 *   - imports   @/lib, @/components, @/types  ->  @planner/...
 *               @/app/(app)/X, @/app/(client)/X -> @/app/(app)/planner/X
 *               @prisma/client                 -> @myc/planner-prisma (client généré dans node_modules)
 *               @/auth                         -> @planner/auth-crm (session du CRM)
 *   - adresses  "/clients", "/publications"…   -> "/planner/clients"…
 *               "/api/medias"…                  -> "/api/planner/medias"…
 *               connexions Google / Meta        -> restent sur planner.makeyourcom.ch
 *   - variables process.env.X                  -> process.env.PLANNER_X
 *
 * Ce qui reste dans le Planner (moteur, poste, cron, MCP, liens /p, blog) n'est
 * pas copié : il continue de tourner sur planner.makeyourcom.ch, sur la même base.
 *
 * Les fichiers écrits à la main pour le CRM ne sont jamais effacés :
 * planner/auth-crm.ts, app/(app)/planner/layout.tsx, app/(app)/planner/crm-*.
 * Après la copie, les retouches de PATCHS (ci-dessous) sont appliquées ; une
 * retouche qui ne trouve plus son texte arrête le script (à revoir à la main).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CRM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.resolve(process.argv[2] ?? path.join(CRM, "..", "Planner"));

const ORIGINE_PLANNER = "https://planner.makeyourcom.ch";

/** Racines des pages de l'équipe du Planner, servies sous /planner dans le CRM. */
const RACINES = [
  "calendrier-marketing",
  "calendrier",
  "clients",
  "publications",
  "statistiques",
  "espace",
  "connexions",
  "equipe",
  "medias",
  "reglages",
  "activites",
];

/** Routes API recopiées (appelées par les écrans) ; les autres restent au Planner. */
const API_COPIEES = ["medias", "statistiques", "blog/apercu", "poste/preuve"];
/** Routes API qui restent au Planner (connexions OAuth : leurs adresses de retour y sont déclarées). */
const API_DISTANTES = ["google/connexion", "meta/connexion"];

/** Variables d'environnement du Planner, préfixées PLANNER_ dans le CRM. */
const ENV_GARDEES = new Set(["NODE_ENV", "VITEST", "APPDATA", "VERCEL", "VERCEL_ENV", "VERCEL_URL", "NEXT_RUNTIME"]);

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function estTest(rel) {
  return /(^|[\\/])__tests__([\\/]|$)/.test(rel) || /\.test\.tsx?$/.test(rel);
}

function adapter(code) {
  let s = code.replace(/\r\n/g, "\n");
  // Imports.
  s = s.replace(/(["'])@\/lib\//g, "$1@planner/lib/");
  s = s.replace(/(["'])@\/components\//g, "$1@planner/components/");
  s = s.replace(/(["'])@\/types\//g, "$1@planner/types/");
  s = s.replace(/(["'])@\/app\/\(app\)\//g, "$1@/app/(app)/planner/");
  s = s.replace(/(["'])@\/app\/\(client\)\//g, "$1@/app/(app)/planner/");
  s = s.replace(/(["'])@\/auth\1/g, "$1@planner/auth-crm$1");
  s = s.replace(/(["'])@prisma\/client(\/[^"']*)?\1/g, (_m, q, sous) => `${q}@myc/planner-prisma${sous ?? ""}${q}`);

  // Routes API.
  for (const r of API_DISTANTES) {
    s = s.replace(new RegExp(`(["\`'])/api/${r}`, "g"), `$1${ORIGINE_PLANNER}/api/${r}`);
  }
  for (const r of API_COPIEES) {
    s = s.replace(new RegExp(`(["\`'])/api/${r}`, "g"), `$1/api/planner/${r}`);
  }

  // Pages : "/clients", "/clients/…", "/clients?…", "/clients#…".
  const racines = RACINES.map((r) => r.replace(/-/g, "\\-")).join("|");
  s = s.replace(new RegExp(`(["\`'])/(${racines})(?=["\`'/?#$])`, "g"), "$1/planner/$2");

  // Accueil de l'équipe : "/" devient "/planner".
  s = s.replace(/\b(revalidatePath|redirect)\((["'`])\/\2/g, "$1($2/planner$2");

  // Variables d'environnement.
  s = s.replace(/process\.env\.([A-Z][A-Z0-9_]*)/g, (m, nom) =>
    ENV_GARDEES.has(nom) || nom.startsWith("PLANNER_") ? m : `process.env.PLANNER_${nom}`,
  );
  return s;
}

function copier(src, dest, { filtre = () => true } = {}) {
  if (!fs.existsSync(src)) return 0;
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name);
    const b = path.join(dest, e.name);
    const rel = path.relative(SRC, a);
    if (estTest(rel) || !filtre(rel, e)) continue;
    if (e.isDirectory()) {
      n += copier(a, b, { filtre });
    } else {
      fs.mkdirSync(dest, { recursive: true });
      if (/\.(tsx?|mjs|cjs|js)$/.test(e.name)) {
        fs.writeFileSync(b, adapter(fs.readFileSync(a, "utf8")));
      } else {
        fs.copyFileSync(a, b);
      }
      n += 1;
    }
  }
  return n;
}

if (!fs.existsSync(path.join(SRC, "prisma", "schema.prisma"))) {
  console.error(`Planner introuvable : ${SRC}`);
  process.exit(1);
}

const P = path.join(CRM, "planner");
const PAGES = path.join(CRM, "app", "(app)", "planner");
const API = path.join(CRM, "app", "api", "planner");

for (const d of ["lib", "components", "types"]) rmrf(path.join(P, d));
// Les pages générées : on garde le layout et les fichiers écrits pour le CRM (« _crm »).
if (fs.existsSync(PAGES)) {
  for (const e of fs.readdirSync(PAGES)) {
    if (e === "layout.tsx" || e.startsWith("crm-")) continue;
    rmrf(path.join(PAGES, e));
  }
}
rmrf(API);

const compte = {};
compte.lib = copier(path.join(SRC, "lib"), path.join(P, "lib"));
compte.components = copier(path.join(SRC, "components"), path.join(P, "components"));
compte.types = copier(path.join(SRC, "types"), path.join(P, "types"), {
  filtre: (rel) => !/next-auth\.d\.ts$/.test(rel),
});
compte.pages = copier(path.join(SRC, "app", "(app)"), PAGES, {
  filtre: (rel) => rel !== path.join("app", "(app)", "layout.tsx"),
});
compte.espace = copier(path.join(SRC, "app", "(client)", "espace"), path.join(PAGES, "espace"));
compte.api = 0;
for (const r of API_COPIEES) {
  compte.api += copier(path.join(SRC, "app", "api", ...r.split("/")), path.join(API, ...r.split("/")));
}

// Schéma Prisma : client à part, variables PLANNER_.
const schema = fs
  .readFileSync(path.join(SRC, "prisma", "schema.prisma"), "utf8")
  .replace(
    /generator client \{[\s\S]*?\n\}/,
    `generator client {\n  provider      = "prisma-client-js"\n  output        = "../node_modules/@myc/planner-prisma"\n  binaryTargets = ["native", "linux-musl-openssl-3.0.x", "rhel-openssl-3.0.x"]\n}`,
  )
  .replace(/env\("DATABASE_URL"\)/, 'env("PLANNER_DATABASE_URL")')
  .replace(/env\("DIRECT_URL"\)/, 'env("PLANNER_DIRECT_URL")');
fs.writeFileSync(
  path.join(CRM, "prisma", "planner.prisma"),
  `// GÉNÉRÉ par scripts/sync-planner.mjs depuis le schéma du Planner : ne pas modifier ici.\n// Base « planner » (même serveur Neon que le CRM). JAMAIS de « prisma db push » avec ce fichier\n// depuis le CRM : le schéma se fait évoluer dans le Planner.\n\n${schema}`,
);

// Retouches propres au CRM : [fichier relatif à planner/, texte d'origine, remplacement].
const PATCHS = [
  ["lib/constants.ts", 'export const ACCUEIL_EQUIPE = "/";', 'export const ACCUEIL_EQUIPE = "/planner";'],
  ["lib/constants.ts", 'export const PAGE_CONNEXION = "/connexion";', 'export const PAGE_CONNEXION = "/planner-acces";'],
  ["lib/constants.ts", 'export const ROUTE_DECONNEXION = "/api/auth/logout";', 'export const ROUTE_DECONNEXION = "/planner-acces";'],
  ["lib/routes.ts", '    href: "/",\n    libelle: "Tableau de bord",', '    href: "/planner",\n    libelle: "Tableau de bord",'],
  ["lib/routes.ts", '.filter((r) => r.href !== "/" && chemin.startsWith(`${r.href}/`))', '.filter((r) => r.href !== "/planner" && chemin.startsWith(`${r.href}/`))'],
  ["lib/routes.ts", 'return role === "CLIENT" ? "/planner/espace" : "/";', 'return role === "CLIENT" ? "/planner/espace" : "/planner";'],
  // Médias : le magasin Vercel Blob du Planner, pas celui du CRM (BLOB_READ_WRITE_TOKEN).
  ["lib/stockage.ts", '        access: "public",\n        contentType: options.contentType,', '        access: "public",\n        token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN,\n        contentType: options.contentType,'],
  ["lib/stockage.ts", "await del(url);", "await del(url, { token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN });"],
  ["lib/stockage.ts", "const infos = await head(url);", "const infos = await head(url, { token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN });"],
  ["lib/agent/montage.ts", "    pathname: chemin,\n    allowedContentTypes: [format.mime],", "    token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN,\n    pathname: chemin,\n    allowedContentTypes: [format.mime],"],
  // L'œil « Voir comme » : la vue complète (espace client ou CRM), pas seulement le Planner.
  ["components/equipe/bouton-voir-comme.tsx", 'from "@/app/(app)/planner/equipe/actions";', 'from "@/app/(app)/planner/crm-voir-comme";'],
  ["components/equipe/bouton-voir-comme.tsx", "`Voir le Planner comme ${nom}`", "`Voir tout ce que voit ${nom}`"],
  // Le CRM a déjà son client Prisma dans globalThis.prisma.
  ["lib/db.ts", "prisma: PrismaClient | undefined;", "prismaPlanner: PrismaClient | undefined;"],
  ["lib/db.ts", "globalPourPrisma.prisma ??", "globalPourPrisma.prismaPlanner ??"],
  ["lib/db.ts", "globalPourPrisma.prisma = prisma;", "globalPourPrisma.prismaPlanner = prisma;"],
];
// Retouches des routes recopiées : [fichier relatif au CRM, avant, après].
const PATCHS_APP = [
  ["app/api/planner/medias/blob/route.ts", "      body: corps,\n      request: requete,", "      body: corps,\n      request: requete,\n      token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN,"],
];
let patchs = 0;
for (const [fichier, avant, apres] of [...PATCHS.map(([f, a, b]) => [path.join("planner", f), a, b]), ...PATCHS_APP]) {
  const f = path.join(CRM, fichier);
  const code = fs.readFileSync(f, "utf8");
  if (!code.includes(avant)) {
    console.error(`Retouche introuvable dans ${fichier} : ${avant}`);
    process.exit(1);
  }
  fs.writeFileSync(f, code.split(avant).join(apres));
  patchs += 1;
}

console.log("Planner recopié :", compte, `retouches : ${patchs}`);
