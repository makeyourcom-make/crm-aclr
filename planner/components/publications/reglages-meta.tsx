"use client";

/**
 * Réglages propres à Instagram et à Facebook dans l'éditeur (contrat,
 * section 22) : collaborateurs, personnes identifiées, texte alternatif des
 * images, couverture, musique et son d'un Reel, lieu, commentaires, Reel à
 * l'essai, déclarations. Affichés dans le bloc du canal (`ReglagesCanal`).
 */
import { ImageIcon, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { SelecteurMedias } from "@planner/components/commun/selecteur-medias";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
  CLASSE_ZONE_TEXTE,
} from "@planner/components/commun/styles-formulaire";
import { ChoixMusique } from "@planner/components/publications/choix-musique";
import { ImageAChoisir } from "@planner/components/publications/image-a-choisir";
import type { MediaVue } from "@planner/lib/publications/vues";
import {
  COLLABORATEURS_FACEBOOK_MAX,
  COLLABORATEURS_PROFIL_FACEBOOK_MAX,
  COLLABORATEURS_INSTAGRAM_MAX,
  PERSONNES_FACEBOOK_MAX,
  ESSAIS_REEL,
  LIBELLES_ESSAI_REEL,
  LIBELLES_RECADRAGE_INSTAGRAM,
  RECADRAGES_INSTAGRAM,
  PERSONNES_INSTAGRAM_MAX,
  TEXTE_ALTERNATIF_MAX,
  type CleOption,
  type EssaiReel,
  type OptionsFacebook,
  type OptionsInstagram,
  type TexteAlternatif,
} from "@planner/lib/reseaux";

/** « @Marie, paul.dupont » → ["marie", "paul.dupont"], sans doublon. */
export function lireComptes(saisie: string): string[] {
  const comptes = saisie
    .split(/[\s,;]+/)
    // Un compte Instagram : lettres, chiffres, points et tirets bas, 30 caractères au plus.
    .map((compte) =>
      compte
        .toLowerCase()
        .replace(/[^a-z0-9._]/g, "")
        .slice(0, 30),
    )
    .filter((compte) => compte !== "");
  return [...new Set(comptes)];
}

/** Identifiants de pages Facebook trouvés dans une saisie (numéros, ou adresses qui les contiennent). */
export function lirePages(saisie: string): string[] {
  return [...new Set(saisie.match(/(?<!\d)\d{5,25}(?!\d)/g) ?? [])];
}

const AIDE_IDENTIFIANT =
  "L'identifiant se lit sur la page Facebook : À propos, puis Transparence de la page.";

