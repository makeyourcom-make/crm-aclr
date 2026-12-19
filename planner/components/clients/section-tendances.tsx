"use client";

/**
 * Fiche d'un client, onglet « Tendances » (contrat, section 45) : les vidéos
 * virales repérées, et leur recette.
 */
import { ExternalLink, Flame, Hash, Images, Loader2, Music } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { enregistrerHashtags, trierVideo } from "@/app/(app)/planner/clients/actions-tendances";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { CLASSE_AIDE, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { formatDate, formatNombre, pluriel } from "@planner/lib/format";
import { CHAMPS_RECETTE, HASHTAGS_MAX, LIBELLES_RECETTE, musiquesRepetees, plancherVues, type Tendances, type VideoVirale } from "@planner/lib/tendances/regles";
import { cn } from "@planner/lib/utils";

const TRIS = { vues: "Les plus vues", recentes: "Les plus récentes", petits: "Petits comptes", etudiees: "Étudiées", ecartees: "Hors sujet" } as const;
type Tri = keyof typeof TRIS;
const PAR_PAGE = 20;

const COMPARER: Record<Tri, (a: VideoVirale, b: VideoVirale) => number> = {
  vues: (a, b) => b.vues - a.vues,
  recentes: (a, b) => b.publieeLe.localeCompare(a.publieeLe) || b.vues - a.vues,
  petits: (a, b) => (a.abonnesAuteur ?? Infinity) - (b.abonnesAuteur ?? Infinity) || b.vues - a.vues,
  etudiees: (a, b) => b.vues - a.vues,
  ecartees: (a, b) => b.vues - a.vues,
};
const RETENIR: Partial<Record<Tri, (v: VideoVirale) => boolean>> = {
  etudiees: (v) => !v.ecartee && v.recette !== null,
  ecartees: (v) => v.ecartee,
};

export function SectionTendances({
  marqueId,
  tendances,
  erreurLecture,
  sousHashtags,
}: {
  marqueId: string;
  tendances: Tendances | null;
  erreurLecture: string | null;
  /** Placé juste sous « Hashtags cherchés » : la « Matière du jour » du compte de l'agence (section 65). */
  sousHashtags?: React.ReactNode;
}) {
  const [tri, setTri] = useState<Tri>("vues");
  const [montrees, setMontrees] = useState(PAR_PAGE);
  if (!tendances) {
    return (
      <Encart teinte="rouge" alerte>
        {erreurLecture ?? "Les tendances n'ont pas pu être lues. Recharge la page."}
      </Encart>
    );
  }
  const videosDe = (t: Tri) => tendances.videos.filter(RETENIR[t] ?? ((v) => !v.ecartee)).sort(COMPARER[t]);
  const videos = videosDe(tri);
  const musiques = musiquesRepetees(tendances.videos).slice(0, 10);

  return (
    <div className="flex flex-col gap-5">
      <Hashtags key={tendances.hashtags.join(" ")} marqueId={marqueId} hashtags={tendances.hashtags} />
      {sousHashtags}
      {musiques.length > 0 && (
        <CarteSection id="musiques" titre="Musiques qui reviennent" icone={Music} teinte="navy" description="Les sons entendus dans plusieurs vidéos regardées.">
          <ul className="flex flex-col gap-2">
            {musiques.map((m) => (
              <li key={`${m.titre}|${m.artiste}`} className="text-sm leading-relaxed break-words text-foreground">
                <span className="font-bold">{m.titre}</span>
                {` · ${m.artiste} · ${pluriel(m.videos, "vidéo")}, ${formatNombre(m.vues)} vues au total`}
              </li>
            ))}
          </ul>
        </CarteSection>
      )}
      <CarteSection
        id="tendances"
        titre="Vidéos virales repérées"
        icone={Flame}
        teinte="or"
        description={`Au moins ${formatNombre(plancherVues(tendances))} vues. L'équipe seule voit cette page.`}
      >
        {tendances.videos.length === 0 ? (
          <EtatVide icone={Flame} teinte="or" titre="Aucune vidéo repérée" description="Les vidéos trouvées par la recherche arriveront ici." />
        ) : (
          <>
            <div role="group" aria-label="Trier les vidéos" className="mb-4 flex flex-wrap gap-2">
              {(Object.keys(TRIS) as Tri[]).map((t) => (
                <Button key={t} type="button" variant={t === tri ? "default" : "outline"} size="lg" aria-pressed={t === tri} onClick={() => setTri(t)}>
                  {RETENIR[t] ? `${TRIS[t]} (${videosDe(t).length})` : TRIS[t]}
                </Button>
              ))}
            </div>
            {videos.length === 0 && <p className="text-sm text-muted-foreground">Aucune vidéo ici.</p>}
            <ul className="divide-y divide-border">
              {videos.slice(0, montrees).map((v) => (
                <li key={v.id} className="py-4 first:pt-0 last:pb-0">
                  <Video marqueId={marqueId} video={v} />
                </li>
              ))}
            </ul>
            {videos.length > montrees && (
              <Button type="button" variant="outline" size="lg" className="mt-4" onClick={() => setMontrees((n) => n + PAR_PAGE)}>
                Voir plus de vidéos
              </Button>
            )}
          </>
        )}
      </CarteSection>
    </div>
  );
}

function Hashtags({ marqueId, hashtags }: { marqueId: string; hashtags: string[] }) {
  const id = useId();
  const router = useRouter();
  const initial = hashtags.map((h) => `#${h}`).join(" ");
  const [texte, setTexte] = useState(initial);
  const [enCours, demarrer] = useTransition();

  function enregistrer() {
    demarrer(async () => {
      const r = await enregistrerHashtags({ marqueId, hashtags: texte });
      if (!r.ok) return void toast.error(r.erreur);
      toast.success("Hashtags enregistrés.");
      router.refresh();
    });
  }

  return (
    <CarteSection id="hashtags" titre="Hashtags cherchés" icone={Hash} teinte="navy" description="Ce que la recherche regarde, en plus des comptes d'inspiration.">
      <label htmlFor={`${id}-liste`} className={CLASSE_LIBELLE}>
        Hashtags
      </label>
      <textarea id={`${id}-liste`} value={texte} maxLength={2000} onChange={(e) => setTexte(e.target.value)} disabled={enCours} placeholder="#supercar #cartok" className={cn(CLASSE_ZONE_TEXTE, "min-h-16 field-sizing-content")} />
      <p className={CLASSE_AIDE}>{`Sépare-les par un espace, ${HASHTAGS_MAX} au plus.`}</p>
      <Button type="button" size="lg" className="mt-3" disabled={enCours || texte === initial} onClick={enregistrer}>
        {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
        Enregistrer
      </Button>
    </CarteSection>
  );
}

function Video({ marqueId, video: v }: { marqueId: string; video: VideoVirale }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();

  function trier() {
    demarrer(async () => {
      const r = await trierVideo({ marqueId, videoIds: [v.id], ecartee: !v.ecartee });
      if (!r.ok) return void toast.error(r.erreur);
      toast.success(v.ecartee ? "Vidéo remise dans la liste." : "Vidéo écartée.");
      router.refresh();
    });
  }

  const chiffres = [
    v.partages !== null && pluriel(v.partages, "partage"),
    v.dureeSecondes !== null && `${Math.round(v.dureeSecondes)} s`,
    v.abonnesAuteur !== null && pluriel(v.abonnesAuteur, "abonné"),
    `le ${formatDate(`${v.publieeLe}T12:00:00Z`)}`,
  ].filter(Boolean);

  return (
    <article className="flex min-w-0 items-start gap-3">
      <PastilleReseau reseau={v.reseau} taille="lg" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-[15px] font-extrabold text-foreground underline-offset-4 hover:underline">
          <span className="min-w-0 break-all">{`${formatNombre(v.vues)} vues · @${v.auteur}`}</span>
          <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
          <span className="sr-only">(nouvel onglet)</span>
        </a>
        <p className="mt-0.5 text-[13px] font-medium text-muted-foreground">{chiffres.join(" · ")}</p>
        {v.texte && <p className="mt-1 line-clamp-2 text-sm leading-relaxed break-words text-foreground">{v.texte}</p>}
        {v.recette ? (
          <dl className="mt-2.5 grid gap-x-4 gap-y-1.5 rounded-[12px] bg-navy-50 px-3.5 py-3 text-sm leading-relaxed sm:grid-cols-[7rem_1fr]">
            {CHAMPS_RECETTE.map((c) => (
              <div key={c} className="contents">
                <dt className="font-bold text-foreground">{LIBELLES_RECETTE[c]}</dt>
                <dd className="min-w-0 break-words text-foreground">{v.recette![c]}</dd>
              </div>
            ))}
          </dl>
        ) : (
          !v.ecartee && <p className="mt-1 text-[13px] text-muted-foreground">{v.echecRegard ?? "Recette pas encore analysée"}</p>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {v.releve && (
            <a href={`/api/planner/poste/preuve/${v.releve.travailId}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Images aria-hidden="true" />
              Voir les images
            </a>
          )}
          <Button type="button" variant="ghost" size="sm" disabled={enCours} onClick={trier} aria-label={`${v.ecartee ? "Remettre" : "Écarter"} la vidéo de @${v.auteur}`}>
            {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
            {v.ecartee ? "Remettre dans la liste" : "Hors sujet"}
          </Button>
        </div>
      </div>
    </article>
  );
}
