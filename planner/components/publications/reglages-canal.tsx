"use client";

/**
 * Réglages d'un canal choisi, dans l'éditeur : un bloc repliable avec le
 * format, le titre quand il en faut un, le texte propre au canal et les
 * options du réseau (bouton et dates d'une fiche Google, confidentialité
 * TikTok, visibilité YouTube…).
 *
 * Les problèmes relevés par les contrôles pour CE canal restent visibles même
 * bloc replié : on sait tout de suite où regarder.
 */
import { ChevronDown, CircleAlert, TriangleAlert, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { ChampDateHeure } from "@planner/components/commun/champ-date-heure";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
  CLASSE_ZONE_TEXTE,
} from "@planner/components/commun/styles-formulaire";
import {
  changerFormat,
  type CibleSaisie,
} from "@planner/components/publications/formulaire";
import { ImageAChoisir } from "@planner/components/publications/image-a-choisir";
import { ReglagesArticle } from "@planner/components/publications/reglages-article";
import { ReglagesLinkedin } from "@planner/components/publications/reglages-linkedin";
import { ReglagesTiktok } from "@planner/components/publications/reglages-tiktok";
import { ReglagesMeta } from "@planner/components/publications/reglages-meta";
import { Switch } from "@planner/components/ui/switch";
import { formatNombre } from "@planner/lib/format";
import { LIBELLES_FORMAT } from "@planner/lib/labels";
import { TITRE_CIBLE_MAX } from "@planner/lib/publications/schemas";
import type { MediaVue } from "@planner/lib/publications/vues";
import {
  BOUTONS_GBP,
  CATEGORIES_YOUTUBE,
  compterHashtags,
  CONFIDENTIALITES_TIKTOK,
  LIBELLES_BOUTON_GBP,
  LIBELLES_CONFIDENTIALITE_TIKTOK,
  LIBELLES_VISIBILITE_YOUTUBE,
  longueurMotsCles,
  longueurTexte,
  MOTS_CLES_YOUTUBE_MAX,
  optionsDisponibles,
  regleFormat,
  RESEAUX,
  VISIBILITES_YOUTUBE,
  type BoutonGbp,
  type ConfidentialiteTiktok,
  type OptionsCible,
  type ResultatControle,
  type VisibiliteYoutube,
  LANGUES_YOUTUBE,
  LIBELLES_LICENCE_YOUTUBE,
  LICENCES_YOUTUBE,
  type OptionsYoutube,
} from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export interface ReglagesCanalProps {
  cible: CibleSaisie;
  /** Libellé du canal (« @atelier.demo »). */
  libelle: string;
  /** Fuseau du client, pour les dates d'un événement ou d'une offre. */
  fuseau: string;
  texteCommun: string;
  /** Médias de la publication, dans l'ordre (texte alternatif des images). */
  medias?: readonly MediaVue[];
  /** Client de la publication (sa médiathèque sert à choisir la couverture d'un Reel). */
  marqueId?: string | null;
  /** Résultat des contrôles pour ce canal. */
  controle?: ResultatControle;
  onChange(modifier: (cible: CibleSaisie) => CibleSaisie): void;
  /** Absent : pas de bouton pour retirer le canal (carte d'une proposition de l'agent). */
  onRetirer?(): void;
  disabled?: boolean;
  /** Le texte est saisi ailleurs (carte d'une proposition, section 62) : pas de bloc « Texte propre ». */
  sansTexte?: boolean;
  /** Ouvert d'emblée. */
  ouvertAuDepart?: boolean;
}

/** Un format demande-t-il une saisie dès le départ ? (Le bloc s'ouvre alors tout seul.) */
function demandeUneSaisie(cible: CibleSaisie): boolean {
  const regle = regleFormat(cible.reseau, cible.format);
  if (!regle) return true;
  return (
    regle.titreObligatoire ||
    regle.options.includes("confidentialite") ||
    regle.options.includes("datesEvenement") ||
    regle.options.includes("corpsArticle")
  );
}