function ChampLieu({
  lieu,
  onChange,
}: {
  lieu: OptionsFacebook["lieu"];
  onChange(lieu: OptionsFacebook["lieu"]): void;
}) {
  const id = useId();
  const [saisie, setSaisie] = useState(lieu?.id ?? "");
  const [nom, setNom] = useState(lieu?.nom ?? "");
  const regler = (nouvelleSaisie: string, nouveauNom: string) => {
    const page = lirePages(nouvelleSaisie)[0];
    const nomLu = nouveauNom.trim();
    onChange(page || nomLu ? { id: page, nom: nomLu || undefined } : undefined);
  };
  const illisible = saisie.trim() !== "" && lirePages(saisie).length === 0;
  return (
    <div className="min-w-0">
      <div className="grid min-w-0 items-end gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
            Lieu : son nom (facultatif)
          </label>
          <input
            id={`${id}-nom`}
            type="text"
            maxLength={200}
            value={nom}
            onChange={(e) => {
              setNom(e.target.value);
              regler(saisie, e.target.value);
            }}
            className={CLASSE_CHAMP}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-page`} className={CLASSE_LIBELLE}>
            Identifiant de la page du lieu (connexion Meta)
          </label>
          <input
            id={`${id}-page`}
            type="text"
            inputMode="numeric"
            placeholder="102030405060708"
            value={saisie}
            aria-invalid={illisible || undefined}
            aria-describedby={`${id}-aide`}
            onChange={(e) => {
              setSaisie(e.target.value);
              regler(e.target.value, nom);
            }}
            className={CLASSE_CHAMP}
          />
        </div>
      </div>
      <p id={`${id}-aide`} className={CLASSE_AIDE}>
        {illisible
          ? "Ce n'est pas un identifiant de page : il ne contient que des chiffres. "
          : ""}
        Une fenêtre connectée cherche le lieu par son nom (« Genève »). La
        connexion officielle Meta demande l&apos;identifiant d&apos;une page
        Facebook qui a une adresse. {AIDE_IDENTIFIANT}
      </p>
    </div>
  );
}

function ChampPages({
  pages,
  onChange,
  surPublication = false,
}: {
  pages: readonly string[];
  onChange(pages: string[]): void;
  /** Sur une publication, seule la fenêtre d'un profil pose l'invitation (cinq au plus). */
  surPublication?: boolean;
}) {
  const id = useId();
  const [saisie, setSaisie] = useState(() => pages.join(", "));
  const lues = lirePages(saisie);
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_LIBELLE}>
        Pages collaboratrices (facultatif)
      </label>
      <input
        id={id}
        type="text"
        placeholder="102030405060708, 112233445566778"
        value={saisie}
        aria-invalid={lues.length > COLLABORATEURS_FACEBOOK_MAX || undefined}
        aria-describedby={`${id}-aide`}
        onChange={(e) => {
          setSaisie(e.target.value);
          onChange(
            lirePages(e.target.value).slice(0, COLLABORATEURS_FACEBOOK_MAX),
          );
        }}
        className={CLASSE_CHAMP}
      />
      <p id={`${id}-aide`} className={CLASSE_AIDE}>
        {`Identifiants de pages, séparés par des virgules : ${COLLABORATEURS_FACEBOOK_MAX} au plus, ${lues.length} ${lues.length > 1 ? "reconnus" : "reconnu"}. Chaque page doit accepter l'invitation. ${surPublication ? `Sur une publication : depuis un profil seulement, par sa fenêtre connectée, ${COLLABORATEURS_PROFIL_FACEBOOK_MAX} au plus. ` : ""}${AIDE_IDENTIFIANT}`}
      </p>
    </div>
  );
}

/** « Migros, Ville de Genève » → ["Migros", "Ville de Genève"], sans doublon ni vide. */
export function lireNoms(saisie: string): string[] {
  const noms = saisie
    .split(/[,;\n]+/)
    .map((nom) => nom.trim().slice(0, 100))
    .filter((nom) => nom !== "");
  return [...new Set(noms)];
}

function ChampNoms({
  noms,
  onChange,
}: {
  noms: readonly string[];
  onChange(noms: string[]): void;
}) {
  const id = useId();
  const [saisie, setSaisie] = useState(() => noms.join(", "));
  const lus = lireNoms(saisie);
  const trop = lus.length > PERSONNES_FACEBOOK_MAX;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_LIBELLE}>
        Personnes ou pages identifiées (facultatif)
      </label>
      <input
        id={id}
        type="text"
        placeholder="Nom exact de la page, autre page"
        value={saisie}
        aria-invalid={trop || undefined}
        aria-describedby={`${id}-aide`}
        onChange={(e) => {
          setSaisie(e.target.value);
          onChange(lireNoms(e.target.value).slice(0, PERSONNES_FACEBOOK_MAX));
        }}
        className={CLASSE_CHAMP}
      />
      <p id={`${id}-aide`} className={CLASSE_AIDE}>
        {trop
          ? `${PERSONNES_FACEBOOK_MAX} au plus : ${lus.length} sont inscrits. `
          : ""}
        Le nom exact, tel que Facebook l&apos;affiche, séparé par des virgules.
        L&apos;identification se pose sur la première photo ; si le nom est
        introuvable, rien ne part et le Planner le dit.
      </p>
    </div>
  );
}

function ChampComptes({
  libelle,
  aide,
  comptes,
  max,
  onChange,
}: {
  libelle: string;
  aide: string;
  comptes: readonly string[];
  max: number;
  onChange(comptes: string[]): void;
}) {
  const id = useId();
  // La frappe est gardée telle quelle (virgule en cours, espace) ; les options ne reçoivent que la liste lue.
  const [saisie, setSaisie] = useState(() =>
    comptes.map((compte) => `@${compte}`).join(", "),
  );
  const lus = lireComptes(saisie);
  const trop = lus.length > max;

  return (
    <div className="min-w-0">
      <label htmlFor={id} className={CLASSE_LIBELLE}>
        {libelle}
      </label>
      <input
        id={id}
        type="text"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder="@compte, @autre.compte"
        value={saisie}
        aria-invalid={trop || undefined}
        aria-describedby={`${id}-aide`}
        onChange={(e) => {
          setSaisie(e.target.value);
          onChange(lireComptes(e.target.value).slice(0, max));
        }}
        className={CLASSE_CHAMP}
      />
      <p id={`${id}-aide`} className={CLASSE_AIDE}>
        {trop ? `${max} comptes au plus : ${lus.length} sont inscrits. ` : ""}
        {aide}
      </p>
    </div>
  );
}

