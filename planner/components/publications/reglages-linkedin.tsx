"use client";

/**
 * Réglages propres à LinkedIn dans l'éditeur (contrat, section 14) : audience,
 * commentaires, partenariat de marque, collaborateurs, mentions, images
 * (texte alternatif, identification, recadrage), vidéo (sous-titres,
 * miniature) et sondage. Posés par la fenêtre LinkedIn connectée. Affichés
 * dans le bloc du canal (`ReglagesCanal`).
 */
import { Plus, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
} from "@planner/components/commun/styles-formulaire";
import { ImageAChoisir } from "@planner/components/publications/image-a-choisir";
import {
  Groupe,
  TextesAlternatifs,
  lireNoms,
} from "@planner/components/publications/reglages-meta";
import type { MediaVue } from "@planner/lib/publications/vues";
import {
  AUDIENCES_LINKEDIN,
  COLLABORATEURS_LINKEDIN_MAX,
  COMMENTAIRES_LINKEDIN,
  DUREES_SONDAGE_LINKEDIN,
  LIBELLES_AUDIENCE_LINKEDIN,
  LIBELLES_COMMENTAIRES_LINKEDIN,
  LIBELLES_DUREE_SONDAGE_LINKEDIN,
  LIBELLES_RECADRAGE_LINKEDIN,
  MENTIONS_LINKEDIN_MAX,
  PERSONNES_LINKEDIN_MAX,
  RECADRAGES_LINKEDIN,
  SONDAGE_LINKEDIN,
  nomSeulLinkedin,
  type AudienceLinkedin,
  type CleOption,
  type CommentairesLinkedin,
  type DureeSondageLinkedin,
  type OptionsLinkedin,
  type RecadrageLinkedin,
} from "@planner/lib/reseaux";

const AIDE_HOMONYMES =
  "Deux personnes du même nom : ajoute un bout de son titre après « • » (Marie Dupont • Directrice).";

/** Une liste de noms saisis à la suite, séparés par des virgules. */
function ChampNoms({
  libelle,
  exemple,
  aide,
  max,
  noms,
  onChange,
}: {
  libelle: string;
  exemple: string;
  aide: ReactNode;
  max: number;
  noms: readonly string[];
  onChange(noms: string[] | undefined): void;
}) {
  const id = useId();
  const [saisie, setSaisie] = useState(() => noms.join(", "));
  const lus = lireNoms(saisie);
  const trop = lus.length > max;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_LIBELLE}>
        {libelle}
      </label>
      <input
        id={id}
        type="text"
        placeholder={exemple}
        value={saisie}
        aria-invalid={trop || undefined}
        aria-describedby={`${id}-aide`}
        onChange={(e) => {
          setSaisie(e.target.value);
          const retenus = lireNoms(e.target.value).slice(0, max);
          onChange(retenus.length > 0 ? retenus : undefined);
        }}
        className={CLASSE_CHAMP}
      />
      <p id={`${id}-aide`} className={CLASSE_AIDE}>
        {trop ? `${max} au plus : ${lus.length} sont inscrits. ` : ""}
        {aide}
      </p>
    </div>
  );
}

function Liste<T extends string>({
  libelle,
  aide,
  valeurs,
  libelles,
  valeur,
  onChange,
}: {
  libelle: string;
  aide?: string;
  valeurs: readonly T[];
  libelles: Record<T, string>;
  valeur: T;
  onChange(valeur: T): void;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_LIBELLE}>
        {libelle}
      </label>
      <select
        id={id}
        value={valeur}
        aria-describedby={aide ? `${id}-aide` : undefined}
        onChange={(e) => onChange(e.target.value as T)}
        className={CLASSE_LISTE}
      >
        {valeurs.map((v) => (
          <option key={v} value={v}>
            {libelles[v]}
          </option>
        ))}
      </select>
      {aide && (
        <p id={`${id}-aide`} className={CLASSE_AIDE}>
          {aide}
        </p>
      )}
    </div>
  );
}

type Sondage = NonNullable<OptionsLinkedin["sondage"]>;