function Interrupteur({
  libelle,
  aide,
  coche,
  onChange,
  disabled,
}: {
  libelle: string;
  aide?: string;
  coche: boolean;
  onChange(coche: boolean): void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3">
      <span className="min-w-0">
        <span
          id={id}
          className="block text-[13px] leading-snug font-bold text-foreground"
        >
          {libelle}
        </span>
        {aide && (
          <span className="block text-xs text-muted-foreground">{aide}</span>
        )}
      </span>
      <Switch
        checked={coche}
        onCheckedChange={(valeur) => onChange(valeur)}
        disabled={disabled}
        aria-labelledby={id}
      />
    </label>
  );
}

function Compteur({
  valeur,
  max,
  unite,
}: {
  valeur: number;
  max: number;
  unite: string;
}) {
  const depasse = valeur > max;
  return (
    <span
      className={cn(
        "text-xs tabular-nums",
        depasse
          ? "font-extrabold text-alert-700"
          : "font-semibold text-muted-foreground",
      )}
    >
      {formatNombre(valeur)} / {formatNombre(max)} {unite}
      {depasse && <span className="sr-only"> (limite dépassée)</span>}
    </span>
  );
}

function Champ({
  id,
  libelle,
  children,
}: {
  id: string;
  libelle: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_LIBELLE}>
        {libelle}
      </label>
      {children}
    </div>
  );
}