export function TextesAlternatifs({
  images,
  lignes,
  onChange,
}: {
  images: readonly MediaVue[];
  lignes: readonly TexteAlternatif[];
  onChange(lignes: TexteAlternatif[]): void;
}) {
  const id = useId();
  if (images.length === 0) return null;
  const texteDe = (mediaId: string) =>
    lignes.find((ligne) => ligne.mediaId === mediaId)?.texte ?? "";

  function regler(mediaId: string, texte: string) {
    const autres = lignes.filter((ligne) => ligne.mediaId !== mediaId);
    onChange(texte.trim() === "" ? autres : [...autres, { mediaId, texte }]);
  }

  return (
    <div className="min-w-0 space-y-2.5">
      <div>
        <p className={CLASSE_LIBELLE}>
          Texte alternatif des images (facultatif)
        </p>
        <p className={CLASSE_AIDE}>
          Décris chaque image en une phrase : c&apos;est ce que lisent les
          personnes malvoyantes.
        </p>
      </div>
      {images.map((image, rang) => (
        <div key={image.id} className="min-w-0">
          <label
            htmlFor={`${id}-${image.id}`}
            className="mb-1 flex min-w-0 items-center gap-1.5 text-xs font-bold text-muted-foreground"
          >
            <ImageIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">
              Image {rang + 1} · {image.nom}
            </span>
          </label>
          <textarea
            id={`${id}-${image.id}`}
            rows={2}
            maxLength={TEXTE_ALTERNATIF_MAX}
            value={texteDe(image.id)}
            onChange={(e) => regler(image.id, e.target.value)}
            className={CLASSE_ZONE_TEXTE}
          />
        </div>
      ))}
    </div>
  );
}

export function Groupe({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-4 rounded-[12px] bg-navy-50/60 p-3">
      <p className="text-xs font-extrabold tracking-wide text-muted-foreground uppercase">
        {titre}
      </p>
      {children}
    </div>
  );
}

export interface ReglagesMetaProps {
  reseau: "INSTAGRAM" | "FACEBOOK";
  /** Canal réglé (recherche de musique). */
  canalId: string;
  /** Groupes d'options du format choisi. */
  disponibles: readonly CleOption[];
  instagram: OptionsInstagram;
  facebook: OptionsFacebook;
  /** Médias de la publication, dans l'ordre. */
  medias: readonly MediaVue[];
  /** Client de la publication : sa médiathèque sert à choisir la couverture d'un Reel. */
  marqueId: string | null;
  majInstagram(valeurs: Partial<OptionsInstagram>): void;
  majFacebook(valeurs: Partial<OptionsFacebook>): void;
  /** Rend un interrupteur du bloc (même apparence que les autres réglages du canal). */
  interrupteur(props: {
    libelle: string;
    aide?: string;
    coche: boolean;
    onChange(coche: boolean): void;
  }): ReactNode;
}

