/**
 * État du système, pour les réglages : ce qui tourne, ce qui est arrêté, et ce
 * que cela change pour les publications. Lecture seule, réservée à
 * l'administrateur.
 *
 * Le lanceur local (`npm run planner`) écrit son état dans `.journaux/etat.json`
 * toutes les quinze secondes : s'il est absent ou vieux, les services n'ont pas
 * été lancés par lui et ne se relanceront pas seuls.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Reseau, StatutConnexion } from "@myc/planner-prisma";

import { ErreurAcces } from "@planner/lib/erreurs";
import { formatRelatif } from "@planner/lib/format";
import { LIBELLES_MODE } from "@planner/lib/mode";
import { etatMoteur } from "@planner/lib/moteur";
import { estAdmin, type Acteur } from "@planner/lib/permissions";
import { etatPoste, listerSessions } from "@planner/lib/poste";
import { etatReglages } from "@planner/lib/reglages";

export type NiveauSysteme = "ok" | "attention" | "arret";

export interface LigneSysteme {
  cle: string;
  nom: string;
  niveau: NiveauSysteme;
  detail: string;
}

export interface FenetreSysteme {
  id: string;
  reseau: Reseau;
  libelle: string;
  niveau: NiveauSysteme;
  detail: string;
}

export interface EtatSysteme {
  services: LigneSysteme[];
  reglages: LigneSysteme[];
  fenetres: FenetreSysteme[];
}

const ETAT_LANCEUR_FRAIS_MS = 60_000;

interface EtatLanceur {
  ecritLe: string;
  services: Record<string, { libelle: string; etat: string; relances: number }>;
}

function lireEtatLanceur(maintenant: Date): EtatLanceur | null {
  try {
    const lu = JSON.parse(readFileSync(path.join(process.cwd(), ".journaux", "etat.json"), "utf8")) as EtatLanceur;
    if (maintenant.getTime() - new Date(lu.ecritLe).getTime() > ETAT_LANCEUR_FRAIS_MS) return null;
    return lu;
  } catch {
    return null;
  }
}

/** Le raccourci de démarrage du lanceur existe-t-il ? null hors Windows (ou en ligne). */
function demarrageAutomatique(): boolean | null {
  if (process.platform !== "win32" || !process.env.APPDATA) return null;
  return existsSync(
    path.join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "MYC Planner.lnk"),
  );
}

const DETAIL_FENETRE: Record<StatutConnexion, { niveau: NiveauSysteme; detail: string }> = {
  CONNECTE: { niveau: "ok", detail: "Connectée." },
  A_RECONNECTER: { niveau: "arret", detail: "À reconnecter : ouvre-la depuis « Connexions » et reconnecte-toi." },
  NON_CONNECTE: { niveau: "attention", detail: "Pas encore connectée." },
};

export async function etatSysteme(acteur: Acteur, maintenant: Date = new Date()): Promise<EtatSysteme> {
  if (!estAdmin(acteur)) throw new ErreurAcces("interdit", "Cet écran est réservé à l'administrateur.");

  const [moteur, poste, sessions, reglages] = await Promise.all([
    etatMoteur(maintenant),
    etatPoste(maintenant),
    listerSessions(acteur),
    etatReglages(acteur),
  ]);
  const lanceur = lireEtatLanceur(maintenant);
  const auto = demarrageAutomatique();
  const relances = lanceur ? Object.values(lanceur.services).reduce((total, s) => total + (s.relances ?? 0), 0) : 0;

  const services: LigneSysteme[] = [
    { cle: "base", nom: "Base de données", niveau: "ok", detail: "Elle répond." },
    { cle: "application", nom: "Application", niveau: "ok", detail: "Elle répond." },
    !moteur.dernierPassageLe
      ? { cle: "moteur", nom: "Moteur", niveau: "arret", detail: "Il n'a encore jamais tourné : rien ne partira tant qu'il est arrêté." }
      : moteur.enRetard
        ? {
            cle: "moteur",
            nom: "Moteur",
            niveau: "arret",
            detail: `Arrêté : dernier passage ${formatRelatif(moteur.dernierPassageLe)}. Les publications prévues attendent.`,
          }
        : { cle: "moteur", nom: "Moteur", niveau: "ok", detail: `Il passe chaque minute (dernier passage ${formatRelatif(moteur.dernierPassageLe)}).` },
    poste.enLigne
      ? { cle: "poste", nom: "Poste de publication", niveau: "ok", detail: "En ligne : il prend les publications à faire dans les fenêtres." }
      : {
          cle: "poste",
          nom: "Poste de publication",
          niveau: "arret",
          detail: poste.vuLe
            ? `Arrêté (vu pour la dernière fois ${formatRelatif(poste.vuLe)}). Les canaux publiés par une fenêtre attendent.`
            : "Jamais lancé sur cet ordinateur. Les canaux publiés par une fenêtre attendent.",
        },
    lanceur
      ? {
          cle: "lanceur",
          nom: "Surveillance",
          niveau: "ok",
          detail:
            relances === 0
              ? "Les quatre services sont surveillés : celui qui s'arrête est relancé tout seul."
              : `Les quatre services sont surveillés. ${relances} relance${relances > 1 ? "s" : ""} depuis le dernier lancement.`,
        }
      : {
          cle: "lanceur",
          nom: "Surveillance",
          niveau: "attention",
          detail: "Les services n'ont pas été lancés par le lanceur (« npm run planner ») : un service qui s'arrête ne repartira pas seul.",
        },
  ];
  if (auto !== null) {
    services.push(
      auto
        ? {
            cle: "demarrage",
            nom: "Démarrage automatique",
            niveau: "ok",
            detail: "Le Planner se lance à l'ouverture de ta session Windows. Après un redémarrage de l'ordinateur, il attend que tu ouvres ta session.",
          }
        : {
            cle: "demarrage",
            nom: "Démarrage automatique",
            niveau: "attention",
            detail: "Non installé : après un redémarrage de l'ordinateur, le Planner est à relancer à la main (« npm run planner -- --installer » l'installe).",
          },
    );
  }

  const lignesReglages: LigneSysteme[] = [
    {
      cle: "publication",
      nom: "Publication",
      niveau: reglages.publication.mode === "reel" ? "ok" : "attention",
      detail: `${LIBELLES_MODE[reglages.publication.mode].titre}. ${LIBELLES_MODE[reglages.publication.mode].detail}`,
    },
    reglages.emails.mode === "reel"
      ? { cle: "emails", nom: "E-mails", niveau: "ok", detail: "Envoi réel : les e-mails partent vers les clients et l'équipe." }
      : {
          cle: "emails",
          nom: "E-mails",
          niveau: "attention",
          detail: reglages.emails.clePresente
            ? "Mode essai : aucun e-mail ne part, tout s'écrit dans le journal."
            : "Mode essai : aucun e-mail ne part. L'envoi réel attend la clé du service d'envoi sur le serveur.",
        },
  ];

  return {
    services,
    reglages: lignesReglages,
    fenetres: sessions.map((session) => {
      const base = DETAIL_FENETRE[session.statut];
      const canaux = session.canaux.length;
      const suite =
        session.statut === "A_RECONNECTER" && session.incident
          ? ` ${session.incident}`
          : canaux === 0
            ? " Aucun canal ne publie par elle."
            : ` ${canaux} ${canaux > 1 ? "canaux publient" : "canal publie"} par elle.`;
      return {
        id: session.id,
        reseau: session.reseau,
        libelle: session.libelle,
        niveau: base.niveau,
        detail: `${base.detail}${suite}`,
      };
    }),
  };
}
