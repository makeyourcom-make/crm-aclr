"use client";

/**
 * Musique d'un Reel Instagram ou Facebook : recherche dans le catalogue que Meta
 * ouvre aux outils de publication, écoute, choix et volumes (contrat, section 22).
 * Instagram la reçoit par la connexion officielle Meta ; Facebook par une fenêtre
 * connectée, qui retrouve le titre dans l'écran du Reel.
 */
import { Music, Search, X } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { chercherMusiqueReel } from "@/app/(app)/planner/publications/actions";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import type { MusiqueTrouvee, TypeMusique } from "@planner/lib/reseaux";

/** Forme commune aux deux réseaux : Instagram exige l'identifiant, Facebook le titre. */
export interface MusiqueChoisie {
  id?: string;
  titre?: string;
  artiste?: string;
  volumeMusique?: number;
  volumeVideo?: number;
}
type Musique = MusiqueChoisie;

function duree(secondes: number): string {
  return `${Math.floor(secondes / 60)}:${String(secondes % 60).padStart(2, "0")}`;
}

function Volume({
  libelle,
  valeur,
  min,
  onChange,
}: {
  libelle: string;
  valeur: number;
  min: number;
  onChange(valeur: number): void;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="mb-1 flex justify-between gap-2 text-xs font-bold text-muted-foreground"
      >
        <span>{libelle}</span>
        <span className="tabular-nums">{valeur} %</span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={100}
        value={valeur}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-10 w-full accent-navy-700"
      />
    </div>
  );
}

