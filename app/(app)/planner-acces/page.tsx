import Link from "next/link";

import { requireUser } from "@/lib/session";

/**
 * Rubrique « Production » sans compte Planner : la connexion unique retrouve
 * le compte Planner par l'adresse e-mail du compte CRM. Sans compte actif de
 * même adresse (ou pour un contact client), on l'explique ici.
 */
export default async function PlannerAcces() {
  const user = await requireUser();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-12">
      <h1 className="text-xl font-bold">Production</h1>
      <p className="text-sm text-muted-foreground">
        Votre compte ({user.email}) n&apos;a pas encore accès à la production (publications,
        calendrier, médias). L&apos;accès est ouvert par l&apos;administrateur, avec la même adresse
        e-mail que votre compte CRM.
      </p>
      <Link
        href="/"
        className="self-start rounded-[10px] border border-border px-4 py-2.5 text-sm font-semibold hover:bg-muted"
      >
        Retour au tableau de bord
      </Link>
    </div>
  );
}
