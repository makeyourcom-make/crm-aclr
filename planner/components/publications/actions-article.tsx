"use client";

/**
 * Ce qu'un article de blog a de plus sur la carte de son canal (contrat,
 * section 24) : l'aperçu de la page telle qu'elle est (ou sera) en ligne, la
 * note d'un article retiré, et le bouton « Retirer du site » pour l'équipe.
 */
import { Eye, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { retirerArticleDuSite } from "@/app/(app)/planner/publications/actions";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { Button } from "@planner/components/ui/button";
import { CODE_ARTICLE_RETIRE } from "@planner/lib/blog/codes";
import type { CibleVue } from "@planner/lib/publications/vues";

export function ActionsArticle({ cible, publicationId }: { cible: CibleVue; publicationId: string }) {
  const router = useRouter();
  const [aRetirer, setARetirer] = useState(false);
  // Le moteur d'envoi n'est transmis qu'à l'équipe : c'est elle qui peut retirer un article.
  const equipe = cible.fournisseur !== null;
  const enLigne = cible.statut === "PUBLIE" && Boolean(cible.urlPublique);
  const retire = cible.erreurCode === CODE_ARTICLE_RETIRE;

  return (
    <div className="mt-2 space-y-2">
      {retire && cible.erreur && <p className="text-[13px] leading-relaxed font-semibold text-gold-700">{cible.erreur}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={`/api/planner/blog/apercu/${publicationId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] text-[13px] font-bold text-info-700 underline-offset-2 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          <Eye aria-hidden="true" className="size-4" />
          Voir la page de l&apos;article
          <span className="sr-only"> (nouvel onglet)</span>
        </a>
        {equipe && enLigne && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setARetirer(true)}>
            <Trash2 aria-hidden="true" />
            Retirer du site
          </Button>
        )}
      </div>

      <DialogueConfirmation
        ouvert={aRetirer}
        onOuvertChange={setARetirer}
        titre="Retirer cet article du site ?"
        libelleConfirmer="Retirer l'article"
        destructif
        onConfirmer={async () => {
          const resultat = await retirerArticleDuSite({ cibleId: cible.id });
          if (!resultat.ok) return resultat.erreur;
          toast.success("Article retiré : sa page n'est plus sur le site.");
          router.refresh();
          return null;
        }}
      >
        <p>
          Sa page disparaît du site tout de suite, et de Google au fil des jours. La publication reste dans le Planner. Pour le
          remettre en ligne, corrigé ou non : duplique la publication et programme la copie, elle reprendra la même adresse.
        </p>
      </DialogueConfirmation>
    </div>
  );
}
