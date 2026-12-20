/**
 * Liste des fichiers joints à une demande client (espace client + boîte
 * « Demandes clients » de l'équipe). Images en vignette, le reste en lien.
 */
import type { PieceJointe } from "@/lib/demandes";

export function PiecesJointes({ pieces }: { pieces: PieceJointe[] }) {
  if (!pieces.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {pieces.map((p) => (
        <li key={p.url}>
          <a
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            title={p.nom}
            className="flex max-w-[220px] items-center gap-2 rounded-[10px] border border-border px-2 py-1.5 text-xs font-medium hover:bg-muted"
          >
            {p.type.startsWith("image/") && !/hei[cf]/.test(p.type) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.url} alt="" className="size-9 shrink-0 rounded-[6px] object-cover" loading="lazy" />
            ) : (
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-muted text-[10px] font-semibold uppercase">
                {(p.nom.split(".").pop() ?? "fich").slice(0, 4)}
              </span>
            )}
            <span className="truncate">{p.nom}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
