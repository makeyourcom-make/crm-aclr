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
 *               moteur, poste, connecteur, blog -> mêmes adresses que dans le Planner
 *   - variables process.env.X                  -> process.env.PLANNER_X
 *
 * Depuis le 21.12.2026, le CRM porte TOUT : écrans, moteur, liens /p, blog et
 * page /connexion. Le domaine planner.makeyourcom.ch mène au CRM (proxy.ts,
 * lib/adresses-planner.ts). Le dossier Planner reste la source du code.
 *
 * Les fichiers écrits à la main pour le CRM ne sont jamais effacés :
 * planner/auth-crm.ts, app/(app)/planner/layout.tsx, app/(app)/planner/crm-*,
 * app/p/layout.tsx, et les autres routes de app/api/cron et app/api/google.
 * Après la copie, les retouches de PATCHS (ci-dessous) sont appliquées ; une
 * retouche qui ne trouve plus son texte arrête le script (à revoir à la main).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CRM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.resolve(process.argv[2] ?? path.join(CRM, "..", "Planner"));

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

/** Routes appelées par les écrans : sous /api/planner. */
const API_COPIEES = ["medias", "statistiques", "blog/apercu", "poste/preuve"];
/** Routes du moteur : même adresse que dans le Planner (déclarée chez Google, Meta, dans le poste, l'extension et Claude). */
const API_MOTEUR = [
  "cron/tick",
  "cron/statistiques",
  "crm",
  "fiches-google",
  "google/connexion",
  "google/retour",
  "mcp",
  "meta",
  "poste/accord",
  "poste/depot",
  "poste/resultat",
  "poste/session",
  "poste/travail",
];
/** Pages et routes publiques, hors du menu du CRM : même adresse que dans le Planner. */
const PUBLIQUES = ["connexion", "blog", path.join("p", "[jeton]")];

/** Variables d'environnement du Planner, préfixées PLANNER_ dans le CRM. */
const ENV_GARDEES = new Set(["NODE_ENV", "VITEST", "APPDATA", "VERCEL", "VERCEL_ENV", "VERCEL_URL", "NEXT_RUNTIME", "CRM_ESPACE_SECRET", "CRM_STATS_SECRET"]);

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