/** « visite, atelier bois » → ["visite", "atelier bois"], sans doublon ni mot d'une seule lettre. */
export function lireMotsCles(saisie: string): string[] {
  const mots = saisie
    .split(/[,;\n]+/)
    .map((mot) => mot.replace(/[<>#]/g, "").trim().slice(0, 100).trim())
    .filter((mot) => mot.length >= 2);
  return [...new Set(mots)].slice(0, 200);
}

function ChampMotsCles({
  motsCles,
  onChange,
}: {
  motsCles: readonly string[];
  onChange(motsCles: string[]): void;
}) {
  const id = useId();
  // La frappe est gardée telle quelle (virgule en cours) ; les options ne reçoivent que la liste lue.
  const [saisie, setSaisie] = useState(() => motsCles.join(", "));
  return (
    <Champ
      id={id}
      libelle={
        <span className="flex items-baseline justify-between gap-2">
          <span>Mots-clés (facultatif)</span>
          <Compteur
            valeur={longueurMotsCles(lireMotsCles(saisie))}
            max={MOTS_CLES_YOUTUBE_MAX}
            unite=""
          />
        </span>
      }
    >
      <input
        id={id}
        type="text"
        placeholder="atelier, visite guidée, artisanat"
        value={saisie}
        aria-describedby={`${id}-aide`}
        onChange={(e) => {
          setSaisie(e.target.value);
          onChange(lireMotsCles(e.target.value));
        }}
        className={CLASSE_CHAMP}
      />
      <p id={`${id}-aide`} className={CLASSE_AIDE}>
        Séparés par des virgules. YouTube ne les affiche pas sous la vidéo.
      </p>
    </Champ>
  );
}

export function ReglagesCanal({
  cible,
  libelle,
  fuseau,
  texteCommun,
  medias = [],
  marqueId = null,
  controle,
  onChange,
  onRetirer,
  disabled = false,
  sansTexte = false,
  ouvertAuDepart = false,
}: ReglagesCanalProps) {
  const id = useId();
  const [ouvert, setOuvert] = useState(() => ouvertAuDepart || demandeUneSaisie(cible));
  const def = RESEAUX[cible.reseau];
  const regle = regleFormat(cible.reseau, cible.format);
  const options = optionsDisponibles(cible.reseau, cible.format);
  const bloquants = controle?.bloquants ?? [];
  const avertissements = controle?.avertissements ?? [];
  const avecTitre =
    (regle?.titreObligatoire ?? false) ||
    (regle?.titrePropose ?? false) ||
    cible.titre.trim() !== "";
  const textePublie = regle?.textePublie ?? true;

  function majOptions<K extends keyof OptionsCible>(
    bloc: K,
    valeurs: Partial<NonNullable<OptionsCible[K]>>,
  ) {
    onChange((c) => ({
      ...c,
      options: { ...c.options, [bloc]: { ...c.options[bloc], ...valeurs } },
    }));
  }

  const gbp = cible.options.gbp ?? {};
  const tiktok = cible.options.tiktok ?? {};
  const youtube = cible.options.youtube ?? {};

  return (
    <section
      aria-label={`Réglages de ${libelle}`}
      className={cn(
        "min-w-0 rounded-[14px] border bg-card",
        bloquants.length > 0 ? "border-alert-500/60" : "border-border",
      )}
    >
      <div className="flex min-w-0 items-center gap-1 p-1.5">
        <button
          type="button"
          onClick={() => setOuvert((o) => !o)}
          aria-expanded={ouvert}
          aria-controls={`${id}-corps`}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-[10px] px-2 text-left outline-none hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          <PastilleReseau reseau={cible.reseau} taille="md" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-extrabold text-foreground">
              {libelle}
            </span>
            <span className="block truncate text-xs font-semibold text-muted-foreground">
              {LIBELLES_FORMAT[cible.format]}
              {cible.textePropre && cible.texte.trim() !== ""
                ? " · texte propre"
                : ""}
            </span>
          </span>
          {bloquants.length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-alert-50 px-2 py-0.5 text-[11px] font-extrabold text-alert-700">
              <CircleAlert aria-hidden="true" className="size-3" />
              {bloquants.length}
              <span className="sr-only">
                {bloquants.length > 1 ? " points bloquants" : " point bloquant"}
              </span>
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform",
              ouvert && "rotate-180",
            )}
          />
        </button>
        {onRetirer && (
        <button
          type="button"
          onClick={onRetirer}
          disabled={disabled}
          aria-label={`Retirer ${libelle} de la publication`}
          title="Retirer ce canal"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground outline-none hover:bg-alert-50 hover:text-alert-700 focus-visible:ring-4 focus-visible:ring-navy-100 disabled:opacity-50"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
        )}
      </div>

      {(bloquants.length > 0 || avertissements.length > 0) && (
        <ul className="space-y-1.5 px-3.5 pb-3">
          {bloquants.map((message) => (
            <li
              key={message}
              className="flex items-start gap-1.5 text-[13px] leading-snug font-bold text-alert-700"
            >
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0"
              />
              <span>
                <span className="sr-only">Bloquant : </span>
                {message}
              </span>
            </li>
          ))}
          {avertissements.map((message) => (
            <li
              key={message}
              className="flex items-start gap-1.5 text-[13px] leading-snug font-semibold text-gold-700"
            >
              <TriangleAlert
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0"
              />
              <span>
                <span className="sr-only">À vérifier : </span>
                {message}
              </span>
            </li>
          ))}
        </ul>
      )}

      {ouvert && (
        <fieldset
          id={`${id}-corps`}
          disabled={disabled}
          className="min-w-0 space-y-4 border-0 border-t border-border p-3.5"
        >
          <legend className="sr-only">Réglages de {libelle}</legend>

          {/* Format */}
          {def.formats.length > 1 && (
            <div
              role="radiogroup"
              aria-labelledby={`${id}-format`}
              className="min-w-0"
            >
              <p id={`${id}-format`} className={CLASSE_LIBELLE}>
                Format
              </p>
              <div className="flex flex-wrap gap-1.5">
                {def.formats.map((format) => (
                  <label
                    key={format}
                    className={cn(
                      "inline-flex min-h-10 cursor-pointer items-center rounded-[12px] border px-3 text-[13px] font-bold transition-colors has-focus-visible:border-navy-700 has-focus-visible:ring-4 has-focus-visible:ring-navy-100",
                      cible.format === format
                        ? "border-navy-700 bg-navy-700 text-white"
                        : "border-border-strong bg-card text-foreground hover:bg-navy-50",
                    )}
                  >
                    <input
                      type="radio"
                      name={`${id}-format`}
                      checked={cible.format === format}
                      onChange={() => onChange((c) => changerFormat(c, format))}
                      className="sr-only"
                    />
                    {LIBELLES_FORMAT[format]}
                  </label>
                ))}
              </div>
            </div>
          )}
          {regle && <p className={cn(CLASSE_AIDE, "mt-0")}>{regle.aide}</p>}

          {/* Titre */}
          {avecTitre && (
            <Champ
              id={`${id}-titre`}
              libelle={
                <span className="flex items-baseline justify-between gap-2">
                  <span>
                    {regle?.titrePropose ? "Titre du document" : "Titre"}
                    {regle?.titreObligatoire ? "" : " (facultatif)"}
                  </span>
                  {def.titreMax !== null && (
                    <Compteur
                      valeur={cible.titre.trim().length}
                      max={def.titreMax}
                      unite=""
                    />
                  )}
                </span>
              }
            >
              <input
                id={`${id}-titre`}
                type="text"
                value={cible.titre}
                maxLength={TITRE_CIBLE_MAX}
                onChange={(e) =>
                  onChange((c) => ({ ...c, titre: e.target.value }))
                }
                className={CLASSE_CHAMP}
              />
            </Champ>
          )}

          {/* Texte propre au canal */}
          {sansTexte ? null : textePublie ? (
            <div className="min-w-0 space-y-2">
              <Interrupteur
                libelle="Texte propre à ce canal"
                aide="Sinon, c'est le texte commun qui part."
                coche={cible.textePropre}
                onChange={(coche) =>
                  onChange((c) => ({
                    ...c,
                    textePropre: coche,
                    // On part du texte commun : il n'y a plus qu'à l'adapter.
                    texte:
                      coche && c.texte.trim() === "" ? texteCommun : c.texte,
                  }))
                }
              />
              {cible.textePropre && (
                <div>
                  <label htmlFor={`${id}-texte`} className="sr-only">
                    Texte pour {libelle}
                  </label>
                  <textarea
                    id={`${id}-texte`}
                    value={cible.texte}
                    onChange={(e) =>
                      onChange((c) => ({ ...c, texte: e.target.value }))
                    }
                    rows={5}
                    className={CLASSE_ZONE_TEXTE}
                  />
                  <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                    {def.texteMax !== null && (
                      <Compteur
                        valeur={longueurTexte(cible.texte)}
                        max={def.texteMax}
                        unite="caractères"
                      />
                    )}
                    {def.hashtagsMax !== null && (
                      <Compteur
                        valeur={compterHashtags(cible.texte)}
                        max={def.hashtagsMax}
                        unite="hashtags"
                      />
                    )}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className={cn(CLASSE_AIDE, "mt-0")}>
              Avec ce format, seul le média est publié : le texte ne part pas.
            </p>
          )}

          {/* Fiche Google */}
          {options.includes("datesEvenement") && (
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <ChampDateHeure
                valeur={gbp.debut ?? null}
                onChange={(valeur) =>
                  majOptions("gbp", { debut: valeur ?? undefined })
                }
                fuseau={fuseau}
                libelle={
                  cible.format === "GBP_OFFRE"
                    ? "Début de l'offre"
                    : "Début de l'événement"
                }
              />
              <ChampDateHeure
                valeur={gbp.fin ?? null}
                onChange={(valeur) =>
                  majOptions("gbp", { fin: valeur ?? undefined })
                }
                fuseau={fuseau}
                libelle={
                  cible.format === "GBP_OFFRE"
                    ? "Fin de l'offre"
                    : "Fin de l'événement"
                }
              />
            </div>
          )}
          {options.includes("boutonAction") && (
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Champ id={`${id}-bouton`} libelle="Bouton d'action">
                <select
                  id={`${id}-bouton`}
                  value={gbp.bouton?.type ?? ""}
                  onChange={(e) => {
                    const type = e.target.value as BoutonGbp | "";
                    majOptions("gbp", {
                      bouton:
                        type === ""
                          ? undefined
                          : { type, url: gbp.bouton?.url },
                    });
                  }}
                  className={CLASSE_LISTE}
                >
                  <option value="">Aucun bouton</option>
                  {BOUTONS_GBP.map((type) => (
                    <option key={type} value={type}>
                      {LIBELLES_BOUTON_GBP[type]}
                    </option>
                  ))}
                </select>
              </Champ>
              {gbp.bouton && gbp.bouton.type !== "APPELER" && (
                <Champ id={`${id}-bouton-url`} libelle="Adresse du bouton">
                  <input
                    id={`${id}-bouton-url`}
                    type="url"
                    inputMode="url"
                    placeholder="https://"
                    value={gbp.bouton.url ?? ""}
                    onChange={(e) =>
                      majOptions("gbp", {
                        bouton: {
                          type: gbp.bouton!.type,
                          url: e.target.value || undefined,
                        },
                      })
                    }
                    className={CLASSE_CHAMP}
                  />
                </Champ>
              )}
            </div>
          )}
          {options.includes("offre") && (
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Champ id={`${id}-code`} libelle="Code promo (facultatif)">
                <input
                  id={`${id}-code`}
                  type="text"
                  maxLength={58}
                  value={gbp.codePromo ?? ""}
                  onChange={(e) =>
                    majOptions("gbp", {
                      codePromo: e.target.value || undefined,
                    })
                  }
                  className={CLASSE_CHAMP}
                />
              </Champ>
              <Champ
                id={`${id}-lien-offre`}
                libelle="Lien de l'offre (facultatif)"
              >
                <input
                  id={`${id}-lien-offre`}
                  type="url"
                  inputMode="url"
                  placeholder="https://"
                  value={gbp.lienOffre ?? ""}
                  onChange={(e) =>
                    majOptions("gbp", {
                      lienOffre: e.target.value || undefined,
                    })
                  }
                  className={CLASSE_CHAMP}
                />
              </Champ>
              <div className="sm:col-span-2">
                <Champ
                  id={`${id}-conditions`}
                  libelle="Conditions (facultatif)"
                >
                  <textarea
                    id={`${id}-conditions`}
                    rows={2}
                    value={gbp.conditions ?? ""}
                    onChange={(e) =>
                      majOptions("gbp", {
                        conditions: e.target.value || undefined,
                      })
                    }
                    className={CLASSE_ZONE_TEXTE}
                  />
                </Champ>
              </div>
            </div>
          )}

          {/* TikTok */}
          {options.includes("confidentialite") && (
            <Champ
              id={`${id}-confidentialite`}
              libelle="Qui peut voir la publication ?"
            >
              <select
                id={`${id}-confidentialite`}
                value={tiktok.confidentialite ?? ""}
                aria-invalid={tiktok.confidentialite ? undefined : true}
                onChange={(e) =>
                  majOptions("tiktok", {
                    confidentialite: (e.target.value || undefined) as
                      ConfidentialiteTiktok | undefined,
                  })
                }
                className={CLASSE_LISTE}
              >
                <option value="">À choisir…</option>
                {CONFIDENTIALITES_TIKTOK.map((valeur) => (
                  <option key={valeur} value={valeur}>
                    {LIBELLES_CONFIDENTIALITE_TIKTOK[valeur]}
                  </option>
                ))}
              </select>
            </Champ>
          )}
          {options.includes("interactions") && (
            <div className="space-y-1">
              <Interrupteur
                libelle="Autoriser les commentaires"
                coche={tiktok.commentaires ?? true}
                onChange={(coche) =>
                  majOptions("tiktok", { commentaires: coche })
                }
              />
              {cible.format === "VIDEO" && (
                <>
                  <Interrupteur
                    libelle="Autoriser les duos"
                    coche={tiktok.duo ?? false}
                    onChange={(coche) => majOptions("tiktok", { duo: coche })}
                  />
                  <Interrupteur
                    libelle="Autoriser les collages"
                    coche={tiktok.collage ?? false}
                    onChange={(coche) =>
                      majOptions("tiktok", { collage: coche })
                    }
                  />
                </>
              )}
            </div>
          )}
          {options.includes("contenuCommercial") && (
            <div className="space-y-2">
              <Interrupteur
                libelle="Contenu commercial"
                aide="À déclarer si la publication fait la promotion d'une marque."
                coche={tiktok.contenuCommercial ?? false}
                onChange={(coche) =>
                  majOptions("tiktok", { contenuCommercial: coche })
                }
              />
              {tiktok.contenuCommercial && (
                <div className="space-y-1 rounded-[12px] bg-navy-50 px-3 py-2">
                  {(
                    [
                      ["promotionPropreMarque", "Pour la marque du client"],
                      [
                        "partenariatRemunere",
                        "Pour un partenaire (partenariat rémunéré)",
                      ],
                    ] as const
                  ).map(([cle, texte]) => (
                    <label
                      key={cle}
                      className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-foreground"
                    >
                      <input
                        type="checkbox"
                        checked={tiktok[cle] ?? false}
                        onChange={(e) =>
                          majOptions("tiktok", { [cle]: e.target.checked })
                        }
                        className="size-[18px] shrink-0 accent-navy-700"
                      />
                      {texte}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          {options.includes("contenuGenereParIa") && (
            <Interrupteur
              libelle="Contenu généré par IA"
              coche={tiktok.contenuGenereParIa ?? false}
              onChange={(coche) =>
                majOptions("tiktok", { contenuGenereParIa: coche })
              }
            />
          )}

          {/* YouTube */}
          {(options.includes("visibilite") ||
            options.includes("categorie")) && (
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              {options.includes("visibilite") && (
                <Champ id={`${id}-visibilite`} libelle="Visibilité">
                  <select
                    id={`${id}-visibilite`}
                    value={youtube.visibilite ?? "PUBLIQUE"}
                    onChange={(e) =>
                      majOptions("youtube", {
                        visibilite: e.target.value as VisibiliteYoutube,
                      })
                    }
                    className={CLASSE_LISTE}
                  >
                    {VISIBILITES_YOUTUBE.map((valeur) => (
                      <option key={valeur} value={valeur}>
                        {LIBELLES_VISIBILITE_YOUTUBE[valeur]}
                      </option>
                    ))}
                  </select>
                </Champ>
              )}
              {options.includes("categorie") && (
                <Champ id={`${id}-categorie`} libelle="Catégorie (facultatif)">
                  <select
                    id={`${id}-categorie`}
                    value={youtube.categorie ?? ""}
                    onChange={(e) =>
                      majOptions("youtube", {
                        categorie: e.target.value || undefined,
                      })
                    }
                    className={CLASSE_LISTE}
                  >
                    <option value="">Aucune</option>
                    {CATEGORIES_YOUTUBE.map((categorie) => (
                      <option key={categorie.id} value={categorie.id}>
                        {categorie.libelle}
                      </option>
                    ))}
                  </select>
                </Champ>
              )}
            </div>
          )}
          {options.includes("publicEnfants") && (
            <Interrupteur
              libelle="Vidéo conçue pour les enfants"
              coche={youtube.publicEnfants ?? false}
              onChange={(coche) =>
                majOptions("youtube", { publicEnfants: coche })
              }
            />
          )}
          {options.includes("contenuIaYoutube") && (
            <Interrupteur
              libelle="Contenu modifié ou synthétique"
              aide="À déclarer pour une vidéo réaliste fabriquée ou modifiée par une IA."
              coche={youtube.contenuGenereParIa ?? false}
              onChange={(coche) =>
                majOptions("youtube", {
                  contenuGenereParIa: coche || undefined,
                })
              }
            />
          )}
          {options.includes("motsCles") && (
            <ChampMotsCles
              motsCles={youtube.motsCles ?? []}
              onChange={(motsCles) => majOptions("youtube", { motsCles })}
            />
          )}
          {options.includes("miniature") && (
            <ImageAChoisir
              libelle="Miniature (facultatif)"
              aide="Une image JPEG ou PNG, posée dès que la vidéo est sur la chaîne."
              image={youtube.miniature}
              marqueId={marqueId}
              onChange={(miniature) => majOptions("youtube", { miniature })}
            />
          )}
          {options.includes("diffusionYoutube") && (
            <>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                <Champ id={`${id}-promotion`} libelle="Promotion rémunérée">
                  <select
                    id={`${id}-promotion`}
                    value={
                      youtube.promotionRemuneree === undefined
                        ? ""
                        : youtube.promotionRemuneree
                          ? "oui"
                          : "non"
                    }
                    onChange={(e) =>
                      majOptions("youtube", {
                        promotionRemuneree:
                          e.target.value === ""
                            ? undefined
                            : e.target.value === "oui",
                      })
                    }
                    className={CLASSE_LISTE}
                  >
                    <option value="">Rien de déclaré</option>
                    <option value="non">Non, aucune promotion rémunérée</option>
                    <option value="oui">
                      Oui, placement de produit ou sponsoring
                    </option>
                  </select>
                </Champ>
                <Champ
                  id={`${id}-langue`}
                  libelle="Langue de la vidéo (facultatif)"
                >
                  <select
                    id={`${id}-langue`}
                    value={youtube.langue ?? ""}
                    onChange={(e) =>
                      majOptions("youtube", {
                        langue: (e.target.value ||
                          undefined) as OptionsYoutube["langue"],
                      })
                    }
                    className={CLASSE_LISTE}
                  >
                    <option value="">Non précisée</option>
                    {LANGUES_YOUTUBE.map((langue) => (
                      <option key={langue.id} value={langue.id}>
                        {langue.libelle}
                      </option>
                    ))}
                  </select>
                </Champ>
                <Champ
                  id={`${id}-tournage`}
                  libelle="Date d'enregistrement (facultatif)"
                >
                  <input
                    id={`${id}-tournage`}
                    type="date"
                    value={youtube.dateEnregistrement ?? ""}
                    onChange={(e) =>
                      majOptions("youtube", {
                        dateEnregistrement: e.target.value || undefined,
                      })
                    }
                    className={CLASSE_CHAMP}
                  />
                </Champ>
                <Champ id={`${id}-licence`} libelle="Licence">
                  <select
                    id={`${id}-licence`}
                    value={youtube.licence ?? "STANDARD"}
                    onChange={(e) =>
                      majOptions("youtube", {
                        licence:
                          e.target.value === "CREATIVE_COMMONS"
                            ? "CREATIVE_COMMONS"
                            : undefined,
                      })
                    }
                    className={CLASSE_LISTE}
                  >
                    {LICENCES_YOUTUBE.map((licence) => (
                      <option key={licence} value={licence}>
                        {LIBELLES_LICENCE_YOUTUBE[licence]}
                      </option>
                    ))}
                  </select>
                </Champ>
              </div>
              <Interrupteur
                libelle="Autoriser l'intégration"
                aide="La vidéo peut être affichée sur d'autres sites."
                coche={youtube.integration !== false}
                onChange={(coche) =>
                  majOptions("youtube", {
                    integration: coche ? undefined : false,
                  })
                }
              />
              <Interrupteur
                libelle="Prévenir les abonnés"
                aide="Publier dans le flux « Abonnements » et envoyer la notification."
                coche={youtube.notifierAbonnes !== false}
                onChange={(coche) =>
                  majOptions("youtube", {
                    notifierAbonnes: coche ? undefined : false,
                  })
                }
              />
            </>
          )}

          {/* Instagram */}
          {options.includes("partagerDansLeFil") && (
            <Interrupteur
              libelle="Montrer aussi dans le fil du compte"
              aide="Sinon, le Reel n'apparaît que dans l'onglet Reels."
              coche={cible.options.instagram?.partagerDansLeFil ?? true}
              onChange={(coche) =>
                majOptions("instagram", { partagerDansLeFil: coche })
              }
            />
          )}

          {(cible.reseau === "INSTAGRAM" || cible.reseau === "FACEBOOK") && (
            <ReglagesMeta
              reseau={cible.reseau}
              canalId={cible.canalId}
              disponibles={options}
              instagram={cible.options.instagram ?? {}}
              facebook={cible.options.facebook ?? {}}
              medias={medias}
              marqueId={marqueId}
              majInstagram={(valeurs) => majOptions("instagram", valeurs)}
              majFacebook={(valeurs) => majOptions("facebook", valeurs)}
              interrupteur={(props) => (
                <Interrupteur key={props.libelle} {...props} />
              )}
            />
          )}

          {cible.reseau === "TIKTOK" && (
            <ReglagesTiktok
              canalId={cible.canalId}
              disponibles={options}
              tiktok={tiktok}
              video={cible.format === "VIDEO"}
              marqueId={marqueId}
              maj={(valeurs) => majOptions("tiktok", valeurs)}
              interrupteur={(props) => (
                <Interrupteur key={props.libelle} {...props} />
              )}
            />
          )}

          {cible.reseau === "LINKEDIN" && (
            <ReglagesLinkedin
              disponibles={options}
              linkedin={cible.options.linkedin ?? {}}
              medias={medias}
              texte={cible.texte ?? texteCommun}
              marqueId={marqueId}
              maj={(valeurs) => majOptions("linkedin", valeurs)}
              interrupteur={(props) => (
                <Interrupteur key={props.libelle} {...props} />
              )}
            />
          )}

          {/* Site web */}
          {options.includes("corpsArticle") && (
            <ReglagesArticle
              id={id}
              article={cible.options.siteWeb ?? {}}
              titre={cible.titre}
              resume={cible.texte ?? texteCommun}
              medias={medias}
              maj={(valeurs) => majOptions("siteWeb", valeurs)}
              disabled={disabled}
            />
          )}
        </fieldset>
      )}
    </section>
  );
}