export function ReglagesMeta({
  reseau,
  canalId,
  disponibles,
  instagram,
  facebook,
  medias,
  marqueId,
  majInstagram,
  majFacebook,
  interrupteur,
}: ReglagesMetaProps) {
  const id = useId();
  const [couvertureChoisie, setCouvertureChoisie] = useState<MediaVue[]>([]);
  const images = medias.filter((media) => media.type === "IMAGE");
  const a = (cle: CleOption) => disponibles.includes(cle);

  if (reseau === "FACEBOOK") {
    const avecVideo = medias.some((media) => media.type === "VIDEO");
    return (
      <Groupe titre="Réglages Facebook">
        {a("textesAlternatifs") && (
          <TextesAlternatifs
            images={images}
            lignes={facebook.textesAlternatifs ?? []}
            onChange={(lignes) => majFacebook({ textesAlternatifs: lignes })}
          />
        )}
        {a("couvertureFacebook") && (avecVideo || facebook.couverture) && (
          <ImageAChoisir
            libelle="Couverture de la vidéo (facultatif)"
            aide="Une image JPEG ou PNG, posée dès que la vidéo est en ligne."
            image={facebook.couverture}
            marqueId={marqueId}
            onChange={(couverture) => majFacebook({ couverture })}
          />
        )}
        {a("collaborateursFacebook") && (
          <ChampPages
            pages={facebook.collaborateurs ?? []}
            onChange={(collaborateurs) => majFacebook({ collaborateurs })}
            // Seule la publication propose l'identification : c'est ce qui la distingue du Reel ici.
            surPublication={a("identificationFacebook")}
          />
        )}
        {a("lieu") && (
          <ChampLieu
            lieu={facebook.lieu}
            onChange={(lieu) => majFacebook({ lieu })}
          />
        )}
        {a("contenuIaFacebook") &&
          interrupteur({
            libelle: "Contenu généré par IA",
            aide: "À déclarer pour une vidéo réaliste fabriquée par une IA.",
            coche: facebook.contenuGenereParIa ?? false,
            onChange: (coche) =>
              majFacebook({ contenuGenereParIa: coche || undefined }),
          })}
        {a("fenetreFacebook") && (
          <>
            {a("identificationFacebook") && (
              <ChampNoms
                noms={facebook.personnes ?? []}
                onChange={(personnes) =>
                  majFacebook({
                    personnes: personnes.length > 0 ? personnes : undefined,
                  })
                }
              />
            )}
            <div className="min-w-0">
              <label htmlFor={`${id}-humeur`} className={CLASSE_LIBELLE}>
                Humeur (facultatif)
              </label>
              <input
                id={`${id}-humeur`}
                type="text"
                maxLength={60}
                placeholder="heureux"
                value={facebook.humeur ?? ""}
                aria-describedby={`${id}-humeur-aide`}
                onChange={(e) =>
                  majFacebook({ humeur: e.target.value || undefined })
                }
                className={CLASSE_CHAMP}
              />
              <p id={`${id}-humeur-aide`} className={CLASSE_AIDE}>
                Le mot tel que Facebook le propose : heureux, reconnaissant,
                surexcité… La page s&apos;affiche « se sent heureux ».
              </p>
            </div>
            {interrupteur({
              libelle: "Bouton « Recevoir des messages »",
              aide: "Ajoute sous la publication un bouton qui ouvre Messenger. Facebook ne l'accepte pas avec une humeur.",
              coche: facebook.boutonMessages ?? false,
              onChange: (coche) =>
                majFacebook({ boutonMessages: coche || undefined }),
            })}
            {interrupteur({
              libelle: "Partager aussi en story",
              aide: "La publication part en même temps dans la story.",
              coche: facebook.partagerEnStory ?? false,
              onChange: (coche) =>
                majFacebook({ partagerEnStory: coche || undefined }),
            })}
            {a("montageReelFacebook") && (
              <>
                <ChoixMusique
                  reseau="FACEBOOK"
                  canalId={canalId}
                  musique={facebook.musique}
                  onChange={(musique) =>
                    majFacebook({
                      musique: musique?.titre
                        ? { ...musique, titre: musique.titre }
                        : undefined,
                    })
                  }
                />
                <div className="min-w-0">
                  <label
                    htmlFor={`${id}-texte-video`}
                    className={CLASSE_LIBELLE}
                  >
                    Texte sur la vidéo (facultatif)
                  </label>
                  <input
                    id={`${id}-texte-video`}
                    type="text"
                    maxLength={200}
                    value={facebook.texteSurVideo ?? ""}
                    onChange={(e) =>
                      majFacebook({ texteSurVideo: e.target.value || undefined })
                    }
                    className={CLASSE_CHAMP}
                  />
                </div>
                {interrupteur({
                  libelle: "Recadrage intelligent en 9:16",
                  aide: "Facebook recadre seul une vidéo qui n'est pas verticale. Sans effet sur une vidéo déjà en 9:16.",
                  coche: facebook.recadrageIntelligent ?? false,
                  onChange: (coche) =>
                    majFacebook({ recadrageIntelligent: coche || undefined }),
                })}
                {interrupteur({
                  libelle: "Optimiser le son",
                  aide: "Facebook retire le bruit de fond et corrige le son de la vidéo.",
                  coche: facebook.optimisationAudio ?? false,
                  onChange: (coche) =>
                    majFacebook({ optimisationAudio: coche || undefined }),
                })}
                <p className={CLASSE_AIDE}>
                  Musique, texte sur la vidéo, recadrage et son sont posés par
                  une fenêtre connectée, sur le Reel d&apos;une page.
                </p>
              </>
            )}
            <p className={CLASSE_AIDE}>
              {a("identificationFacebook") ? "Personnes identifiées, humeur" : "Humeur"}
              , bouton et story sont posés par une fenêtre connectée. Sur un
              profil : pas de bouton, et pas de story avec un lieu, une humeur
              ou une identification.
            </p>
          </>
        )}
      </Groupe>
    );
  }

  const couverture = instagram.couverture ?? {};
  const personnes = instagram.personnes ?? [];

  return (
    <Groupe titre="Réglages Instagram">
      {a("collaborateurs") && (
        <ChampComptes
          libelle="Collaborateurs (facultatif)"
          aide={`Jusqu'à ${COLLABORATEURS_INSTAGRAM_MAX} comptes invités comme coauteurs. Chacun doit accepter l'invitation.`}
          comptes={instagram.collaborateurs ?? []}
          max={COLLABORATEURS_INSTAGRAM_MAX}
          onChange={(comptes) => majInstagram({ collaborateurs: comptes })}
        />
      )}
      {a("personnes") && (
        <ChampComptes
          libelle="Personnes identifiées (facultatif)"
          aide="Comptes publics à identifier sur le premier média."
          comptes={personnes.map((personne) => personne.compte)}
          max={PERSONNES_INSTAGRAM_MAX}
          onChange={(comptes) =>
            majInstagram({
              // Une personne déjà placée (image, position) garde sa place.
              personnes: comptes.map(
                (compte) =>
                  personnes.find((p) => p.compte === compte) ?? { compte },
              ),
            })
          }
        />
      )}
      {a("textesAlternatifs") && (
        <TextesAlternatifs
          images={images}
          lignes={instagram.textesAlternatifs ?? []}
          onChange={(lignes) => majInstagram({ textesAlternatifs: lignes })}
        />
      )}
      {a("couvertureReel") && (
        <div className="min-w-0 space-y-2">
          <p className={CLASSE_LIBELLE}>Couverture du Reel (facultatif)</p>
          {couverture.mediaId && couvertureChoisie.length === 0 ? (
            <p className="flex min-w-0 items-center gap-2 rounded-[10px] border border-border bg-card px-3 py-2 text-[13px] font-semibold">
              <ImageIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span className="min-w-0 flex-1 truncate">
                {couverture.nom ?? "Image de la médiathèque"}
              </span>
              <button
                type="button"
                onClick={() =>
                  majInstagram({
                    couverture: { secondes: couverture.secondes },
                  })
                }
                aria-label="Retirer l'image de couverture"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground outline-none hover:bg-alert-50 hover:text-alert-700 focus-visible:ring-4 focus-visible:ring-navy-100"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </p>
          ) : (
            marqueId && (
              <SelecteurMedias
                marqueId={marqueId}
                valeur={couvertureChoisie}
                max={1}
                types={["IMAGE"]}
                onChange={(choix) => {
                  setCouvertureChoisie(choix);
                  majInstagram({
                    couverture: choix[0]
                      ? {
                          mediaId: choix[0].id,
                          nom: choix[0].nom,
                          secondes: couverture.secondes,
                        }
                      : { secondes: couverture.secondes },
                  });
                }}
              />
            )
          )}
          <div className="min-w-0">
            <label
              htmlFor={`${id}-instant`}
              className="mb-1 block text-xs font-bold text-muted-foreground"
            >
              Ou une image de la vidéo, à la seconde :
            </label>
            <input
              id={`${id}-instant`}
              type="number"
              inputMode="decimal"
              min={0}
              max={900}
              step={0.5}
              placeholder="0"
              value={couverture.secondes ?? ""}
              onChange={(e) =>
                majInstagram({
                  couverture: {
                    ...couverture,
                    secondes:
                      e.target.value === ""
                        ? undefined
                        : Math.min(900, Math.max(0, Number(e.target.value))),
                  },
                })
              }
              className={CLASSE_CHAMP}
            />
            <p className={CLASSE_AIDE}>
              Une image JPEG choisie ci-dessus passe avant l&apos;instant de la
              vidéo.
            </p>
          </div>
        </div>
      )}
      {a("musique") && (
        <ChoixMusique
          canalId={canalId}
          musique={instagram.musique}
          onChange={(musique) =>
            majInstagram({
              musique: musique?.id ? { ...musique, id: musique.id } : undefined,
            })
          }
        />
      )}
      {a("nomAudio") && !instagram.musique && (
        <div className="min-w-0">
          <label htmlFor={`${id}-audio`} className={CLASSE_LIBELLE}>
            Nom du son d&apos;origine (facultatif)
          </label>
          <input
            id={`${id}-audio`}
            type="text"
            maxLength={80}
            value={instagram.nomAudio ?? ""}
            onChange={(e) =>
              majInstagram({ nomAudio: e.target.value || undefined })
            }
            className={CLASSE_CHAMP}
          />
          <p className={CLASSE_AIDE}>
            Le nom affiché sous le Reel à la place de « Son d&apos;origine ».
          </p>
        </div>
      )}
      {a("lieu") && (
        <ChampLieu
          lieu={instagram.lieu}
          onChange={(lieu) => majInstagram({ lieu })}
        />
      )}
      {a("reelAEssai") && (
        <div className="min-w-0">
          <label htmlFor={`${id}-essai`} className={CLASSE_LIBELLE}>
            Reel à l&apos;essai
          </label>
          <select
            id={`${id}-essai`}
            value={instagram.essai ?? ""}
            onChange={(e) =>
              majInstagram({
                essai: (e.target.value || undefined) as EssaiReel | undefined,
              })
            }
            className={CLASSE_LISTE}
          >
            <option value="">Non : Reel normal</option>
            {ESSAIS_REEL.map((valeur) => (
              <option key={valeur} value={valeur}>
                {LIBELLES_ESSAI_REEL[valeur]}
              </option>
            ))}
          </select>
        </div>
      )}
      {(a("commentairesInstagram") || a("declarationsInstagram")) && (
        <div className="space-y-1">
          {a("commentairesInstagram") &&
            interrupteur({
              libelle: "Autoriser les commentaires",
              coche: instagram.commentaires !== false,
              onChange: (coche) =>
                majInstagram({ commentaires: coche ? undefined : false }),
            })}
          {a("commentairesInstagram") &&
            interrupteur({
              libelle: "Masquer le nombre de J'aime et de vues",
              aide: "Posé par une fenêtre connectée.",
              coche: instagram.masquerJaime ?? false,
              onChange: (coche) =>
                majInstagram({ masquerJaime: coche || undefined }),
            })}
          {a("recadrageInstagram") && (
            <div className="min-w-0">
              <label htmlFor={`${id}-recadrage`} className={CLASSE_LIBELLE}>
                Recadrage
              </label>
              <select
                id={`${id}-recadrage`}
                value={instagram.recadrage ?? "ORIGINAL"}
                aria-describedby={`${id}-recadrage-aide`}
                onChange={(e) =>
                  majInstagram({
                    recadrage:
                      e.target.value === "ORIGINAL"
                        ? undefined
                        : (e.target.value as (typeof RECADRAGES_INSTAGRAM)[number]),
                  })
                }
                className={CLASSE_LISTE}
              >
                {RECADRAGES_INSTAGRAM.map((valeur) => (
                  <option key={valeur} value={valeur}>
                    {LIBELLES_RECADRAGE_INSTAGRAM[valeur]}
                  </option>
                ))}
              </select>
              <p id={`${id}-recadrage-aide`} className={CLASSE_AIDE}>
                Autre que le format d&apos;origine : posé par une fenêtre
                connectée.
              </p>
            </div>
          )}
          {a("declarationsInstagram") &&
            interrupteur({
              libelle: "Partenariat rémunéré",
              aide: "Affiche l'étiquette « Partenariat rémunéré » sur la publication.",
              coche: instagram.partenariatRemunere ?? false,
              onChange: (coche) =>
                majInstagram({ partenariatRemunere: coche || undefined }),
            })}
          {a("declarationsInstagram") &&
            interrupteur({
              libelle: "Contenu généré par IA",
              aide: "À déclarer pour un visuel réaliste fabriqué par une IA.",
              coche: instagram.contenuGenereParIa ?? false,
              onChange: (coche) =>
                majInstagram({ contenuGenereParIa: coche || undefined }),
            })}
        </div>
      )}
    </Groupe>
  );
}