export function ChoixMusique({
  canalId,
  musique,
  onChange,
  reseau = "INSTAGRAM",
}: {
  canalId: string;
  musique: Musique | undefined;
  onChange(musique: Musique | undefined): void;
  /** Facebook : posée par une fenêtre, titre saisissable à la main, volume d'origine jusqu'à zéro. */
  reseau?: "INSTAGRAM" | "FACEBOOK";
}) {
  const id = useId();
  const surFacebook = reseau === "FACEBOOK";
  const [titreLibre, setTitreLibre] = useState("");
  const [artisteLibre, setArtisteLibre] = useState("");
  const [recherche, setRecherche] = useState("");
  const [type, setType] = useState<TypeMusique>("MUSIQUE");
  const [trouvees, setTrouvees] = useState<MusiqueTrouvee[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, lancer] = useTransition();

  function chercher() {
    if (enCours) return;
    lancer(async () => {
      const resultat = await chercherMusiqueReel({ canalId, recherche, type });
      setErreur(resultat.ok ? null : resultat.erreur);
      setTrouvees(resultat.ok ? resultat.musiques : null);
    });
  }

  return (
    <div className="min-w-0 space-y-2.5">
      <div>
        <p className={CLASSE_LIBELLE}>Musique du Reel (facultatif)</p>
        <p className={CLASSE_AIDE}>
          Pour une entreprise, une musique connue demande en général une
          licence : sans elle, Meta peut couper le son ou retirer le Reel.
          Choisis un titre dont l&apos;usage commercial est permis.
          {surFacebook &&
            " Pour une page, Facebook n'accepte que ses musiques libres de droits : la recherche ne montre que celles-là. Elles sont posées par une fenêtre connectée."}
        </p>
      </div>

      {musique ? (
        <div className="space-y-3 rounded-[10px] border border-border bg-card p-3">
          <p className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
            <Music
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 flex-1 truncate">
              {musique.titre ?? `Musique n° ${musique.id}`}
              {musique.artiste ? ` · ${musique.artiste}` : ""}
            </span>
            <button
              type="button"
              onClick={() => onChange(undefined)}
              aria-label="Retirer la musique"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground outline-none hover:bg-alert-50 hover:text-alert-700 focus-visible:ring-4 focus-visible:ring-navy-100"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </p>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Volume
              libelle="Volume de la musique"
              valeur={musique.volumeMusique ?? 100}
              min={surFacebook ? 0 : 1}
              onChange={(volumeMusique) =>
                onChange({ ...musique, volumeMusique })
              }
            />
            <Volume
              libelle="Volume de la vidéo"
              valeur={musique.volumeVideo ?? 100}
              min={surFacebook ? 0 : 1}
              onChange={(volumeVideo) => onChange({ ...musique, volumeVideo })}
            />
          </div>
        </div>
      ) : (
        <>
          <div className="grid min-w-0 gap-2 sm:grid-cols-[1fr_auto]">
            <div className="min-w-0">
              <label htmlFor={`${id}-mot`} className="sr-only">
                Titre ou artiste
              </label>
              <input
                id={`${id}-mot`}
                type="search"
                placeholder={surFacebook ? "Mot, titre ou artiste, par exemple piano" : "Titre ou artiste (vide : titres du moment)"}
                maxLength={100}
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                onKeyDown={(e) => {
                  // Entrée cherche, sans enregistrer la publication.
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  chercher();
                }}
                className={CLASSE_CHAMP}
              />
            </div>
            {!surFacebook && (
              <div className="min-w-0">
                <label htmlFor={`${id}-type`} className="sr-only">
                  Où chercher
                </label>
                <select
                  id={`${id}-type`}
                  value={type}
                  onChange={(e) => setType(e.target.value as TypeMusique)}
                  className={CLASSE_LISTE}
                >
                  <option value="MUSIQUE">Musiques</option>
                  <option value="SON_ORIGINAL">Sons originaux</option>
                </select>
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={chercher}
            disabled={enCours}
          >
            <Search aria-hidden="true" />
            {enCours ? "Recherche…" : "Chercher une musique"}
          </Button>
          <div aria-live="polite">
            {erreur && (
              <p className="text-[13px] font-bold text-alert-700">{erreur}</p>
            )}
            {trouvees?.length === 0 && (
              <p className={CLASSE_AIDE}>
                {surFacebook
                  ? "Aucune musique que Facebook accepte pour une page. Essaie un autre mot, en anglais de préférence : piano, christmas, jazz."
                  : "Aucune musique trouvée."}
              </p>
            )}
          </div>
          {trouvees && trouvees.length > 0 && (
            <ul className="max-h-80 space-y-2 overflow-y-auto">
              {trouvees.map((m) => (
                <li
                  key={m.id}
                  className="min-w-0 space-y-2 rounded-[10px] border border-border bg-card p-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="min-w-0 flex-1 text-[13px] leading-snug font-bold">
                      <span className="block truncate">{m.titre}</span>
                      <span className="block truncate text-xs font-semibold text-muted-foreground">
                        {[
                          m.artiste,
                          m.dureeSecondes ? duree(m.dureeSecondes) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`Choisir ${m.titre}`}
                      onClick={() =>
                        onChange({
                          id: m.id,
                          titre: m.titre,
                          artiste: m.artiste ?? undefined,
                        })
                      }
                    >
                      Choisir
                    </Button>
                  </div>
                  {m.extrait && (
                    <audio
                      controls
                      preload="none"
                      src={m.extrait}
                      aria-label={`Écouter ${m.titre}`}
                      className="h-9 w-full"
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {surFacebook && (
            <div className="min-w-0 space-y-2 rounded-[10px] border border-dashed border-border p-2.5">
              <p className={CLASSE_AIDE}>
                Ou donne le titre exact, tel que Facebook l&apos;affiche : la
                fenêtre le cherchera dans le catalogue du Reel.
              </p>
              <div className="grid min-w-0 gap-2">
                <div className="min-w-0">
                  <label htmlFor={`${id}-titre`} className="sr-only">
                    Titre exact
                  </label>
                  <input
                    id={`${id}-titre`}
                    type="text"
                    placeholder="Titre exact"
                    maxLength={300}
                    value={titreLibre}
                    onChange={(e) => setTitreLibre(e.target.value)}
                    className={CLASSE_CHAMP}
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor={`${id}-artiste`} className="sr-only">
                    Artiste
                  </label>
                  <input
                    id={`${id}-artiste`}
                    type="text"
                    placeholder="Artiste"
                    maxLength={300}
                    value={artisteLibre}
                    onChange={(e) => setArtisteLibre(e.target.value)}
                    className={CLASSE_CHAMP}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={titreLibre.trim() === ""}
                  onClick={() =>
                    onChange({
                      titre: titreLibre.trim(),
                      artiste: artisteLibre.trim() || undefined,
                    })
                  }
                >
                  Utiliser ce titre
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
