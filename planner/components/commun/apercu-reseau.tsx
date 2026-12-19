/**
 * Aperçu d'une publication sur un réseau : une fiche neutre, la même pour tous
 * les réseaux, qui montre CE QUI part (compte, format, titre, texte, médias,
 * options) et où l'on en est des limites. Elle n'imite pas l'interface des
 * réseaux.
 *
 *   <ApercuReseau
 *     reseau={cible.reseau} format={cible.format} compte={cible.canalLibelle}
 *     texte={texteEffectif(publication, cible)} titre={cible.titre}
 *     medias={publication.medias} options={cible.options}
 *     marque={publication.marque} quand="lun. 7 déc. 2026 · 09:00" />
 *
 * Fonctionne avec l'état en cours de saisie de l'éditeur comme avec une
 * publication enregistrée. Utilisable côté serveur.
 */
import type { FormatCible, Reseau } from "@myc/planner-prisma";
import {
  CalendarClock,
  Eye,
  FileText,
  ImagePlus,
  MessageSquare,
  MousePointerClick,
  SlidersHorizontal,
  Tag,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import type { MediaMiniature } from "@planner/components/commun/miniature-media";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { GrilleMedias } from "@planner/components/commun/grille-apercu";
import { enHtml } from "@planner/lib/blog/mise-en-forme";
import { formatNombre } from "@planner/lib/format";
import { LIBELLES_FORMAT } from "@planner/lib/labels";
import {
  compterHashtags,
  LIBELLES_BOUTON_GBP,
  LIBELLES_CONFIDENTIALITE_TIKTOK,
  LIBELLES_VISIBILITE_YOUTUBE,
  longueurTexte,
  regleFormat,
  reglagesPropresALaFenetreFacebook,
  reglagesPropresAMeta,
  reglagesPropresAYoutube,
  RESEAUX,
  type OptionsCible,
} from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export interface ApercuReseauProps {
  reseau: Reseau;
  format: FormatCible;
  /** Libellé du canal (« @atelier.demo »). */
  compte: string;
  /** Texte effectif de la cible (voir `texteEffectif` dans lib/reseaux.ts). */
  texte: string;
  titre?: string | null;
  medias: readonly (MediaMiniature & { id?: string })[];
  options?: OptionsCible | null;
  /** Client, pour l'avatar ; sans lui, la pastille du réseau en tient lieu. */
  marque?: { nom: string; couleur: string; logoUrl?: string | null };
  /** Date déjà mise en forme dans le fuseau de la marque. */
  quand?: string | null;
  premierCommentaire?: string | null;
  className?: string;
}

/** Formats publiés en hauteur : le média est montré en 9:16. */
const FORMATS_VERTICAUX: ReadonlySet<FormatCible> = new Set([
  "REEL",
  "STORY",
  "SHORT",
]);

/** « 2026-12-10T18:00 » → « 10.12.2026 18:00 ». */
function heureLisible(heureLocale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(heureLocale);
  return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}` : heureLocale;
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
        "tabular-nums",
        depasse ? "font-extrabold text-alert-700" : "font-semibold",
      )}
    >
      {formatNombre(valeur)} / {formatNombre(max)} {unite}
      {depasse && <span className="sr-only"> (limite dépassée)</span>}
    </span>
  );
}

function Detail({
  icone: Icone,
  children,
}: {
  icone: LucideIcon;
  children: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-start gap-1.5 text-xs leading-snug font-semibold text-muted-foreground">
      <Icone aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

export function ApercuReseau({
  reseau,
  format,
  compte,
  texte,
  titre,
  medias,
  options,
  marque,
  quand,
  premierCommentaire,
  className,
}: ApercuReseauProps) {
  const def = RESEAUX[reseau];
  const regle = regleFormat(reseau, format);
  const opts = options ?? {};
  const texteVide = texte.trim() === "";
  const titrePropre = (titre ?? "").trim();
  const textePublie = regle?.textePublie ?? true;
  const vertical =
    FORMATS_VERTICAUX.has(format) ||
    (reseau === "TIKTOK" && format === "VIDEO");
  const mediaAttendu = (regle?.medias.min ?? 0) > 0 && medias.length === 0;
  const commentaire = (premierCommentaire ?? "").trim();
  const corps = reseau === "SITE_WEB" ? (opts.siteWeb?.corps ?? "") : "";
  // Couverture choisie pour la vidéo : une image de la médiathèque, ou un instant de la vidéo (Reel Instagram).
  const couvertureId =
    (reseau === "INSTAGRAM"
      ? opts.instagram?.couverture?.mediaId
      : reseau === "FACEBOOK"
        ? opts.facebook?.couverture?.mediaId
        : reseau === "TIKTOK"
          ? opts.tiktok?.couverture?.mediaId
          : reseau === "YOUTUBE"
            ? opts.youtube?.miniature?.mediaId
            : reseau === "LINKEDIN"
              ? opts.linkedin?.miniature?.mediaId
              : undefined) ?? null;
  const instantCouverture =
    reseau === "INSTAGRAM" ? (opts.instagram?.couverture?.secondes ?? null) : null;
  // Compteurs du pied : seulement ceux qui ont une limite sur ce réseau.
  const compteTitre =
    def.titreMax !== null &&
    (regle?.titreObligatoire === true || titrePropre !== "");
  const compteTexte = def.texteMax !== null && textePublie;
  const compteHashtags = def.hashtagsMax !== null && textePublie;

  // ── Détails propres au réseau ──
  const details: ReactNode[] = [];
  if (reseau === "GBP") {
    const { debut, fin, bouton, codePromo, conditions, lienOffre } =
      opts.gbp ?? {};
    if (regle?.options.includes("datesEvenement") && (debut || fin)) {
      details.push(
        <Detail key="dates" icone={CalendarClock}>
          {debut ? `Du ${heureLisible(debut)}` : "Début à préciser"}
          {fin ? ` au ${heureLisible(fin)}` : ", fin à préciser"}
        </Detail>,
      );
    }
    if (regle?.options.includes("offre")) {
      if (codePromo) {
        details.push(
          <Detail key="code" icone={Tag}>
            Code promo :{" "}
            <strong className="text-foreground">{codePromo}</strong>
          </Detail>,
        );
      }
      if (conditions) {
        details.push(
          <Detail key="conditions" icone={FileText}>
            Conditions : {conditions}
          </Detail>,
        );
      }
      if (lienOffre) {
        details.push(
          <Detail key="lien" icone={MousePointerClick}>
            Lien de l&apos;offre : {lienOffre}
          </Detail>,
        );
      }
    }
    if (regle?.options.includes("boutonAction") && bouton) {
      details.push(
        <Detail key="bouton" icone={MousePointerClick}>
          Bouton « {LIBELLES_BOUTON_GBP[bouton.type]} »
          {bouton.type !== "APPELER" &&
            (bouton.url ? ` vers ${bouton.url}` : ", adresse à préciser")}
        </Detail>,
      );
    }
  }
  if (reseau === "TIKTOK") {
    const confidentialite = opts.tiktok?.confidentialite;
    details.push(
      <Detail key="confidentialite" icone={Eye}>
        {confidentialite
          ? `Visible par : ${LIBELLES_CONFIDENTIALITE_TIKTOK[confidentialite].toLowerCase()}`
          : "Confidentialité à choisir"}
      </Detail>,
    );
    if (opts.tiktok?.contenuCommercial) {
      details.push(
        <Detail key="commercial" icone={Tag}>
          Contenu commercial déclaré
        </Detail>,
      );
    }
    if (opts.tiktok?.contenuGenereParIa) {
      details.push(
        <Detail key="ia" icone={Tag}>
          Signalé comme contenu généré par IA
        </Detail>,
      );
    }
  }
  if (reseau === "YOUTUBE") {
    details.push(
      <Detail key="visibilite" icone={Eye}>
        Visibilité :{" "}
        {LIBELLES_VISIBILITE_YOUTUBE[
          opts.youtube?.visibilite ?? "PUBLIQUE"
        ].toLowerCase()}
        {opts.youtube?.publicEnfants ? " · conçue pour les enfants" : ""}
      </Detail>,
    );
  }
  if (reseau === "INSTAGRAM" && format === "REEL") {
    details.push(
      <Detail key="fil" icone={Eye}>
        {opts.instagram?.partagerDansLeFil === false
          ? "Visible dans l'onglet Reels seulement"
          : "Aussi montré dans le fil du compte"}
      </Detail>,
    );
  }
  const propres = [
    ...reglagesPropresAMeta(reseau, format, opts),
    ...(reseau === "FACEBOOK"
      ? reglagesPropresALaFenetreFacebook(format, opts)
      : []),
    ...reglagesPropresAYoutube(reseau, opts),
  ];
  if (propres.length > 0) {
    details.push(
      <Detail key="reglages" icone={SlidersHorizontal}>
        Réglés : {propres.join(", ")}
      </Detail>,
    );
  }
  if (commentaire && def.premierCommentaire) {
    details.push(
      <Detail key="commentaire" icone={MessageSquare}>
        Premier commentaire : {commentaire}
      </Detail>,
    );
  }

  return (
    <article
      aria-label={`Aperçu ${def.libelle} : ${compte}`}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-[16px] border border-border bg-card text-card-foreground",
        className,
      )}
    >
      {/* En-tête : compte, format, date */}
      <header className="flex min-w-0 items-center gap-2.5 border-b border-border px-3.5 py-3">
        {marque ? (
          <AvatarMarque marque={marque} taille={36} forme="rond" />
        ) : (
          <PastilleReseau reseau={reseau} taille="lg" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] leading-tight font-extrabold text-foreground">
            {compte}
          </p>
          <p className="mt-0.5 truncate text-xs font-semibold text-muted-foreground">
            {quand ?? "Date à choisir"}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-navy-50 py-1 pr-2.5 pl-1 text-xs font-bold text-foreground">
          <PastilleReseau reseau={reseau} taille="sm" />
          <span aria-hidden="true">{LIBELLES_FORMAT[format]}</span>
          <span className="sr-only">, format {LIBELLES_FORMAT[format]}</span>
        </span>
      </header>

      {/* Contenu */}
      <div className="flex min-w-0 flex-col gap-3 px-3.5 py-3.5">
        {titrePropre && (
          <h3 className="font-display text-base leading-snug font-extrabold break-words text-foreground">
            {titrePropre}
          </h3>
        )}

        {!textePublie ? (
          !texteVide && (
            <p className="text-xs font-semibold text-muted-foreground">
              Le texte n&apos;est pas publié avec ce format : seul le média est
              visible.
            </p>
          )
        ) : texteVide ? (
          !corps && (
            <p className="text-[13px] text-muted-foreground italic">
              Aucun texte pour le moment.
            </p>
          )
        ) : (
          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground">
            {texte}
          </p>
        )}

        {corps && (
          // Le HTML vient de enHtml (lib/blog/mise-en-forme.ts) : tout ce qui est saisi y est échappé.
          <div
            className="border-l-2 border-border-strong pl-3 text-[13px] leading-relaxed break-words text-foreground [&_a]:font-semibold [&_a]:text-info-700 [&_a]:underline [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-navy-100 [&_blockquote]:pl-2 [&_blockquote]:text-muted-foreground [&_h2]:mt-3 [&_h2]:mb-1 [&_h2]:text-[15px] [&_h2]:font-extrabold [&_h3]:mt-2 [&_h3]:mb-0.5 [&_h3]:font-extrabold [&_hr]:my-3 [&_hr]:border-border [&_img]:my-2 [&_img]:max-h-48 [&_img]:rounded-[8px] [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5"
            dangerouslySetInnerHTML={{ __html: enHtml(corps) }}
          />
        )}

        {mediaAttendu ? (
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-border-strong bg-navy-50/60 px-4 py-6 text-center">
            <ImagePlus
              aria-hidden="true"
              className="size-6 text-subtle"
              strokeWidth={1.75}
            />
            <p className="text-xs font-bold text-muted-foreground">
              {regle?.messageManquant}
            </p>
          </div>
        ) : (
          <GrilleMedias
            medias={medias}
            vertical={vertical}
            large={reseau === "YOUTUBE"}
            affiche={couvertureId ? `/api/planner/medias/${encodeURIComponent(couvertureId)}/image` : null}
            instant={instantCouverture}
          />
        )}

        {details.length > 0 && <ul className="space-y-1.5">{details}</ul>}
      </div>

      {/* Pied : où l'on en est des limites */}
      {(compteTitre || compteTexte || compteHashtags) && (
        <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-navy-50/60 px-3.5 py-2 text-[11px] text-muted-foreground">
          {compteTitre && def.titreMax !== null && (
            <Compteur
              valeur={titrePropre.length}
              max={def.titreMax}
              unite="pour le titre"
            />
          )}
          {compteTexte && def.texteMax !== null && (
            <Compteur
              valeur={longueurTexte(texte)}
              max={def.texteMax}
              unite="caractères"
            />
          )}
          {compteHashtags && def.hashtagsMax !== null && (
            <Compteur
              valeur={compterHashtags(texte)}
              max={def.hashtagsMax}
              unite="hashtags"
            />
          )}
        </footer>
      )}
    </article>
  );
}
