"use client";

/**
 * Éditeur d'un article de blog, dans les réglages d'un canal « site web »
 * (contrat, section 24) : le corps avec sa barre de mise en forme et son
 * aperçu, puis l'adresse, la rubrique, l'image de couverture et ce que Google
 * montrera (titre et description).
 *
 * Le corps est un texte simple avec quelques repères (lib/blog/mise-en-forme.ts) :
 * la barre d'outils les pose, l'aperçu montre le résultat tel qu'il sera en ligne.
 */
import { Bold, Heading2, Heading3, ImageIcon, Italic, Link2, List, ListOrdered, Minus, Quote } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_LISTE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { appliquerGeste, type Geste } from "@planner/lib/blog/gestes";
import { compterMots, enAdresse, enHtml, enTexteSimple, minutesDeLecture, raccourcir } from "@planner/lib/blog/mise-en-forme";
import { formatNombre } from "@planner/lib/format";
import type { MediaVue } from "@planner/lib/publications/vues";
import { DESCRIPTION_GOOGLE_CONSEILLEE, TITRE_GOOGLE_CONSEILLE, type OptionsSiteWeb } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export interface ReglagesArticleProps {
  /** Préfixe des identifiants de champs. */
  id: string;
  article: OptionsSiteWeb;
  /** Titre de l'article (champ « Titre » du canal). */
  titre: string;
  /** Texte de la publication pour ce canal : le résumé de l'article. */
  resume: string;
  /** Médias de la publication : ses images servent de couverture et s'insèrent dans le corps. */
  medias: readonly MediaVue[];
  maj(valeurs: Partial<OptionsSiteWeb>): void;
  disabled?: boolean;
}

