/**
 * Réglages du glisser-déposer (@dnd-kit) du calendrier : capteurs, choix du
 * jour survolé, déplacement au clavier, annonces aux lecteurs d'écran.
 *
 * - Souris et stylet : on tire la carte. Pas au doigt : sur un écran tactile,
 *   glisser sert à faire défiler ; « Changer la date » le remplace.
 * - Clavier : Espace sur la poignée, flèches pour changer de jour (haut et bas
 *   changent de semaine), Espace pour déposer, Échap pour annuler.
 */
import {
  closestCenter,
  PointerSensor,
  pointerWithin,
  type Announcements,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
  type ScreenReaderInstructions,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import type { PointerEvent as PointerEventReact } from "react";

import { nomPublication } from "@planner/lib/publications/nom";
import type { PublicationVue } from "@planner/lib/publications/vues";

import { formaterJour, jourCibleClavier } from "./calcul";

const PREFIXE_JOUR = "jour:";

/**
 * Défilement pendant un déplacement : seulement tout au bord, et lentement.
 * Avec les réglages d'origine (20 % de l'écran), la grille glissait sous la
 * carte alors qu'on visait une case bien visible.
 */
export const DEFILEMENT_DOUX = { threshold: { x: 0, y: 0.06 }, acceleration: 6 };

/** Identifiant de la zone de dépôt d'un jour. */
export function idJour(jour: string): string {
  return `${PREFIXE_JOUR}${jour}`;
}

/** Jour d'une zone de dépôt, ou null si l'identifiant n'en est pas une. */
export function jourDepuisId(id: UniqueIdentifier | null | undefined): string | null {
  return typeof id === "string" && id.startsWith(PREFIXE_JOUR) ? id.slice(PREFIXE_JOUR.length) : null;
}

/**
 * Capteur de pointeur qui ignore le doigt et les boutons posés sur la carte
 * (menu, poignée du clavier).
 */
export class CapteurPointeur extends PointerSensor {
  static activators = [
    {
      eventName: "onPointerDown" as const,
      handler: ({ nativeEvent: evenement }: PointerEventReact): boolean => {
        if (!evenement.isPrimary || evenement.button !== 0) return false;
        if (evenement.pointerType === "touch") return false;
        const cible = evenement.target;
        return !(cible instanceof Element && cible.closest("[data-sans-glisser]"));
      },
    },
  ];
}

/**
 * Lâcher une carte sur elle-même (petit déplacement) produit aussi un clic sur
 * son lien : sans ce garde, le navigateur ouvrirait la publication. À appeler
 * à la fin d'un déplacement ; le garde s'enlève tout seul.
 */
export function bloquerClicApresGlisser(): void {
  const bloquer = (evenement: MouseEvent) => {
    evenement.preventDefault();
    evenement.stopPropagation();
  };
  window.addEventListener("click", bloquer, { capture: true });
  setTimeout(() => window.removeEventListener("click", bloquer, { capture: true }), 50);
}

/**
 * Jour survolé : celui sous le pointeur ; au clavier, celui dont le centre est
 * le plus proche de la carte. Les jours qui ne sont pas à l'écran (grille
 * masquée sur un petit écran) ne comptent pas.
 */
export const detecterJour: CollisionDetection = (args) => {
  const visibles = args.droppableContainers.filter((zone) => {
    const rect = args.droppableRects.get(zone.id);
    return Boolean(rect && rect.width > 0 && rect.height > 0);
  });
  const filtres = { ...args, droppableContainers: visibles };
  return args.pointerCoordinates ? pointerWithin(filtres) : closestCenter(filtres);
};

/** Au clavier, chaque flèche pose la carte au centre du jour visé. */
export const coordonneesClavier: KeyboardCoordinateGetter = (evenement, { context }) => {
  const { collisionRect, droppableContainers, droppableRects, over } = context;
  if (!collisionRect) return undefined;

  const jours = droppableContainers
    .getEnabled()
    .filter((zone) => {
      const rect = droppableRects.get(zone.id);
      return Boolean(rect && rect.width > 0 && rect.height > 0);
    })
    .map((zone) => jourDepuisId(zone.id))
    .filter((jour): jour is string => jour !== null)
    .sort();

  const cible = jourCibleClavier(jours, jourDepuisId(over?.id), evenement.code);
  if (evenement.code.startsWith("Arrow")) evenement.preventDefault();
  if (!cible) return undefined;
  const rect = droppableRects.get(idJour(cible));
  if (!rect) return undefined;
  return {
    x: rect.left + (rect.width - collisionRect.width) / 2,
    y: rect.top + (rect.height - collisionRect.height) / 2,
  };
};

function nomGlisse(donnees: unknown): string {
  const publication = (donnees as { publication?: PublicationVue } | undefined)?.publication;
  return publication ? `« ${nomPublication(publication, 60)} »` : "La publication";
}

function jourEnClair(id: UniqueIdentifier | null | undefined): string | null {
  const jour = jourDepuisId(id);
  return jour ? formaterJour(jour, "EEEE d MMMM") : null;
}

export const ANNONCES: Announcements = {
  onDragStart({ active }) {
    return `${nomGlisse(active.data.current)} est saisie. Flèches pour changer de jour, Espace pour déposer, Échap pour annuler.`;
  },
  onDragOver({ over }) {
    const jour = jourEnClair(over?.id);
    return jour ? `Au-dessus du ${jour}.` : "Hors du calendrier.";
  },
  onDragEnd({ active, over }) {
    const jour = jourEnClair(over?.id);
    return jour
      ? `${nomGlisse(active.data.current)} déposée le ${jour}.`
      : `${nomGlisse(active.data.current)} reste à sa place.`;
  },
  onDragCancel({ active }) {
    return `Déplacement annulé. ${nomGlisse(active.data.current)} reste à sa place.`;
  },
};

/** Semaine heure par heure : l'écran annonce lui-même le jour et l'heure visés. */
export const ANNONCES_HORAIRE: Announcements = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};

export const CONSIGNES_HORAIRE: ScreenReaderInstructions = {
  draggable:
    "Entrée ouvre la publication. Pour la déplacer, appuie sur Espace, choisis l'heure et le jour avec les flèches, puis appuie de nouveau sur Espace pour la déposer, ou sur Échap pour annuler.",
};

export const CONSIGNES: ScreenReaderInstructions = {
  draggable:
    "Pour déplacer cette publication, appuie sur Espace. Choisis le jour avec les flèches, puis appuie de nouveau sur Espace pour la déposer, ou sur Échap pour annuler.",
};
