import { Link2Off } from "lucide-react";
import Link from "next/link";

import { Encart } from "@planner/components/commun/encart";
import { buttonVariants } from "@planner/components/ui/button";
import type { ApercuJeton } from "@planner/lib/comptes/types";
import { cn } from "@planner/lib/utils";

import { FormulaireLien } from "../formulaire-lien";

/** Motifs lus à l'affichage, plus « plus_valable » quand le refus tombe au clic. */
type Motif = Extract<ApercuJeton, { etat: "refuse" }>["motif"] | "plus_valable";

/** Une phrase : ce qui s'est passé. */
const EXPLICATIONS: Record<Motif, string> = {
  utilise: "Ce lien a déjà servi : un lien de connexion ne s'utilise qu'une fois.",
  expire: "Ce lien a expiré.",
  desactive: "Ce lien n'est plus valable : le compte auquel il donnait accès est désactivé.",
  inconnu: "Ce lien n'est pas valable : il est incomplet ou il a été remplacé.",
  plus_valable: "Ce lien n'est plus valable : il a déjà servi ou il a expiré.",
};

/**
 * Lien invalide, déjà utilisé ou expiré : une phrase d'explication, puis de
 * quoi repartir tout de suite.
 *
 *  - contact client (ou lien inconnu) : demander un nouveau lien ici même ;
 *  - membre de l'équipe : c'est l'administrateur qui renvoie le lien.
 */
export function LienRefuse({
  motif,
  equipe,
  suite,
}: {
  motif: Motif;
  equipe: boolean | null;
  suite: string | null;
}) {
  if (equipe) {
    return (
      <div className="space-y-5">
        <h1 className="font-display text-2xl leading-tight font-extrabold tracking-[-0.02em]">
          Ce lien ne fonctionne plus
        </h1>
        <Encart teinte="or" icone={Link2Off} alerte>
          <p>{EXPLICATIONS[motif]}</p>
          <p>
            {motif === "desactive"
              ? "Demande à un administrateur de réactiver ton compte."
              : "Demande à l'administrateur de t'en renvoyer un. Si tu as déjà choisi ton mot de passe, tu peux te connecter directement."}
          </p>
        </Encart>
        <Link href="/connexion" className={cn(buttonVariants({ size: "lg" }), "w-full")}>
          Aller à la connexion
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl leading-tight font-extrabold tracking-[-0.02em]">
        Ce lien ne fonctionne plus
      </h1>
      <Encart teinte="or" icone={Link2Off} alerte>
        <p>{EXPLICATIONS[motif]}</p>
        <p>
          {motif === "desactive"
            ? "Votre contact à l'agence peut le réactiver."
            : "Demandez-en un nouveau ci-dessous : vous le recevrez tout de suite par e-mail."}
        </p>
      </Encart>
      {motif !== "desactive" && <FormulaireLien suite={suite} />}
    </div>
  );
}
