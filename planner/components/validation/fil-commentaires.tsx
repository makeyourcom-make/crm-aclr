/**
 * Fil des commentaires d'une publication, tel que le client le lit. Il ne
 * reçoit que des commentaires qui lui sont destinés : les notes internes de
 * l'équipe sont écartées avant d'arriver ici (lib/publications/requetes.ts).
 * Utilisable côté serveur et dans un composant client.
 */
import { TexteAvecExemples } from "@planner/components/exemples/liste-exemples";
import { formatDateHeure } from "@planner/lib/format";
import type { CommentaireVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

export function FilCommentaires({
  commentaires,
  className,
}: {
  commentaires: readonly CommentaireVue[];
  className?: string;
}) {
  if (commentaires.length === 0) return null;
  return (
    <ol className={cn("flex flex-col gap-2", className)} aria-label="Commentaires">
      {commentaires.map((commentaire) => (
        <li
          key={commentaire.id}
          className={cn(
            "max-w-[92%] min-w-0 rounded-[14px] px-3.5 py-2.5",
            commentaire.deMoi ? "self-end bg-info-50" : "self-start bg-navy-50",
          )}
        >
          <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className="font-extrabold text-foreground">
              {commentaire.deMoi ? "Vous" : commentaire.auteurNom}
            </span>
            <time dateTime={commentaire.creeLe} className="font-medium text-muted-foreground tabular-nums">
              {formatDateHeure(commentaire.creeLe)}
            </time>
          </p>
          <TexteAvecExemples texte={commentaire.texte} className="mt-1 text-[13px] leading-relaxed break-words whitespace-pre-wrap text-foreground" />
        </li>
      ))}
    </ol>
  );
}
