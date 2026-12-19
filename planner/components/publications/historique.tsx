/**
 * Historique d'une publication : chaque étape, qui l'a faite et quand, de la
 * plus récente à la plus ancienne. Utilisable côté serveur.
 */
import { formatDateHeure } from "@planner/lib/format";
import type { EvenementVue } from "@planner/lib/publications/vues";

/** Au-delà, le reste est replié : l'essentiel est en haut. */
const VISIBLES = 8;

function Etape({ evenement }: { evenement: EvenementVue }) {
  // Publication en ligne, mais quelque chose reste à faire à la main (équipe seulement).
  const note =
    evenement.action === "cible.publiee" && typeof evenement.detail?.note === "string"
      ? evenement.detail.note
      : null;
  return (
    <li className="relative pb-4 pl-6 last:pb-0">
      <span
        aria-hidden="true"
        className="absolute top-1.5 left-0 size-2.5 rounded-full border-2 border-navy-300 bg-card"
      />
      <p className="text-[13px] leading-snug font-bold text-foreground">{evenement.libelle}</p>
      <p className="mt-0.5 text-xs font-medium text-muted-foreground">
        {evenement.auteurNom ? `${evenement.auteurNom} · ` : "Automatique · "}
        <time dateTime={evenement.creeLe} className="tabular-nums">
          {formatDateHeure(evenement.creeLe)}
        </time>
      </p>
      {note && <p className="mt-1 text-xs font-semibold wrap-break-word text-gold-700">{note}</p>}
    </li>
  );
}

export function Historique({ evenements }: { evenements: readonly EvenementVue[] }) {
  if (evenements.length === 0) {
    return <p className="text-sm text-muted-foreground">Rien à signaler pour le moment.</p>;
  }
  const recents = [...evenements].reverse();
  const debut = recents.slice(0, VISIBLES);
  const suite = recents.slice(VISIBLES);

  return (
    <div>
      <ol className="relative before:absolute before:top-2 before:bottom-2 before:left-[4px] before:w-px before:bg-border">
        {debut.map((evenement) => (
          <Etape key={evenement.id} evenement={evenement} />
        ))}
      </ol>
      {suite.length > 0 && (
        <details className="group mt-3">
          <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-[10px] px-2 text-[13px] font-bold text-info-700 outline-none hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100">
            <span className="group-open:hidden">
              {suite.length > 1
                ? `Voir les ${suite.length} étapes plus anciennes`
                : "Voir l'étape plus ancienne"}
            </span>
            <span className="hidden group-open:inline">Masquer les étapes plus anciennes</span>
          </summary>
          <ol className="relative mt-3 before:absolute before:top-2 before:bottom-2 before:left-[4px] before:w-px before:bg-border">
            {suite.map((evenement) => (
              <Etape key={evenement.id} evenement={evenement} />
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
