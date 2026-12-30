"use client";

/**
 * « Suivre en retour automatiquement » (demande d'Arthur, 22.12.2026) : un interrupteur par compte
 * capable de s'abonner en retour. Allumé, le robot suit chaque nouvel abonné juste après le relevé
 * du matin ; éteint, la question est posée dans la liste, personne par personne.
 */
import { ChevronDown, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { reglerSuiviCompte } from "@/app/(app)/planner/activites/actions";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { Switch } from "@planner/components/ui/switch";
import { suiviEnRetourReglable, type CompteSuivi } from "@planner/lib/activites/regles";

function LigneCompte({ compte }: { compte: CompteSuivi }) {
  const routeur = useRouter();
  const id = useId();
  const [enCours, demarrer] = useTransition();
  // Le temps de l'enregistrement, l'interrupteur montre déjà le choix ; ensuite, ce que dit le serveur.
  const [voulu, setVoulu] = useState<boolean | null>(null);
  const coche = voulu ?? compte.suivi.suivreEnRetour;

  const changer = (suivreEnRetour: boolean) => {
    setVoulu(suivreEnRetour);
    demarrer(async () => {
      const resultat = await reglerSuiviCompte({ canalId: compte.canalId, suivi: { ...compte.suivi, suivreEnRetour } });
      if (!resultat.ok) {
        setVoulu(null);
        toast.error(resultat.erreur);
        return;
      }
      setVoulu(resultat.suivi.suivreEnRetour);
      toast.success(suivreEnRetour ? `${compte.libelle} suivra ses prochains abonnés en retour.` : `${compte.libelle} : la question te sera posée pour chaque abonné.`);
      routeur.refresh();
    });
  };

  return (
    <li className="flex items-center justify-between gap-3 rounded-[12px] border border-border bg-card px-3 py-2.5">
      <label htmlFor={id} className="flex min-w-0 cursor-pointer items-center gap-2.5">
        <PastilleReseau reseau={compte.reseau} taille="sm" />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-bold text-foreground">{compte.libelle}</span>
          <span className="block truncate text-xs text-muted-foreground">{compte.marque}</span>
        </span>
      </label>
      <Switch id={id} checked={coche} disabled={enCours} onCheckedChange={changer} />
    </li>
  );
}

export function SuiviEnRetour({ comptes }: { comptes: CompteSuivi[] }) {
  const reglables = comptes.filter(suiviEnRetourReglable);
  if (reglables.length === 0) return null;
  const allumes = reglables.filter((c) => c.suivi.suivreEnRetour).length;
  return (
    <details className="group rounded-[16px] border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-3">
          <UserPlus className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-bold text-foreground">Suivre en retour automatiquement</span>
            <span className="block text-xs text-muted-foreground">
              {allumes === 0 ? "Éteint partout" : `Allumé sur ${allumes} compte${allumes > 1 ? "s" : ""}`} · {reglables.length} compte{reglables.length > 1 ? "s" : ""} au choix
            </span>
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="flex flex-col gap-3 border-t border-border p-4">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Allumé : le robot suit chaque nouvel abonné juste après le relevé du matin, sans trier. Éteint : tu choisis dans la liste, personne par personne. Seuls les prochains
          abonnés sont concernés.
          {comptes.some((c) => c.reseau === "TIKTOK") && " TikTok n'est pas ici : il efface les abonnements posés depuis un ordinateur, ils se font dans l'application depuis la liste."}
        </p>
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {reglables.map((compte) => (
            <LigneCompte key={compte.canalId} compte={compte} />
          ))}
        </ul>
      </div>
    </details>
  );
}
