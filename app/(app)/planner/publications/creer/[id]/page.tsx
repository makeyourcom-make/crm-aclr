import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EntetePage } from "@planner/components/commun/entete-page";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { PageShell } from "@planner/components/commun/page-shell";
import { ConversationCreation } from "@planner/components/creation/conversation";
import { aAccesCreation, voirCreation } from "@planner/lib/creation";
import { ErreurMetier } from "@planner/lib/erreurs";
import { estAdmin } from "@planner/lib/permissions";
import { exigerEquipe } from "@planner/lib/session";

export const metadata: Metadata = { title: "Créer avec Claude" };

export default async function PageCreation({ params }: { params: Promise<{ id: string }> }) {
  const acteur = await exigerEquipe();
  if (!estAdmin(acteur) && !(await aAccesCreation(acteur))) notFound();
  const vue = await voirCreation(acteur, (await params).id).catch((erreur: unknown) => {
    if (erreur instanceof ErreurMetier) return null;
    throw erreur;
  });
  if (!vue) notFound();
  return (
    <PageShell largeur="large">
      <EntetePage titre="Créer avec Claude" icone={Sparkles} teinte="coral" filAriane={<LienRetour href="/planner/publications/creer">{vue.lectureSeule ? "Les demandes" : "Mes créations"}</LienRetour>} />
      <ConversationCreation vue={vue} />
    </PageShell>
  );
}
