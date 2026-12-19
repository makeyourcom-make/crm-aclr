/**
 * Catalogue unique des routes (contrat, section 10).
 *
 * Il alimente la barre latérale, la barre d'onglets mobile et le garde
 * d'accès du proxy. Ajouter une page = ajouter une ligne ici.
 *
 * Ce fichier ne doit rien importer qui ne tourne pas dans le proxy
 * (ni Prisma, ni bcrypt) : seulement des types.
 */
import type { Role } from "@myc/planner-prisma";

export type PublicRoute = "tous" | "equipe" | "admin" | "client" | "lien" | "moteur";

export type GroupeRoute = "piloter" | "produire" | "clients" | "administration";

export interface RouteDef {
  /** Chemin, avec ses segments dynamiques entre crochets (`/planner/clients/[id]`). */
  href: string;
  libelle: string;
  /** Nom de l'icône Lucide (voir components/icon.tsx). */
  icone: string;
  /** Public visé (colonne « Public » du contrat). */
  publicVise: PublicRoute;
  /** Rôles qui peuvent ouvrir la route. Vide = pas de compte nécessaire. */
  roles: Role[];
  /** Groupe de la barre latérale ; `null` = absent de la barre latérale. */
  groupe: GroupeRoute | null;
  /** Ce que la page contiendra (sert aux pages provisoires). */
  description: string;
}

export const GROUPES_ROUTES: { id: GroupeRoute; libelle: string }[] = [
  { id: "piloter", libelle: "Piloter" },
  { id: "produire", libelle: "Produire" },
  { id: "clients", libelle: "Clients" },
  { id: "administration", libelle: "Administration" },
];

const EQUIPE: Role[] = ["ADMIN", "COLLABORATEUR"];
const ADMIN: Role[] = ["ADMIN"];
// L'équipe peut ouvrir l'espace client (pour voir ce que voit le client).
const ESPACE: Role[] = ["CLIENT", "ADMIN", "COLLABORATEUR"];

export const ROUTES: RouteDef[] = [
  // ── Accès ──
  {
    href: "/connexion",
    libelle: "Connexion",
    icone: "LogIn",
    publicVise: "tous",
    roles: [],
    groupe: null,
    description: "Connexion de l'équipe par e-mail et mot de passe.",
  },
  {
    href: "/connexion/lien",
    libelle: "Lien de connexion",
    icone: "Mail",
    publicVise: "tous",
    roles: [],
    groupe: null,
    description: "Demande et utilisation d'un lien de connexion pour les clients.",
  },

  // ── Piloter ──
  {
    href: "/planner",
    libelle: "Tableau de bord",
    icone: "LayoutDashboard",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: "piloter",
    description:
      "Ce qui attend une validation, ce qui est en retard, les échecs et la semaine à venir.",
  },
  {
    href: "/planner/calendrier",
    libelle: "Calendrier",
    icone: "CalendarDays",
    publicVise: "equipe",
    roles: EQUIPE,
    // Hors du menu depuis le 11 décembre 2026 : le calendrier se lit client par client, dans la fiche du client.
    groupe: null,
    description: "Vues mois et semaine, tous clients confondus ou un seul.",
  },

  {
    href: "/planner/statistiques",
    libelle: "Statistiques",
    icone: "ChartColumn",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: "piloter",
    description: "Abonnés, vues, interactions et publications : tous les comptes, ou un seul.",
  },
  {
    href: "/planner/activites",
    libelle: "Activité",
    icone: "MessagesSquare",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: "piloter",
    description: "Qui a commenté, qui s'est abonné, et les gestes faits en retour : j'aime, réponses, abonnements.",
  },
  {
    href: "/planner/statistiques/[canalId]",
    libelle: "Statistiques du compte",
    icone: "ChartColumn",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: null,
    description: "Chiffres, courbes et dernières publications d'un compte.",
  },

  // ── Produire ──
  {
    href: "/planner/publications",
    libelle: "Publications",
    icone: "Send",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: "produire",
    description: "Toutes les publications, avec filtres et actions groupées.",
  },
  {
    href: "/planner/publications/nouvelle",
    libelle: "Nouvelle publication",
    icone: "Plus",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: null,
    description: "Préparer une publication : client, canaux, texte, médias, date.",
  },
  {
    href: "/planner/publications/[id]",
    libelle: "Publication",
    icone: "Send",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: null,
    description: "Éditeur d'une publication, avec aperçus, commentaires et historique.",
  },
  {
    href: "/planner/medias",
    libelle: "Médiathèque",
    icone: "Images",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: "produire",
    description: "Images, vidéos et documents de chaque client.",
  },
  {
    href: "/planner/calendrier-marketing",
    libelle: "Calendrier marketing",
    icone: "CalendarHeart",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: "produire",
    description: "Les fêtes, jours fériés et journées mondiales des 365 prochains jours, que les agents utilisent aussi.",
  },

  // ── Clients ──
  {
    href: "/planner/clients",
    libelle: "Clients",
    icone: "Building2",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: "clients",
    description: "Les clients et leurs réseaux connectés.",
  },
  {
    href: "/planner/connexions",
    libelle: "Connexions",
    icone: "Link",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: "clients",
    description: "Les fenêtres connectées aux comptes, par lesquelles le Planner publie.",
  },
  {
    href: "/planner/clients/[id]",
    libelle: "Fiche client",
    icone: "Building2",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: null,
    description: "Canaux, contacts, lien de partage et règles de validation d'un client.",
  },

  // ── Administration ──
  {
    href: "/planner/equipe",
    libelle: "Équipe",
    icone: "Users",
    publicVise: "admin",
    roles: ADMIN,
    groupe: "administration",
    description: "Comptes de l'équipe, contacts des clients et invitations.",
  },
  {
    href: "/planner/reglages",
    libelle: "Réglages",
    icone: "Settings",
    publicVise: "admin",
    roles: ADMIN,
    groupe: "administration",
    description: "Moteurs de publication, mode de publication et journaux.",
  },

  // ── Espace client ──
  {
    href: "/planner/espace",
    libelle: "Espace client",
    icone: "CircleCheck",
    publicVise: "client",
    roles: ESPACE,
    groupe: null,
    description: "Les publications à valider, le calendrier et l'historique.",
  },
  {
    href: "/planner/espace/[marqueId]",
    libelle: "Espace client",
    icone: "CircleCheck",
    publicVise: "client",
    roles: ESPACE,
    groupe: null,
    description: "Les publications d'une marque : à valider, calendrier, historique.",
  },
  {
    href: "/p/[jeton]",
    libelle: "Validation par lien",
    icone: "Link",
    publicVise: "lien",
    roles: [],
    groupe: null,
    description: "Validation des publications sans compte, par lien de partage.",
  },

  // ── Points d'entrée techniques ──
  {
    href: "/api/cron/tick",
    libelle: "Passage du moteur",
    icone: "Zap",
    publicVise: "moteur",
    roles: [],
    groupe: null,
    description: "Passage du moteur de publication, appelé chaque minute.",
  },
  {
    href: "/api/cron/statistiques",
    libelle: "Relevé des statistiques",
    icone: "Zap",
    publicVise: "moteur",
    roles: [],
    groupe: null,
    description: "Relevé quotidien des chiffres des comptes, protégé par CRON_SECRET.",
  },
  {
    href: "/api/planner/medias/televersement",
    libelle: "Envoi de fichiers",
    icone: "Upload",
    publicVise: "equipe",
    roles: EQUIPE,
    groupe: null,
    description: "Réception des fichiers envoyés dans la médiathèque.",
  },
];

