import { notFound } from "next/navigation";

import { ProspectFicheView, type FicheEspaceClient } from "@/components/prospects/prospect-fiche-view";
import { prisma } from "@/lib/db";
import { demandesDuClient } from "@/lib/demandes";
import { entreprisesDuGroupe } from "@/lib/portal-groupe";
import { etatPersonne } from "@/lib/portal-personnes";
import { marquesDuClient } from "@/lib/portal-statistiques";
import { chargerProductionFiche } from "@/lib/production/fiche";
import { tachesDeLaFiche } from "@/lib/queries/fiche-taches";
import { loadProspectFiche } from "@/lib/queries/prospects-pages";
import { requireUser } from "@/lib/session";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps) {
  const { id } = await params;
  return { title: `Prospect ${id.slice(0, 8)}` };
}

/** Qui ouvre l'espace de ce client, et ses autres sociétés. Admin uniquement. */
async function chargerEspaceClient(id: string): Promise<FicheEspaceClient> {
  const [prospect, groupe] = await Promise.all([
    prisma.prospect.findUnique({ where: { id }, select: { email: true, contactPrenom: true, contactNom: true } }),
    entreprisesDuGroupe(id),
  ]);
  const [marques, comptes] = await Promise.all([
    // La Production illisible ne cache pas la fiche : on ne propose alors aucun choix.
    marquesDuClient(groupe).catch(() => []),
    prisma.clientAccount.findMany({
      where: { prospectId: { in: groupe.map((e) => e.id) } },
      orderBy: { createdAt: "asc" },
      select: { id: true, prospectId: true, nom: true, email: true, marqueIds: true, isActive: true, passwordHash: true, inviteTokenHash: true, lastLoginAt: true },
    }),
  ]);
  return {
    marques,
    personnes: comptes.map((a) => ({
      id: a.id,
      nom: a.nom,
      email: a.email,
      etat: etatPersonne(a),
      derniereConnexion: a.lastLoginAt?.toISOString() ?? null,
      marqueIds: a.marqueIds,
      societe: a.prospectId === id ? null : (groupe.find((e) => e.id === a.prospectId)?.nom ?? null),
    })),
    autres: groupe.filter((e) => e.id !== id),
    contact: {
      nom: [prospect?.contactPrenom, prospect?.contactNom].filter(Boolean).join(" ").trim(),
      email: prospect?.email ?? "",
    },
  };
}

/**
 * Fiche entreprise. Données : loadProspectFiche (null si la fiche n'existe
 * pas ou n'est pas accessible : RLS commercial, et rien du reste n'est alors
 * montré) ; présentation : ProspectFicheView.
 */
export default async function ProspectDetailPage({ params }: PageProps) {
  const user = await requireUser();
  const { id } = await params;
  const [data, production, demandes, { taches, demandeIds }, espace] = await Promise.all([
    loadProspectFiche(user, id),
    chargerProductionFiche(id).catch(() => null),
    demandesDuClient([id]).catch(() => []),
    tachesDeLaFiche(user, id),
    user.role === "ADMIN" ? chargerEspaceClient(id) : null,
  ]);
  if (!data) notFound();

  return (
    <ProspectFicheView
      data={data}
      user={{ id: user.id, role: user.role }}
      nowMs={data.nowMs}
      production={production?.acces ? production.comptes : null}
      demandes={demandes.filter((d) => (d.statut === "RECUE" || d.statut === "EN_COURS") && !demandeIds.includes(d.id))}
      taches={taches}
      espace={espace}
    />
  );
}
