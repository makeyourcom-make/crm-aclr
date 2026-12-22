/**
 * Un message et ses exemples (contrat, section 80) : le texte sans les adresses, puis une vignette
 * par image, un lecteur par vidéo, un lien pour le reste. Côté serveur comme dans le navigateur.
 */
import { ExternalLink } from "lucide-react";

import { genreExemple, separerExemples } from "@planner/lib/exemples/regles";

export function ListeExemples({ exemples }: { exemples: readonly string[] }) {
  if (exemples.length === 0) return null;
  return (
    <ul aria-label="Exemples joints" className="mt-2 flex min-w-0 flex-wrap gap-2">
      {exemples.map((adresse) => {
        const genre = genreExemple(adresse);
        return (
          <li key={adresse} className="min-w-0">
            {genre === "video" ? (
              <video src={adresse} controls playsInline preload="metadata" aria-label="Vidéo d'exemple" className="h-40 max-w-full rounded-[10px] bg-black object-contain" />
            ) : genre === "image" ? (
              <a href={adresse} target="_blank" rel="noopener noreferrer" title="Ouvrir l'image" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element -- fichier du stockage, déjà léger */}
                <img src={adresse} alt="Image d'exemple" loading="lazy" className="h-24 w-auto max-w-full rounded-[10px] border border-border object-cover" />
              </a>
            ) : (
              <a href={adresse} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[13px] font-bold text-foreground hover:bg-muted">
                <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{adresse.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}</span>
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function TexteAvecExemples({ texte, className }: { texte: string; className?: string }) {
  const lu = separerExemples(texte);
  return (
    <>
      {lu.texte && <p className={className}>{lu.texte}</p>}
      <ListeExemples exemples={lu.exemples} />
    </>
  );
}