/**
 * Préfixes ouverts sans session. Le proxy ne s'y applique pas, ou laisse
 * passer : chaque route y vérifie elle-même son jeton ou son secret.
 */
export const PREFIXES_PUBLICS = ["/connexion", "/p/", "/api/auth", "/api/cron"] as const;

export function estCheminPublic(chemin: string): boolean {
  return PREFIXES_PUBLICS.some(
    (prefixe) =>
      chemin === prefixe ||
      chemin.startsWith(prefixe.endsWith("/") ? prefixe : `${prefixe}/`),
  );
}

/**
 * Vrai pour l'espace client (`/planner/espace` et ses sous-pages), et pour le départ et
 * le retour de l'écran d'accord de Google : un contact du client y connecte
 * lui-même sa chaîne YouTube. Ces deux routes vérifient elles-mêmes le droit.
 */
export function estCheminEspaceClient(chemin: string): boolean {
  return (
    chemin === "/planner/espace" ||
    chemin.startsWith("/planner/espace/") ||
    chemin === "https://planner.makeyourcom.ch/api/google/connexion" ||
    chemin === "/api/google/retour"
  );
}

function motifRoute(href: string): RegExp {
  const motif = href
    .split("/")
    .map((segment) => (/^\[.+\]$/.test(segment) ? "[^/]+" : segment.replace(/[.*+?^${}()|\\]/g, "\\$&")))
    .join("/");
  return new RegExp(`^${motif}/?$`);
}

/** Route du catalogue qui correspond exactement à un chemin (segments dynamiques compris). */
export function trouverRoute(chemin: string): RouteDef | undefined {
  const exacte = ROUTES.find((r) => r.href === chemin);
  if (exacte) return exacte;
  return ROUTES.find((r) => r.href.includes("[") && motifRoute(r.href).test(chemin));
}

/** Entrées de la barre latérale pour un rôle. */
export function routesBarreLaterale(role: Role): RouteDef[] {
  return ROUTES.filter((r) => r.groupe !== null && r.roles.includes(role));
}

/** Entrée de la barre latérale à mettre en avant pour un chemin (préfixe le plus long). */
export function routeActive(chemin: string, role: Role): RouteDef | undefined {
  const entrees = routesBarreLaterale(role);
  const exacte = entrees.find((r) => r.href === chemin);
  if (exacte) return exacte;
  return entrees
    .filter((r) => r.href !== "/planner" && chemin.startsWith(`${r.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

/** Un rôle peut-il ouvrir ce chemin ? (chemin inconnu : réservé à l'équipe) */
export function roleAutorise(chemin: string, role: Role): boolean {
  const route = trouverRoute(chemin);
  if (!route) return role !== "CLIENT";
  return route.roles.length === 0 || route.roles.includes(role);
}

/** Page d'arrivée après connexion. */
export function accueilPourRole(role: Role): string {
  return role === "CLIENT" ? "/planner/espace" : "/planner";
}