compte.moteur = 0;
for (const r of API_MOTEUR) {
  const dest = path.join(CRM, "app", "api", ...r.split("/"));
  rmrf(dest);
  compte.moteur += copier(path.join(SRC, "app", "api", ...r.split("/")), dest);
}
compte.publiques = 0;
for (const r of PUBLIQUES) {
  rmrf(path.join(CRM, "app", r));
  compte.publiques += copier(path.join(SRC, "app", r), path.join(CRM, "app", r));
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
  ["lib/constants.ts", 'export const ROUTE_DECONNEXION = "/api/auth/logout";', 'export const ROUTE_DECONNEXION = "/api/auth/logout";'],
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
  // Page demandée avant la connexion : les anciennes adresses mènent à leur place dans le CRM.
  ["lib/comptes/suite.ts", 'import { accueilPourRole, roleAutorise } from "@planner/lib/routes";', 'import { cheminDansLeCrm } from "@/lib/adresses-planner";\nimport { accueilPourRole, roleAutorise } from "@planner/lib/routes";'],
  ["lib/comptes/suite.ts", "  return `${url.pathname}${url.search}${url.hash}`;", "  return `${cheminDansLeCrm(url.pathname)}${url.search}${url.hash}`;"],
  // Mail « à valider » : le client qui a son espace client y est mené directement.
  ["lib/notifications.ts", 'import { urlApplication } from "@planner/lib/config";', 'import { lienEspacePortail } from "@/lib/portal-lien";\nimport { urlApplication } from "@planner/lib/config";'],
  ["lib/notifications.ts", "        lien: lienEspaceClient(marqueId),", "        lien: (await lienEspacePortail(marqueId, user.email, chargees.map((p) => p.id))) ?? lienEspaceClient(marqueId),"],
  ["lib/notifications.ts", 'import { lienEspacePortail } from "@/lib/portal-lien";', 'import { prevenirEspaceClient } from "@/lib/portal-avis-reponse";\nimport { lienEspacePortail } from "@/lib/portal-lien";'],
  ["lib/notifications.ts", "const prevenirEspaceClient = async (publicationId: string, marqueId: string, auteurs: string[], message: string): Promise<number> => {\n  void [publicationId, marqueId, auteurs, message];\n  return 0;\n};", "// Le CRM prévient la personne : lib/portal-avis-reponse.ts."],
  // Les mails de la Production partent avec le service et l'adresse du CRM : l'ancien
  // réglage recopié (PLANNER_EMAIL_EXPEDITEUR) était une adresse d'essai, tout était refusé.
  ["lib/mailer.ts", 'import { expediteurEmail, type ModeEmailActif } from "@planner/lib/config";', 'import { resolveFromAddress } from "@/lib/mailer";\nimport type { ModeEmailActif } from "@planner/lib/config";'],
  ["lib/mailer.ts", "        de: expediteurEmail(),", '        de: `MakeYourCom <${resolveFromAddress({ email: "" }).from}>`,'],
  ["lib/mailer.ts", 'const cle = (process.env.PLANNER_RESEND_API_KEY ?? "").trim();', 'const cle = (process.env.RESEND_API_KEY ?? "").trim();'],
  ["lib/reglages.ts", 'return (process.env.PLANNER_RESEND_API_KEY ?? "").trim() !== "";', 'return (process.env.RESEND_API_KEY ?? "").trim() !== "";'],
  // « Claude t'a répondu » : par les notifications du CRM.
  ["lib/creation/avis.ts", 'import { prisma } from "@planner/lib/db";', 'import { envoyerAvisProduction } from "@/lib/avis-production";\nimport { prisma } from "@planner/lib/db";'],
  ["lib/creation/avis.ts", "const envoyerAvis = async (avis: Avis): Promise<void> => void avis;", "const envoyerAvis = (avis: Avis): Promise<void> => envoyerAvisProduction(avis);"],
  // Les tâches planifiées du CRM portent son secret, pas celui de l'ancien projet.
  ["lib/cron.ts", "= process.env.PLANNER_CRON_SECRET,", "= process.env.CRON_SECRET,"],
  // Le CRM a déjà son client Prisma dans globalThis.prisma.
  ["lib/db.ts", "prisma: PrismaClient | undefined;", "prismaPlanner: PrismaClient | undefined;"],
  ["lib/db.ts", "globalPourPrisma.prisma ??", "globalPourPrisma.prismaPlanner ??"],
  ["lib/db.ts", "globalPourPrisma.prisma = prisma;", "globalPourPrisma.prismaPlanner = prisma;"],
];
// Retouches des routes recopiées : [fichier relatif au CRM, avant, après].
const PATCHS_APP = [
  ["app/api/planner/medias/blob/route.ts", "      body: corps,\n      request: requete,", "      body: corps,\n      request: requete,\n      token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN,"],
  // Un seul moteur à la fois (lib/production/moteur.ts).
  ...["tick", "statistiques"].flatMap((r) => [
    [`app/api/cron/${r}/route.ts`, 'import { secretCronValide } from "@planner/lib/cron";', 'import { moteurIci } from "@/lib/production/moteur";\nimport { secretCronValide } from "@planner/lib/cron";'],
    [`app/api/cron/${r}/route.ts`, "  try {\n", "  if (!(await moteurIci())) return Response.json({ ok: true, veille: true });\n  try {\n"],
  ]),
  // Page d'un client : rappel de ce que son contrat prévoit (composant du CRM).
  ["app/(app)/planner/clients/[id]/page.tsx", 'import { LigneGoogleAds } from', 'import { ContratDuClient } from "@/components/production/contrat-du-client";\nimport { LigneGoogleAds } from'],
  ["app/(app)/planner/clients/[id]/page.tsx", "      {marque.archive && (\n        <Encart", "      <ContratDuClient marqueId={marque.id} />\n\n      {marque.archive && (\n        <Encart"],
  // Équipe avec un compte CRM protégé par un code : la connexion du CRM le demande.
  ["app/connexion/page.tsx", "Mot de passe oublié ?", 'Code de double authentification ? <a href="/login" className="font-bold underline">Passe par ici</a>. Mot de passe oublié ?'],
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
