"use client";

/**
 * État partagé « barre latérale réduite » (repris du CRM) : masquer le menu
 * laisse toute la largeur au calendrier ou à l'éditeur. L'état est gardé dans
 * localStorage.
 *
 * Lu avec useSyncExternalStore (pas de setState dans un effet) : rendu serveur
 * = déplié, puis valeur mémorisée dès l'hydratation. Synchronisé entre onglets
 * par l'événement `storage`. Si localStorage est indisponible (navigation
 * privée stricte), l'état reste en mémoire pour la session.
 */
import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";

interface EtatBarreLaterale {
  collapsed: boolean;
  toggle: () => void;
}

const CLE_STOCKAGE = "planner-barre-laterale-reduite";

const ecouteurs = new Set<() => void>();
let memoire: boolean | null = null;

function lireStockage(): boolean {
  try {
    return window.localStorage.getItem(CLE_STOCKAGE) === "1";
  } catch {
    return false;
  }
}

function instantane(): boolean {
  if (memoire === null) memoire = lireStockage();
  return memoire;
}

function instantaneServeur(): boolean {
  return false;
}

function abonner(ecouteur: () => void) {
  ecouteurs.add(ecouteur);
  const surStockage = (e: StorageEvent) => {
    if (e.key === CLE_STOCKAGE) {
      memoire = e.newValue === "1";
      ecouteur();
    }
  };
  window.addEventListener("storage", surStockage);
  return () => {
    ecouteurs.delete(ecouteur);
    window.removeEventListener("storage", surStockage);
  };
}

function basculer() {
  const suivant = !instantane();
  memoire = suivant;
  try {
    window.localStorage.setItem(CLE_STOCKAGE, suivant ? "1" : "0");
  } catch {
    // Stockage indisponible : l'état reste en mémoire.
  }
  for (const ecouteur of ecouteurs) ecouteur();
}

const ContexteBarreLaterale = createContext<EtatBarreLaterale>({
  collapsed: false,
  toggle: () => {},
});

export function useSidebar(): EtatBarreLaterale {
  return useContext(ContexteBarreLaterale);
}

export function SidebarProvider({ children }: { children: ReactNode }) {
  const collapsed = useSyncExternalStore(abonner, instantane, instantaneServeur);

  return (
    <ContexteBarreLaterale.Provider value={{ collapsed, toggle: basculer }}>
      {children}
    </ContexteBarreLaterale.Provider>
  );
}