function ChampSondage({
  sondage,
  avecMedias,
  onChange,
  interrupteur,
}: {
  sondage: Sondage | undefined;
  avecMedias: boolean;
  onChange(sondage: Sondage | undefined): void;
  interrupteur: ReglagesLinkedinProps["interrupteur"];
}) {
  const id = useId();
  // Le sondage affiché garde ses champs vides ; seuls les choix remplis sont enregistrés tels quels.
  const choix = sondage?.choix ?? [];
  const regler = (valeurs: Partial<Sondage>) =>
    onChange({ question: "", choix: ["", ""], ...sondage, ...valeurs });
  return (
    <div className="min-w-0 space-y-3">
      {interrupteur({
        libelle: "Ajouter un sondage",
        aide: avecMedias
          ? "Un sondage se publie sans image ni vidéo : retire d'abord les médias."
          : "Le texte de la publication reste au-dessus du sondage.",
        coche: Boolean(sondage),
        onChange: (coche) =>
          onChange(coche ? { question: "", choix: ["", ""] } : undefined),
      })}
      {sondage && (
        <>
          <div className="min-w-0">
            <label htmlFor={`${id}-question`} className={CLASSE_LIBELLE}>
              Question du sondage
            </label>
            <input
              id={`${id}-question`}
              type="text"
              maxLength={SONDAGE_LINKEDIN.question}
              value={sondage.question}
              aria-invalid={sondage.question.trim() === "" || undefined}
              onChange={(e) => regler({ question: e.target.value })}
              className={CLASSE_CHAMP}
            />
            <p className={CLASSE_AIDE}>
              {sondage.question.length} sur {SONDAGE_LINKEDIN.question}{" "}
              caractères.
            </p>
          </div>
          {choix.map((texte, rang) => (
            <div key={rang} className="min-w-0">
              <label
                htmlFor={`${id}-choix-${rang}`}
                className={CLASSE_LIBELLE}
              >
                Choix {rang + 1}
              </label>
              <div className="flex min-w-0 items-center gap-2">
                <input
                  id={`${id}-choix-${rang}`}
                  type="text"
                  maxLength={SONDAGE_LINKEDIN.choix}
                  value={texte}
                  aria-invalid={texte.trim() === "" || undefined}
                  onChange={(e) =>
                    regler({
                      choix: choix.map((c, r) =>
                        r === rang ? e.target.value : c,
                      ),
                    })
                  }
                  className={CLASSE_CHAMP}
                />
                {choix.length > SONDAGE_LINKEDIN.min && (
                  <button
                    type="button"
                    onClick={() =>
                      regler({ choix: choix.filter((_, r) => r !== rang) })
                    }
                    aria-label={`Retirer le choix ${rang + 1}`}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground outline-none hover:bg-alert-50 hover:text-alert-700 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
          {choix.length < SONDAGE_LINKEDIN.max && (
            <button
              type="button"
              onClick={() => regler({ choix: [...choix, ""] })}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[13px] font-bold outline-none hover:bg-navy-50 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus aria-hidden="true" className="size-4" />
              Ajouter un choix
            </button>
          )}
          <Liste<DureeSondageLinkedin>
            libelle="Durée du sondage"
            valeurs={DUREES_SONDAGE_LINKEDIN}
            libelles={LIBELLES_DUREE_SONDAGE_LINKEDIN}
            valeur={sondage.duree ?? "1_SEMAINE"}
            onChange={(duree) => regler({ duree })}
          />
        </>
      )}
    </div>
  );
}

export interface ReglagesLinkedinProps {
  /** Groupes d'options du format choisi. */
  disponibles: readonly CleOption[];
  linkedin: OptionsLinkedin;
  /** Médias de la publication, dans l'ordre. */
  medias: readonly MediaVue[];
  /** Texte qui partira sur ce canal (contrôle des mentions). */
  texte: string;
  /** Client de la publication : sa médiathèque sert à choisir la miniature d'une vidéo. */
  marqueId: string | null;
  maj(valeurs: Partial<OptionsLinkedin>): void;
  /** Rend un interrupteur du bloc (même apparence que les autres réglages du canal). */
  interrupteur(props: {
    libelle: string;
    aide?: string;
    coche: boolean;
    onChange(coche: boolean): void;
  }): ReactNode;
}

export function ReglagesLinkedin({
  disponibles,
  linkedin,
  medias,
  texte,
  marqueId,
  maj,
  interrupteur,
}: ReglagesLinkedinProps) {
  const a = (cle: CleOption) => disponibles.includes(cle);
  const images = medias.filter((media) => media.type === "IMAGE");
  const avecVideo = medias.some((media) => media.type === "VIDEO");
  const mentionsAbsentes = (linkedin.mentions ?? [])
    .map(nomSeulLinkedin)
    .filter((nom) => !texte.includes(`@${nom}`));
  if (
    !a("reglagesLinkedin") &&
    !a("collaborateursLinkedin") &&
    !a("mentionsLinkedin") &&
    !a("imagesLinkedin") &&
    !a("videoLinkedin") &&
    !a("sondageLinkedin")
  ) {
    return null;
  }

  return (
    <Groupe titre="Réglages LinkedIn">
      {a("reglagesLinkedin") && (
        <>
          <Liste<AudienceLinkedin>
            libelle="Qui peut voir le post ?"
            valeurs={AUDIENCES_LINKEDIN}
            libelles={LIBELLES_AUDIENCE_LINKEDIN}
            valeur={linkedin.audience ?? "TOUS"}
            onChange={(audience) =>
              maj({ audience: audience === "TOUS" ? undefined : audience })
            }
          />
          <Liste<CommentairesLinkedin>
            libelle="Qui peut commenter ?"
            valeurs={COMMENTAIRES_LINKEDIN}
            libelles={LIBELLES_COMMENTAIRES_LINKEDIN}
            valeur={linkedin.commentaires ?? "TOUS"}
            onChange={(commentaires) =>
              maj({
                commentaires:
                  commentaires === "TOUS" ? undefined : commentaires,
              })
            }
          />
          {interrupteur({
            libelle: "Partenariat de marque",
            aide: "À déclarer quand le post est rémunéré ou fait avec une marque : LinkedIn l'affiche sous ton nom.",
            coche: linkedin.partenariatDeMarque ?? false,
            onChange: (coche) =>
              maj({ partenariatDeMarque: coche || undefined }),
          })}
        </>
      )}

      {a("mentionsLinkedin") && (
        <ChampNoms
          libelle="Mentions dans le texte (facultatif)"
          exemple="Nom exact de la personne ou de la page"
          max={MENTIONS_LINKEDIN_MAX}
          noms={linkedin.mentions ?? []}
          onChange={(mentions) => maj({ mentions })}
          aide={
            <>
              Écris aussi « @Nom » dans le texte, à l&apos;endroit voulu : le
              Planner le transforme en vraie mention cliquable.{" "}
              {mentionsAbsentes.length > 0 && (
                <strong className="text-alert-700">
                  Il manque dans le texte :{" "}
                  {mentionsAbsentes.map((nom) => `@${nom}`).join(", ")}.{" "}
                </strong>
              )}
              {AIDE_HOMONYMES}
            </>
          }
        />
      )}

      {a("collaborateursLinkedin") && (
        <ChampNoms
          libelle="Collaborateurs (facultatif)"
          exemple="Nom exact de la personne ou de la page"
          max={COLLABORATEURS_LINKEDIN_MAX}
          noms={linkedin.collaborateurs ?? []}
          onChange={(collaborateurs) => maj({ collaborateurs })}
          aide="Invités comme co-auteurs du post : des relations ou des pages, séparées par des virgules. Si un nom est introuvable, rien ne part et le Planner le dit."
        />
      )}

      {a("imagesLinkedin") && images.length > 0 && (
        <>
          <TextesAlternatifs
            images={images}
            lignes={linkedin.textesAlternatifs ?? []}
            onChange={(lignes) =>
              maj({ textesAlternatifs: lignes.length > 0 ? lignes : undefined })
            }
          />
          <ChampNoms
            libelle="Personnes identifiées sur l'image (facultatif)"
            exemple="Nom exact de la personne ou de la page"
            max={PERSONNES_LINKEDIN_MAX}
            noms={linkedin.personnes ?? []}
            onChange={(personnes) => maj({ personnes })}
            aide={`L'identification se pose sur la première image. ${AIDE_HOMONYMES}`}
          />
          <Liste<RecadrageLinkedin>
            libelle="Recadrage des images"
            aide="Appliqué à chaque image de la publication."
            valeurs={RECADRAGES_LINKEDIN}
            libelles={LIBELLES_RECADRAGE_LINKEDIN}
            valeur={linkedin.recadrage ?? "ORIGINAL"}
            onChange={(recadrage) =>
              maj({ recadrage: recadrage === "ORIGINAL" ? undefined : recadrage })
            }
          />
        </>
      )}

      {a("videoLinkedin") && (avecVideo || linkedin.miniature) && (
        <>
          {interrupteur({
            libelle: "Sous-titres automatiques",
            aide: "LinkedIn écrit lui-même les sous-titres de la vidéo.",
            coche: linkedin.sousTitresAutomatiques ?? true,
            onChange: (coche) =>
              maj({ sousTitresAutomatiques: coche ? undefined : false }),
          })}
          <ImageAChoisir
            libelle="Miniature de la vidéo (facultatif)"
            aide="Une image JPEG ou PNG de la médiathèque, montrée avant la lecture."
            image={linkedin.miniature}
            marqueId={marqueId}
            onChange={(miniature) => maj({ miniature })}
          />
        </>
      )}

      {a("sondageLinkedin") && (medias.length === 0 || linkedin.sondage) && (
        <ChampSondage
          sondage={linkedin.sondage}
          avecMedias={medias.length > 0}
          onChange={(sondage) => maj({ sondage })}
          interrupteur={interrupteur}
        />
      )}
    </Groupe>
  );
}
