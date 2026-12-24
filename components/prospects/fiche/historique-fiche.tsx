"use client";

/** Historique de la fiche : un filtre par type d'échange, et les plus récents d'abord. */
import { useState, type ReactNode } from "react";

import { Filtre, VOIR_PLUS } from "./pastilles";

export type CategorieEchange = "appel" | "email" | "rdv" | "note" | "autre";

export interface EchangeFiche {
  id: string;
  categorie: CategorieEchange;
  aVenir: boolean;
  /** La ligne, déjà dessinée côté serveur. */
  ligne: ReactNode;
}

const FILTRES: [CategorieEchange, string][] = [
  ["appel", "Appels"],
  ["email", "E-mails"],
  ["rdv", "Rendez-vous"],
  ["note", "Notes"],
  ["autre", "Messages"],
];
const VISIBLES = 5;

export function HistoriqueFiche({ echanges }: { echanges: EchangeFiche[] }) {
  const [filtre, setFiltre] = useState<CategorieEchange | null>(null);
  const [tout, setTout] = useState(false);
  const choisir = (f: CategorieEchange | null) => {
    setFiltre(f);
    setTout(false);
  };

  const liste = filtre ? echanges.filter((e) => e.categorie === filtre) : echanges;
  const groupes = [
    { titre: "À venir", lignes: liste.filter((e) => e.aVenir) },
    { titre: "Passé", lignes: liste.filter((e) => !e.aVenir) },
  ].filter((g) => g.lignes.length > 0);
  const caches = groupes.some((g) => g.lignes.length > VISIBLES);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5">
        <Filtre actif={!filtre} onClick={() => choisir(null)}>
          Tout {echanges.length}
        </Filtre>
        {FILTRES.map(([cle, libelle]) => {
          const n = echanges.filter((e) => e.categorie === cle).length;
          return n > 0 || cle !== "autre" ? (
            <Filtre key={cle} actif={filtre === cle} onClick={() => choisir(cle)}>
              {libelle} {n}
            </Filtre>
          ) : null;
        })}
      </div>
      {groupes.length === 0 && <p className="text-[13px] font-semibold text-muted-foreground">Aucun échange de ce type.</p>}
      {groupes.map((g) => (
        <div key={g.titre}>
          {groupes.some((x) => x.titre === "À venir") && <h3 className="mb-2.5 text-xs font-bold text-muted-foreground">{g.titre}</h3>}
          <ol className="flex flex-col">{(tout ? g.lignes : g.lignes.slice(0, VISIBLES)).map((e) => e.ligne)}</ol>
        </div>
      ))}
      {caches && (
        <button type="button" onClick={() => setTout((v) => !v)} className={VOIR_PLUS}>
          {tout ? "Réduire" : `Voir les ${liste.length} échanges`}
        </button>
      )}
    </div>
  );
}
