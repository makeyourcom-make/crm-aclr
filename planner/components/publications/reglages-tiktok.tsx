"use client";

/**
 * Réglages de TikTok Studio dans l'éditeur (contrat, section 14) : le son de
 * la bibliothèque de TikTok (avec son volume et le son d'origine coupé, sur
 * une vidéo), le texte sur la vidéo, la couverture, le lieu et la restriction
 * aux 18 ans et plus. Posés par la fenêtre TikTok connectée. Affichés dans le
 * bloc du canal (`ReglagesCanal`), sous les réglages TikTok de toujours.
 */
import { Music, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import {
  chercherSonsTiktok,
  resultatSonsTiktok,
} from "@/app/(app)/planner/publications/actions";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { ImageAChoisir } from "@planner/components/publications/image-a-choisir";
import { Groupe } from "@planner/components/publications/reglages-meta";
import {
  LIBELLES_ONGLET_SONS_TIKTOK,
  ONGLETS_SONS_TIKTOK,
  VOLUME_SON_TIKTOK,
  type CleOption,
  type OngletSonsTiktok,
  type OptionsTiktok,
  type SonTiktok,
} from "@planner/lib/reseaux";

export interface ReglagesTiktokProps {
  /** Compte réglé : sa fenêtre connectée sert à lire la bibliothèque de sons. */
  canalId: string;
  /** Groupes d'options du format choisi. */
  disponibles: readonly CleOption[];
  tiktok: OptionsTiktok;
  /** true : une vidéo (volume et son d'origine) ; false : un carrousel de photos. */
  video: boolean;
  /** Client de la publication : sa médiathèque sert à choisir la couverture. */
  marqueId: string | null;
  maj(valeurs: Partial<OptionsTiktok>): void;
  /** Rend un interrupteur du bloc (même apparence que les autres réglages du canal). */
  interrupteur(props: {
    libelle: string;
    aide?: string;
    coche: boolean;
    onChange(coche: boolean): void;
  }): ReactNode;
}

function ChampTexte({
  libelle,
  exemple,
  aide,
  max,
  valeur,
  onChange,
}: {
  libelle: string;
  exemple: string;
  aide?: ReactNode;
  max: number;
  valeur: string;
  onChange(valeur: string): void;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_LIBELLE}>
        {libelle}
      </label>
      <input
        id={id}
        type="text"
        value={valeur}
        maxLength={max}
        placeholder={exemple}
        aria-describedby={aide ? `${id}-aide` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={CLASSE_CHAMP}
      />
      {aide && (
        <p id={`${id}-aide`} className={CLASSE_AIDE}>
          {aide}
        </p>
      )}
    </div>
  );
}

function duree(secondes: number): string {
  return `${Math.floor(secondes / 60)}:${String(secondes % 60).padStart(2, "0")}`;
}

/** Temps laissé à la fenêtre TikTok pour répondre, et pas entre deux lectures de la réponse. */
const ATTENTE_SONS_MS = 100_000;
const PAS_SONS_MS = 2_000;

/**
 * Le son de la publication : choisi dans la bibliothèque de TikTok, lue dans la
 * fenêtre connectée du compte, ou donné par son titre exact.
 */
function ChoixSonTiktok({
  canalId,
  video,
  musique,
  onChange,
}: {
  canalId: string;
  video: boolean;
  musique: OptionsTiktok["musique"];
  onChange(musique: OptionsTiktok["musique"]): void;
}) {
  const id = useId();
  const [recherche, setRecherche] = useState("");
  const [onglet, setOnglet] = useState<OngletSonsTiktok>("POUR_TOI");
  const [trouves, setTrouves] = useState<SonTiktok[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [titreLibre, setTitreLibre] = useState("");
  const [artisteLibre, setArtisteLibre] = useState("");
  // Une recherche lancée puis remplacée, ou un bloc refermé : sa réponse n'est plus attendue.
  const tour = useRef(0);
  useEffect(
    () => () => {
      tour.current += 1;
    },
    [],
  );
  const onglets = ONGLETS_SONS_TIKTOK.filter((o) => video || o !== "ILLIMITE");

  async function chercher() {
    if (enCours) return;
    const moi = (tour.current += 1);
    setEnCours(true);
    setErreur(null);
    setTrouves(null);
    const finir = (message: string | null, sons: SonTiktok[] | null) => {
      if (tour.current !== moi) return;
      setErreur(message);
      setTrouves(sons);
      setEnCours(false);
    };
    const demande = await chercherSonsTiktok({
      canalId,
      recherche,
      onglet,
      format: video ? "VIDEO" : "CARROUSEL",
    });
    if (!demande.ok) return finir(demande.erreur, null);
    const fin = Date.now() + ATTENTE_SONS_MS;
    while (tour.current === moi) {
      const reponse = await resultatSonsTiktok(demande.travailId);
      if (!reponse.ok) return finir(reponse.erreur, null);
      if (reponse.lecture.etat === "pret") return finir(null, reponse.lecture.sons);
      if (reponse.lecture.etat === "echec") return finir(reponse.lecture.message, null);
      if (Date.now() > fin) {
        return finir(
          "La fenêtre TikTok n'a pas encore répondu (elle est peut-être prise par une publication). Relance la recherche dans un instant, ou donne le titre exact.",
          null,
        );
      }
      await new Promise((suite) => setTimeout(suite, PAS_SONS_MS));
    }
  }

  if (musique) {
    return (
      <div className="min-w-0">
        <p className={CLASSE_LIBELLE}>Son de la publication</p>
        <p className="flex min-w-0 items-center gap-2 rounded-[10px] border border-border bg-card p-3 text-[13px] font-semibold">
          <Music
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          <span className="min-w-0 flex-1 break-words">
            {musique.titre}
            {musique.artiste ? ` · ${musique.artiste}` : ""}
          </span>
          <button
            type="button"
            onClick={() => onChange(undefined)}
            aria-label="Retirer le son"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground outline-none hover:bg-alert-50 hover:text-alert-700 focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-2.5">
      <div>
        <p className={CLASSE_LIBELLE}>
          Son de la bibliothèque TikTok (facultatif)
        </p>
        <p className={CLASSE_AIDE}>
          La bibliothèque est lue dans la fenêtre TikTok du compte : la
          première recherche prend jusqu&apos;à une minute, les suivantes
          quelques secondes. Pour une entreprise, une musique connue demande
          en général une licence.
        </p>
      </div>
      <div className="grid min-w-0 gap-2">
        <div className="min-w-0">
          <label htmlFor={`${id}-mot`} className="sr-only">
            Titre ou artiste
          </label>
          <input
            id={`${id}-mot`}
            type="search"
            placeholder="Titre ou artiste (vide : la liste ci-dessous)"
            maxLength={100}
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            onKeyDown={(e) => {
              // Entrée cherche, sans enregistrer la publication.
              if (e.key !== "Enter") return;
              e.preventDefault();
              void chercher();
            }}
            className={CLASSE_CHAMP}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-onglet`} className="sr-only">
            Liste à afficher quand rien n&apos;est cherché
          </label>
          <select
            id={`${id}-onglet`}
            value={onglet}
            disabled={recherche.trim() !== ""}
            onChange={(e) => setOnglet(e.target.value as OngletSonsTiktok)}
            className={CLASSE_LISTE}
          >
            {onglets.map((o) => (
              <option key={o} value={o}>
                {LIBELLES_ONGLET_SONS_TIKTOK[o]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={() => void chercher()}
        disabled={enCours}
      >
        <Search aria-hidden="true" />
        {enCours ? "Lecture dans la fenêtre TikTok…" : "Voir les sons"}
      </Button>
      <div aria-live="polite">
        {erreur && (
          <p className="text-[13px] font-bold text-alert-700">{erreur}</p>
        )}
        {trouves?.length === 0 && (
          <p className={CLASSE_AIDE}>Aucun son trouvé.</p>
        )}
      </div>
      {trouves && trouves.length > 0 && (
        <ul className="max-h-80 space-y-2 overflow-y-auto">
          {trouves.map((son, rang) => (
            <li
              key={`${rang}-${son.titre}`}
              className="flex min-w-0 items-center gap-2 rounded-[10px] border border-border bg-card p-2.5"
            >
              <p className="min-w-0 flex-1 text-[13px] leading-snug font-bold">
                <span className="block break-words">{son.titre}</span>
                <span className="block text-xs font-semibold break-words text-muted-foreground">
                  {[
                    son.artiste,
                    son.dureeSecondes ? duree(son.dureeSecondes) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </p>
              <Button
                type="button"
                variant="outline"
                aria-label={`Choisir ${son.titre}`}
                onClick={() =>
                  onChange({
                    titre: son.titre,
                    artiste: son.artiste ?? undefined,
                  })
                }
              >
                Choisir
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="min-w-0 space-y-2 rounded-[10px] border border-dashed border-border p-2.5">
        <p className={CLASSE_AIDE}>
          Ou donne le titre exact, tel que TikTok l&apos;affiche : la fenêtre
          le cherchera au moment de publier. Introuvable : rien ne part.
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
    </div>
  );
}

export function ReglagesTiktok({
  canalId,
  disponibles,
  tiktok,
  video,
  marqueId,
  maj,
  interrupteur,
}: ReglagesTiktokProps) {
  const idVolume = useId();
  const a = (cle: CleOption) => disponibles.includes(cle);
  if (
    !a("sonTiktok") &&
    !a("texteSurVideoTiktok") &&
    !a("couvertureTiktok") &&
    !a("lieuTiktok") &&
    !a("publicAdulteTiktok")
  ) {
    return null;
  }
  const musique = tiktok.musique;
  /** Sans titre, il n'y a pas de son : le reste du bloc s'efface avec lui. */
  const majMusique = (valeurs: Partial<NonNullable<OptionsTiktok["musique"]>>) => {
    const suivante = { ...(musique ?? { titre: "" }), ...valeurs };
    maj({ musique: suivante.titre.trim() === "" ? undefined : suivante });
  };

  return (
    <Groupe titre="Par la fenêtre TikTok connectée">
      {a("sonTiktok") && (
        <>
          <ChoixSonTiktok
            canalId={canalId}
            video={video}
            musique={musique}
            onChange={(choisie) => maj({ musique: choisie })}
          />
          {musique && (
            <>
              {video && (
                <>
                  <div className="min-w-0">
                    <label htmlFor={idVolume} className={CLASSE_LIBELLE}>
                      Volume du son (en décibels)
                    </label>
                    <input
                      id={idVolume}
                      type="number"
                      inputMode="numeric"
                      min={VOLUME_SON_TIKTOK.min}
                      max={VOLUME_SON_TIKTOK.max}
                      step={1}
                      value={musique.volume ?? 0}
                      aria-describedby={`${idVolume}-aide`}
                      onChange={(e) => {
                        const lu = Math.round(Number(e.target.value));
                        majMusique({
                          volume:
                            Number.isFinite(lu) && lu !== 0 ? lu : undefined,
                        });
                      }}
                      className={CLASSE_CHAMP}
                    />
                    <p id={`${idVolume}-aide`} className={CLASSE_AIDE}>
                      0 : le volume d&apos;origine du son. En dessous de 0, le
                      son est moins fort (−12 pour un fond sous une voix). De{" "}
                      {VOLUME_SON_TIKTOK.min} à {VOLUME_SON_TIKTOK.max}.
                    </p>
                  </div>
                  {interrupteur({
                    libelle: "Couper le son d'origine de la vidéo",
                    aide: "Il ne reste que le son choisi. À laisser éteint quand quelqu'un parle dans la vidéo.",
                    coche: musique.couperSonVideo ?? false,
                    onChange: (coche) =>
                      majMusique({ couperSonVideo: coche || undefined }),
                  })}
                </>
              )}
            </>
          )}
        </>
      )}

      {a("texteSurVideoTiktok") && (
        <ChampTexte
          libelle="Texte sur la vidéo (facultatif)"
          exemple="Quelques mots affichés sur la vidéo"
          max={200}
          valeur={tiktok.texteSurVideo ?? ""}
          onChange={(texteSurVideo) =>
            maj({ texteSurVideo: texteSurVideo === "" ? undefined : texteSurVideo })
          }
          aide="Posé au centre de la vidéo, dans le style de base de TikTok, pendant toute sa durée."
        />
      )}

      {a("couvertureTiktok") && (
        <ImageAChoisir
          libelle="Couverture de la vidéo (facultatif)"
          aide="Une image JPEG ou PNG de la médiathèque, montrée sur le profil et avant la lecture. Sans elle, TikTok prend le début de la vidéo."
          image={tiktok.couverture}
          marqueId={marqueId}
          onChange={(couverture) => maj({ couverture })}
        />
      )}

      {a("lieuTiktok") && (
        <ChampTexte
          libelle="Lieu (facultatif)"
          exemple="Nom exact du lieu, comme TikTok le propose"
          max={160}
          valeur={tiktok.lieu ?? ""}
          onChange={(lieu) => maj({ lieu: lieu === "" ? undefined : lieu })}
          aide="Plusieurs lieux du même nom : ajoute un bout de son adresse après « • » (Lyon • Auvergne)."
        />
      )}

      {a("publicAdulteTiktok") &&
        interrupteur({
          libelle: "Réserver aux 18 ans et plus",
          aide: "Le « Contrôle du public » de TikTok : la vidéo n'est montrée qu'aux adultes.",
          coche: tiktok.reserveAdultes ?? false,
          onChange: (coche) => maj({ reserveAdultes: coche || undefined }),
        })}
    </Groupe>
  );
}