function BoutonOutil({ libelle, onClick, disabled, children }: { libelle: string; onClick(): void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={libelle}
      aria-label={libelle}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-foreground outline-none hover:bg-navy-100 focus-visible:ring-4 focus-visible:ring-navy-100 disabled:opacity-50 [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

function CompteurConseille({ valeur, conseille }: { valeur: number; conseille: number }) {
  const depasse = valeur > conseille;
  return (
    <span className={cn("text-xs tabular-nums", depasse ? "font-extrabold text-gold-700" : "font-semibold text-muted-foreground")}>
      {formatNombre(valeur)} / {formatNombre(conseille)} conseillés
    </span>
  );
}

/** Styles du corps dans l'aperçu : proches d'une page d'article, sans dépendre du site. */
const CLASSE_APERCU =
  "min-h-[220px] rounded-[12px] border border-border-strong bg-card px-4 py-3 text-[15px] leading-relaxed text-foreground [&_a]:font-semibold [&_a]:text-info-700 [&_a]:underline [&_blockquote]:my-3 [&_blockquote]:border-l-4 [&_blockquote]:border-navy-100 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_figure]:my-3 [&_h2]:mt-5 [&_h2]:mb-1.5 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-extrabold [&_h3]:mt-4 [&_h3]:mb-1 [&_h3]:text-base [&_h3]:font-extrabold [&_hr]:my-4 [&_hr]:border-border [&_img]:max-h-80 [&_img]:rounded-[10px] [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6";

export function ReglagesArticle({ id, article, titre, resume, medias, maj, disabled = false }: ReglagesArticleProps) {
  const zone = useRef<HTMLTextAreaElement>(null);
  const [vue, setVue] = useState<"ecrire" | "apercu">("ecrire");
  const [imagesOuvertes, setImagesOuvertes] = useState(false);
  const corps = article.corps ?? "";
  const images = medias.filter((m) => m.type === "IMAGE");
  const html = useMemo(() => (vue === "apercu" ? enHtml(corps) : ""), [vue, corps]);
  const mots = compterMots(corps);

  const adresseDeduite = enAdresse(titre);
  const adresse = enAdresse(article.adresse) || adresseDeduite;
  const titreGoogle = (article.titreGoogle ?? "").trim() || titre.trim();
  const descriptionGoogle =
    (article.descriptionGoogle ?? "").trim() || raccourcir(resume.trim() || enTexteSimple(corps), DESCRIPTION_GOOGLE_CONSEILLEE);

  function geste(g: Geste) {
    const champ = zone.current;
    const debut = champ?.selectionStart ?? corps.length;
    const fin = champ?.selectionEnd ?? corps.length;
    const suite = appliquerGeste(corps, debut, fin, g);
    maj({ corps: suite.texte || undefined });
    // La sélection est reposée après le nouveau rendu du champ.
    requestAnimationFrame(() => {
      const actuel = zone.current;
      if (!actuel) return;
      actuel.focus();
      actuel.setSelectionRange(suite.debut, suite.fin);
    });
  }

  return (
    <div className="grid min-w-0 gap-4">
      <div className="min-w-0">
        <div className="mb-1.5 flex flex-wrap items-end justify-between gap-2">
          <label htmlFor={`${id}-corps-article`} className="text-xs font-bold text-foreground">
            Corps de l&apos;article
          </label>
          <div role="tablist" aria-label="Écrire ou voir l'aperçu" className="inline-flex rounded-[10px] bg-navy-50 p-0.5">
            {(["ecrire", "apercu"] as const).map((choix) => (
              <button
                key={choix}
                type="button"
                role="tab"
                aria-selected={vue === choix}
                onClick={() => setVue(choix)}
                className={cn(
                  "h-8 rounded-[8px] px-3 text-xs font-bold outline-none focus-visible:ring-4 focus-visible:ring-navy-100",
                  vue === choix ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                )}
              >
                {choix === "ecrire" ? "Écrire" : "Aperçu"}
              </button>
            ))}
          </div>
        </div>

        {vue === "ecrire" ? (
          <>
            <div
              role="toolbar"
              aria-label="Mise en forme"
              className="relative flex flex-wrap items-center gap-0.5 rounded-t-[12px] border border-b-0 border-border-strong bg-navy-50 px-1.5 py-1"
            >
              <BoutonOutil libelle="Sous-titre" disabled={disabled} onClick={() => geste({ type: "ligne", debut: "## ", defaut: "Sous-titre" })}>
                <Heading2 aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil libelle="Petit sous-titre" disabled={disabled} onClick={() => geste({ type: "ligne", debut: "### ", defaut: "Petit sous-titre" })}>
                <Heading3 aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil libelle="Gras" disabled={disabled} onClick={() => geste({ type: "entourer", avant: "**", apres: "**", defaut: "texte en gras" })}>
                <Bold aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil libelle="Italique" disabled={disabled} onClick={() => geste({ type: "entourer", avant: "*", apres: "*", defaut: "texte en italique" })}>
                <Italic aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil libelle="Lien" disabled={disabled} onClick={() => geste({ type: "entourer", avant: "[", apres: "](https://)", defaut: "texte du lien" })}>
                <Link2 aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil libelle="Liste à puces" disabled={disabled} onClick={() => geste({ type: "ligne", debut: "- ", defaut: "Premier point" })}>
                <List aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil libelle="Liste numérotée" disabled={disabled} onClick={() => geste({ type: "ligne", debut: "1. ", defaut: "Première étape" })}>
                <ListOrdered aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil libelle="Citation" disabled={disabled} onClick={() => geste({ type: "ligne", debut: "> ", defaut: "Citation" })}>
                <Quote aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil libelle="Trait de séparation" disabled={disabled} onClick={() => geste({ type: "bloc", texte: "---" })}>
                <Minus aria-hidden="true" />
              </BoutonOutil>
              <BoutonOutil
                libelle={images.length > 0 ? "Insérer une image de la publication" : "Ajoute d'abord une image à la publication"}
                disabled={disabled || images.length === 0}
                onClick={() => setImagesOuvertes((o) => !o)}
              >
                <ImageIcon aria-hidden="true" />
              </BoutonOutil>
              {imagesOuvertes && images.length > 0 && (
                <div className="absolute top-full left-1.5 z-20 mt-1 grid max-w-[min(420px,90vw)] grid-cols-4 gap-1.5 rounded-[12px] border border-border bg-card p-2 shadow-lg">
                  {images.map((image) => (
                    <button
                      key={image.id}
                      type="button"
                      title={`Insérer ${image.nom}`}
                      aria-label={`Insérer l'image ${image.nom}`}
                      onClick={() => {
                        setImagesOuvertes(false);
                        geste({ type: "bloc", texte: `![${titre.trim() || "Description de l'image"}](${image.url})` });
                      }}
                      className="overflow-hidden rounded-[8px] outline-none focus-visible:ring-4 focus-visible:ring-navy-100"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- vignette d'un média déjà envoyé */}
                      <img src={image.vignetteUrl ?? image.url} alt="" className="size-20 object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <textarea
              id={`${id}-corps-article`}
              ref={zone}
              rows={14}
              value={corps}
              disabled={disabled}
              onChange={(e) => maj({ corps: e.target.value || undefined })}
              placeholder={"Écris l'article ici.\n\n## Un sous-titre\n\nUn paragraphe, avec du **gras** et un [lien](https://exemple.ch)."}
              className={cn(CLASSE_ZONE_TEXTE, "rounded-t-none")}
            />
          </>
        ) : corps.trim() ? (
          // Le HTML vient de enHtml : tout ce qui est saisi y est échappé.
          <div className={CLASSE_APERCU} dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <p className={cn(CLASSE_APERCU, "text-muted-foreground")}>L&apos;article est vide pour l&apos;instant.</p>
        )}
        <p className={CLASSE_AIDE}>
          {mots > 0
            ? `${formatNombre(mots)} mot${mots > 1 ? "s" : ""} · environ ${minutesDeLecture(corps)} min de lecture. `
            : ""}
          Le texte commun de la publication sert de résumé ; le titre de l&apos;article est le champ « Titre » ci-dessus.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={`${id}-adresse-article`} className={CLASSE_LIBELLE}>
            Fin de l&apos;adresse
          </label>
          <input
            id={`${id}-adresse-article`}
            type="text"
            value={article.adresse ?? ""}
            disabled={disabled}
            maxLength={120}
            placeholder={adresseDeduite || "titre-de-l-article"}
            onChange={(e) => maj({ adresse: e.target.value || undefined })}
            onBlur={(e) => {
              const propre = enAdresse(e.target.value);
              if (propre !== (article.adresse ?? "")) maj({ adresse: propre || undefined });
            }}
            className={CLASSE_CHAMP}
          />
          <p className={CLASSE_AIDE}>
            {adresse ? `L'article sera à l'adresse …/${adresse}` : "Vide : tirée du titre de l'article."} Elle ne change plus une
            fois l&apos;article en ligne.
          </p>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-categorie-article`} className={CLASSE_LIBELLE}>
            Rubrique (facultatif)
          </label>
          <input
            id={`${id}-categorie-article`}
            type="text"
            value={article.categorie ?? ""}
            disabled={disabled}
            maxLength={40}
            placeholder="Stratégie, Acquisition, Coulisses…"
            onChange={(e) => maj({ categorie: e.target.value || undefined })}
            className={CLASSE_CHAMP}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={`${id}-couverture-article`} className={CLASSE_LIBELLE}>
            Image de couverture
          </label>
          <select
            id={`${id}-couverture-article`}
            value={article.couverture?.mediaId ?? ""}
            disabled={disabled || images.length === 0}
            onChange={(e) => maj({ couverture: e.target.value ? { mediaId: e.target.value } : undefined })}
            className={CLASSE_LISTE}
          >
            <option value="">{images.length === 0 ? "Aucune image dans la publication" : "La première image de la publication"}</option>
            {images.map((image) => (
              <option key={image.id} value={image.id}>
                {image.nom}
              </option>
            ))}
          </select>
          <p className={CLASSE_AIDE}>Montrée en haut de l&apos;article, et quand l&apos;article est partagé sur un réseau.</p>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-texte-couverture`} className={CLASSE_LIBELLE}>
            Description de la couverture
          </label>
          <input
            id={`${id}-texte-couverture`}
            type="text"
            value={article.texteCouverture ?? ""}
            disabled={disabled || images.length === 0}
            maxLength={200}
            placeholder="Ce que montre l'image, en une phrase"
            onChange={(e) => maj({ texteCouverture: e.target.value || undefined })}
            className={CLASSE_CHAMP}
          />
          <p className={CLASSE_AIDE}>Lue aux personnes qui ne voient pas l&apos;image, et par Google.</p>
        </div>
      </div>

      <fieldset className="min-w-0 rounded-[12px] bg-navy-50 px-3.5 py-3">
        <legend className="px-1 text-xs font-extrabold text-foreground">Dans Google</legend>
        <div className="grid gap-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex items-end justify-between gap-2">
              <label htmlFor={`${id}-titre-google`} className="text-xs font-bold text-foreground">
                Titre pour Google
              </label>
              <CompteurConseille valeur={(article.titreGoogle ?? "").length || titre.trim().length} conseille={TITRE_GOOGLE_CONSEILLE} />
            </div>
            <input
              id={`${id}-titre-google`}
              type="text"
              value={article.titreGoogle ?? ""}
              disabled={disabled}
              maxLength={120}
              placeholder={titre.trim() || "Le titre de l'article"}
              onChange={(e) => maj({ titreGoogle: e.target.value || undefined })}
              className={CLASSE_CHAMP}
            />
          </div>
          <div className="min-w-0">
            <div className="mb-1.5 flex items-end justify-between gap-2">
              <label htmlFor={`${id}-description-google`} className="text-xs font-bold text-foreground">
                Description pour Google
              </label>
              <CompteurConseille valeur={(article.descriptionGoogle ?? "").length || descriptionGoogle.length} conseille={DESCRIPTION_GOOGLE_CONSEILLEE} />
            </div>
            <textarea
              id={`${id}-description-google`}
              rows={3}
              value={article.descriptionGoogle ?? ""}
              disabled={disabled}
              maxLength={320}
              placeholder="Vide : le résumé, sinon le début de l'article."
              onChange={(e) => maj({ descriptionGoogle: e.target.value || undefined })}
              className={CLASSE_ZONE_TEXTE}
            />
          </div>
          <div className="min-w-0 rounded-[10px] bg-card px-3 py-2.5" aria-label="Aperçu du résultat dans Google">
            <p className="text-[11px] font-bold text-muted-foreground">Ce que Google montrera, à peu près</p>
            <p className="mt-1 truncate text-[17px] leading-snug text-[#1a0dab]">{titreGoogle || "Titre de l'article"}</p>
            <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-[#4d5156]">
              {descriptionGoogle || "La description apparaîtra ici dès que l'article aura un résumé ou un corps."}
            </p>
          </div>
        </div>
      </fieldset>
    </div>
  );
}
