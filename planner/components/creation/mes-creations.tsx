/** « Créer avec Claude » (contrat, sections 94 et 98) : où en est chaque demande, et quand Claude répond. */
import { ChevronRight, Loader2, MessageCircle, Sparkles } from "lucide-react";
import Link from "next/link";

import { CarteSection } from "@planner/components/commun/carte-section";
import { TEINTES } from "@planner/components/commun/teintes";
import { suivreCreations, type LigneCreation } from "@planner/lib/creation";
import { SOUHAITS } from "@planner/lib/creation/regles";
import { formatDateHeure } from "@planner/lib/format";
import type { Acteur } from "@planner/lib/permissions";
import { cn } from "@planner/lib/utils";

/** `suivi` : l'administrateur regarde les demandes des autres. */
export function MesCreations({ creations, suivi = false }: { creations: LigneCreation[]; suivi?: boolean }) {
  if (creations.length === 0) return null;
  const pretes = creations.filter((c) => c.suivi.etape === "reponse").length;
  const attendent = creations.length - pretes;
  const compte = (n: number, un: string, plusieurs: string) => (n === 0 ? null : `${n} ${n > 1 ? plusieurs : un}`);
  return (
    <CarteSection
      titre={suivi ? "Les demandes à Claude" : "Mes créations avec Claude"}
      icone={Sparkles}
      teinte="coral"
      description={[compte(attendent, "en traitement", "en traitement"), suivi ? compte(pretes, "attend la personne", "attendent la personne") : compte(pretes, "attend ta réponse", "attendent ta réponse")].filter(Boolean).join(" · ")}
    >
      <ul className="flex flex-col gap-2">
        {creations.map((c) => {
          const reponse = c.suivi.etape === "reponse";
          const t = TEINTES[reponse ? "vert" : "bleu"];
          const Icone = reponse ? MessageCircle : Loader2;
          return (
            <li key={c.id}>
              <Link href={`/planner/publications/creer/${c.id}`} className={cn("flex min-h-14 min-w-0 items-center gap-3 rounded-[14px] px-3.5 py-3 outline-none hover:brightness-[.98] focus-visible:ring-4 focus-visible:ring-navy-100", t.fond)}>
                <Icone aria-hidden="true" className={cn("size-5 shrink-0", t.texte)} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-extrabold text-foreground">{c.suivi.titre}</span>
                  <span className="block text-[13px] text-foreground">{c.suivi.detail}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {[suivi ? c.par : null, c.client, SOUHAITS[c.souhait].libelle, `demandé le ${formatDateHeure(c.demandeLe)}`].filter(Boolean).join(" · ")}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{c.debut}</span>
                </span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
    </CarteSection>
  );
}

/** L'encart posé sur les écrans de tous les jours : rien pour qui n'a pas de création en cours. */
export async function EncartCreations({ acteur }: { acteur: Acteur }) {
  const creations = await suivreCreations(acteur).catch((erreur: unknown) => {
    console.error("[creation] suivi illisible :", erreur);
    return [];
  });
  return <MesCreations creations={creations} suivi={acteur.type === "utilisateur" && acteur.role === "ADMIN"} />;
}
