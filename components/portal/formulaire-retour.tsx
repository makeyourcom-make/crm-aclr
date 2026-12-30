"use client";

/**
 * Le retour guidé d'un client (lib/portal-retour.ts) : ce qu'il faut changer, puis seulement les
 * précisions utiles à chaque point. Il ne garde rien : la carte tient la saisie et l'envoie.
 */
import Image from "next/image";
import { useId } from "react";

import { Choix } from "@/components/portal/choix";
import type { PublicationEspace } from "@/lib/planner-espace";
import {
  changementsPossibles,
  demandeUneImage,
  demandeUnFichier,
  POINTS_RETOUR,
  SOURCES_FICHIER,
  tousLesReseaux,
  USAGES_FICHIERS,
  type ContexteRetour,
  type PointRetour,
  type SaisieRetour,
} from "@/lib/portal-retour";
import { cn } from "@/lib/utils";
import { sansOptimisation } from "@planner/lib/images";

export const basculer = <T,>(liste: readonly T[], x: T): T[] => (liste.includes(x) ? liste.filter((y) => y !== x) : [...liste, x]);

type Changer = (s: SaisieRetour) => void;

function Groupe({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium">{titre}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

function Bloc({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section aria-label={titre} className="flex min-w-0 flex-col gap-3 rounded-[12px] bg-muted/60 p-3">
      <h3 className="text-sm font-bold">{titre}</h3>
      {children}
    </section>
  );
}

export function Zone({ point, libelle, exemple, saisie, changer }: { point: PointRetour; libelle: string; exemple: string; saisie: SaisieRetour; changer: Changer }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {libelle}
      </label>
      <textarea
        id={id}
        value={saisie.reponses[point] ?? ""}
        onChange={(e) => changer({ ...saisie, reponses: { ...saisie.reponses, [point]: e.target.value } })}
        rows={3}
        maxLength={1000}
        placeholder={exemple}
        className="w-full rounded-[10px] border border-border bg-background px-3 py-2 text-base outline-none focus:border-foreground/40"
      />
    </div>
  );
}

/** Les images du carrousel, à toucher : on montre laquelle, on ne la décrit pas. */
function ChoixImages({ medias, saisie, changer }: { medias: PublicationEspace["medias"]; saisie: SaisieRetour; changer: Changer }) {
  const toutes = saisie.images.length === medias.length;
  return (
    <Groupe titre="Quelle image ?">
      {medias.map((m, i) => {
        const n = i + 1;
        const actif = saisie.images.includes(n);
        const src = m.vignetteUrl ?? (m.type === "IMAGE" ? m.url : null);
        return (
          <button
            key={m.url}
            type="button"
            aria-pressed={actif}
            aria-label={`Image ${n}`}
            onClick={() => changer({ ...saisie, images: basculer(saisie.images, n) })}
            className={cn("relative h-20 w-16 overflow-hidden rounded-[10px] border-2 bg-background", actif ? "border-[#2350c9]" : "border-transparent")}
          >
            {src && <Image src={src} alt="" fill sizes="64px" className="object-cover" unoptimized={sansOptimisation(src)} />}
            <span className={cn("absolute bottom-1 left-1 rounded-full px-1.5 text-xs font-bold", actif ? "bg-[#2350c9] text-white" : "bg-white/90 text-[#0e1936]")}>{n}</span>
          </button>
        );
      })}
      <span className="self-center">
        <Choix actif={toutes} onClick={() => changer({ ...saisie, images: toutes ? [] : medias.map((_, i) => i + 1) })}>
          Toutes
        </Choix>
      </span>
    </Groupe>
  );
}

export function FormulaireRetour({ contexte: c, medias, saisie: s, changer }: { contexte: ContexteRetour; medias: PublicationEspace["medias"]; saisie: SaisieRetour; changer: Changer }) {
  const id = useId();
  const visuels = changementsPossibles(c.forme);
  const a = (p: PointRetour) => s.points.includes(p);
  return (
    <>
      <Groupe titre="Que faut-il changer ?">
        {POINTS_RETOUR.map((q) => (
          <Choix key={q.cle} actif={a(q.cle)} onClick={() => changer({ ...s, points: basculer(s.points, q.cle) })}>
            {q.bouton}
          </Choix>
        ))}
      </Groupe>

      {a("texte") && (
        <Bloc titre="Le texte">
          {c.reseaux.length > 1 && (
            <Groupe titre="Le texte de quel réseau ?">
              {c.reseaux.map((r) => (
                <Choix key={r} actif={s.reseaux.includes(r)} onClick={() => changer({ ...s, reseaux: basculer(s.reseaux, r) })}>
                  {r}
                </Choix>
              ))}
              <Choix actif={tousLesReseaux(c, s)} onClick={() => changer({ ...s, reseaux: tousLesReseaux(c, s) ? [] : c.reseaux })}>
                Tous
              </Choix>
            </Groupe>
          )}
          <Zone point="texte" libelle="Quelle phrase changer, et par quoi ?" exemple="Exemple : remplacer « à louer » par « à vendre »." saisie={s} changer={changer} />
        </Bloc>
      )}

      {a("visuel") && (
        <Bloc titre="Le visuel">
          {visuels.length > 0 && (
            <Groupe titre={c.forme === "video" ? "Que changer dans la vidéo ?" : "Que changer sur l'image ?"}>
              {visuels.map((v) => (
                <Choix key={v.cle} actif={s.changements.includes(v.cle)} onClick={() => changer({ ...s, changements: basculer(s.changements, v.cle) })}>
                  {v.bouton}
                </Choix>
              ))}
            </Groupe>
          )}
          {demandeUneImage(c, s) && <ChoixImages medias={medias} saisie={s} changer={changer} />}
          {demandeUnFichier(c, s) && (
            <Groupe titre="La nouvelle photo ou vidéo ?">
              {SOURCES_FICHIER.map((x) => (
                <Choix key={x.cle} actif={s.source === x.cle} onClick={() => changer({ ...s, source: x.cle })}>
                  {x.bouton}
                </Choix>
              ))}
            </Groupe>
          )}
          <Zone
            point="visuel"
            libelle="Précisez ce que vous souhaitez"
            exemple={c.forme === "video" ? "Exemple : couper de 0:05 à 0:08." : "Exemple : une photo plus lumineuse, le titre en doré."}
            saisie={s}
            changer={changer}
          />
          {c.reseaux.length > 1 && <p className="text-xs text-muted-foreground">Le visuel est le même sur {c.reseaux.join(", ")}.</p>}
        </Bloc>
      )}

      {a("date") && (
        <Bloc titre="La date ou l'heure">
          <label htmlFor={id} className="text-sm font-medium">
            Quel jour et quelle heure préférez-vous ?
          </label>
          <input
            id={id}
            type="datetime-local"
            value={s.quand}
            onChange={(e) => changer({ ...s, quand: e.target.value.slice(0, 16) })}
            className="min-h-11 w-full min-w-0 appearance-none rounded-[10px] border border-border bg-background px-3 text-base outline-none focus:border-foreground/40"
          />
        </Bloc>
      )}

      {a("autre") && (
        <Bloc titre="Autre chose">
          <Zone point="autre" libelle="Dites-nous tout" exemple="Exemple : une suggestion, une idée, une précision." saisie={s} changer={changer} />
        </Bloc>
      )}
    </>
  );
}

/** Que faire des fichiers joints ; inutile de le demander quand ils remplacent une photo. */
export function ChoixUsage({ saisie: s, changer }: { saisie: SaisieRetour; changer: Changer }) {
  return (
    <Groupe titre="Que faire de vos fichiers ?">
      {USAGES_FICHIERS.map((u) => (
        <Choix key={u.cle} actif={s.usage === u.cle} onClick={() => changer({ ...s, usage: u.cle })}>
          {u.bouton}
        </Choix>
      ))}
    </Groupe>
  );
}
