"use client";

/**
 * File d'envoi de fichiers : les fichiers partent l'un après l'autre, chacun
 * avec sa progression, et chacun peut être annulé.
 *
 *   const envois = useEnvois({ mode, types, surAjout: (media) => … });
 *   envois.ajouter(fichiers, marqueId);
 *   <FileEnvois envois={envois} />
 *
 * Un fichier refusé d'emblée (format, poids) apparaît dans la liste avec son
 * message : rien n'est envoyé pour lui.
 */
import type { TypeMedia } from "@myc/planner-prisma";
import { useCallback, useEffect, useRef, useState } from "react";

import { nettoyerNom, preControlerFichier } from "@planner/lib/medias/regles";
import type { ModeStockage } from "@planner/lib/medias/vues";
import type { MediaVue } from "@planner/lib/publications/vues";

import { EnvoiAnnule, EnvoiRefuse, envoyerFichier } from "./envoi-navigateur";

export type EtatEnvoi = "attente" | "envoi" | "termine" | "erreur" | "annule";

export interface Envoi {
  id: string;
  nom: string;
  taille: number;
  etat: EtatEnvoi;
  /** De 0 à 1. */
  progression: number;
  erreur: string | null;
}

interface EnvoiInterne extends Envoi {
  fichier: File;
  marqueId: string;
  /** Dossier ouvert au moment du dépôt (contrat, section 96) : changer de dossier pendant l'envoi n'y change rien. */
  dossier: string | null;
  controleur: AbortController | null;
}

export interface OptionsEnvois {
  mode: ModeStockage;
  /** Types acceptés ; tous par défaut. */
  types?: readonly TypeMedia[] | null;
  /** Appelé après chaque fichier ajouté à la médiathèque. */
  surAjout?(media: MediaVue, marqueId: string, dossier: string | null): void;
  /** Appelé quand la file est vide (tout est envoyé, refusé ou annulé). */
  surFin?(): void;
}

export interface FileDEnvois {
  envois: Envoi[];
  /** Vrai tant qu'un fichier attend ou part. */
  actif: boolean;
  ajouter(fichiers: readonly File[], marqueId: string, dossier?: string | null): void;
  annuler(id: string): void;
  /** Retire de la liste tout ce qui est terminé, refusé ou annulé. */
  vider(): void;
}

const PANNE = "L'envoi a échoué. Réessaie dans un instant.";
const INTERVALLE_AFFICHAGE_MS = 120;

let compteur = 0;

function versVue(e: EnvoiInterne): Envoi {
  return { id: e.id, nom: e.nom, taille: e.taille, etat: e.etat, progression: e.progression, erreur: e.erreur };
}

function enCours(e: Envoi): boolean {
  return e.etat === "attente" || e.etat === "envoi";
}

export function useEnvois(options: OptionsEnvois): FileDEnvois {
  const [envois, setEnvois] = useState<Envoi[]>([]);
  const file = useRef<EnvoiInterne[]>([]);
  const tourne = useRef(false);
  const dernierAffichage = useRef(0);
  const reglages = useRef(options);

  useEffect(() => {
    reglages.current = options;
  });

  const afficher = useCallback(() => {
    dernierAffichage.current = Date.now();
    setEnvois(file.current.map(versVue));
  }, []);

  const traiter = useCallback(async () => {
    if (tourne.current) return;
    tourne.current = true;
    try {
      for (;;) {
        const suivant = file.current.find((e) => e.etat === "attente");
        if (!suivant) break;
        const controleur = new AbortController();
        suivant.etat = "envoi";
        suivant.controleur = controleur;
        afficher();
        try {
          const media = await envoyerFichier(suivant.fichier, {
            marqueId: suivant.marqueId,
            mode: reglages.current.mode,
            signal: controleur.signal,
            surProgression: (part) => {
              suivant.progression = part;
              // Affichage espacé : inutile de redessiner à chaque paquet envoyé.
              if (Date.now() - dernierAffichage.current > INTERVALLE_AFFICHAGE_MS) afficher();
            },
          });
          suivant.etat = "termine";
          suivant.progression = 1;
          reglages.current.surAjout?.(media, suivant.marqueId, suivant.dossier);
        } catch (erreur) {
          if (erreur instanceof EnvoiAnnule || controleur.signal.aborted) {
            suivant.etat = "annule";
          } else {
            suivant.etat = "erreur";
            suivant.erreur = erreur instanceof EnvoiRefuse ? erreur.message : PANNE;
          }
        }
        suivant.controleur = null;
        afficher();
      }
    } finally {
      tourne.current = false;
      reglages.current.surFin?.();
    }
  }, [afficher]);

  const ajouter = useCallback(
    (fichiers: readonly File[], marqueId: string, dossier: string | null = null) => {
      if (fichiers.length === 0 || !marqueId) return;
      // Un nouveau lot remplace le compte rendu du précédent.
      if (!file.current.some(enCours)) file.current = [];
      for (const fichier of fichiers) {
        const refus = preControlerFichier(
          { nom: fichier.name, taille: fichier.size, mime: fichier.type },
          reglages.current.types,
        );
        file.current.push({
          id: `envoi-${++compteur}`,
          nom: nettoyerNom(fichier.name),
          taille: fichier.size,
          etat: refus ? "erreur" : "attente",
          progression: 0,
          erreur: refus,
          fichier,
          marqueId,
          dossier,
          controleur: null,
        });
      }
      afficher();
      void traiter();
    },
    [afficher, traiter],
  );

  const annuler = useCallback(
    (id: string) => {
      const envoi = file.current.find((e) => e.id === id);
      if (!envoi) return;
      if (envoi.etat === "attente") envoi.etat = "annule";
      else if (envoi.etat === "envoi") envoi.controleur?.abort();
      afficher();
    },
    [afficher],
  );

  const vider = useCallback(() => {
    file.current = file.current.filter(enCours);
    afficher();
  }, [afficher]);

  const actif = envois.some(enCours);

  // Quitter la page pendant un envoi le ferait échouer : le navigateur demande confirmation.
  useEffect(() => {
    if (!actif) return;
    const prevenir = (evenement: BeforeUnloadEvent) => evenement.preventDefault();
    window.addEventListener("beforeunload", prevenir);
    return () => window.removeEventListener("beforeunload", prevenir);
  }, [actif]);

  // Composant retiré de l'écran : les envois en cours s'arrêtent proprement.
  useEffect(() => {
    return () => {
      for (const envoi of file.current) {
        if (envoi.etat === "attente") envoi.etat = "annule";
        envoi.controleur?.abort();
      }
    };
  }, []);

  return { envois, actif, ajouter, annuler, vider };
}
