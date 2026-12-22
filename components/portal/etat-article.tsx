import { LIBELLES_BLOG, type EtatBlog } from "@/lib/portal-blog-regles";
import { cn } from "@/lib/utils";

const TON: Record<EtatBlog, string> = {
  a_definir: "bg-muted text-muted-foreground",
  a_venir: "bg-muted text-foreground",
  preparation: "bg-muted text-foreground",
  a_valider: "bg-coral-600 text-white",
  correction: "bg-[#fff6db] text-[#8a6100]",
  programme: "bg-info-50 text-info-700",
  en_ligne: "bg-[#e3f7eb] text-[#0b7a3b]",
};

export function EtatArticle({ etat }: { etat: EtatBlog }) {
  return (
    <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", TON[etat])}>
      {LIBELLES_BLOG[etat]}
    </span>
  );
}
