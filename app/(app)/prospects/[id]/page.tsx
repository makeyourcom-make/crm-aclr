import { notFound } from "next/navigation";

import { AdminPortalAccess } from "@/components/portal/admin-portal-access";
import { FicheProduction } from "@/components/production/fiche-production";
import { ProspectFicheView } from "@/components/prospects/prospect-fiche-view";
import { prisma } from "@/lib/db";
import { entreprisesDuGroupe } from "@/lib/portal-groupe";
import type { EntrepriseClient } from "@/lib/portal-groupe-regles";
import { etatPersonne, type PersonneEspace } from "@/lib/portal-personnes";
import { loadProspectFiche } from "@/lib/queries/prospects-pages";
import { requireUser } from "@/lib/session";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps) {
  const { id } = await params;
  return { title: `Prospect ${id.slice(0, 8)}` };
}

/**
 * Fiche entreprise. Données : loadProspectFiche (null si la fiche n'existe
 * pas ou n'est pas accessible : RLS commercial) ; présentation :
 * ProspectFicheView. L'admin voit en bas la gestion de l'espace client.
 */
export default async function ProspectDetailPage({ params }: PageProps) {
  const user = await requireUser();
  const { id } = await params;
  const data = await loadProspectFiche(user, id);
  if (!data) notFound();

  let portal: { personnes: PersonneEspace[]; autres: EntrepriseClient[]; contact: { nom: string; email: string } } | null = null;
  if (user.role === "ADMIN") {
    const [prospect, groupe] = await Promise.all([
      prisma.prospect.findUnique({ where: { id }, select: { email: true, contactPrenom: true, contactNom: true } }),
      entreprisesDuGroupe(id),
    ]);
    const comptes = await prisma.clientAccount.findMany({
      where: { prospectId: { in: groupe.map((e) => e.id) } },
      orderBy: { createdAt: "asc" },
      select: { id: true, prospectId: true, nom: true, email: true, isActive: true, passwordHash: true, inviteTokenHash: true, lastLoginAt: true },
    });
    portal = {
      personnes: comptes.map((a) => ({
        id: a.id,
        nom: a.nom,
        email: a.email,
        etat: etatPersonne(a),
        derniereConnexion: a.lastLoginAt?.toISOString() ?? null,
        societe: a.prospectId === id ? null : (groupe.find((e) => e.id === a.prospectId)?.nom ?? null),
      })),
      autres: groupe.filter((e) => e.id !== id),
      contact: {
        nom: [prospect?.contactPrenom, prospect?.contactNom].filter(Boolean).join(" ").trim(),
        email: prospect?.email ?? "",
      },
    };
  }

  const contractCount = await prisma.contract.count({
    where: { prospectId: id, statut: { in: ["ACTIF", "SUSPENDU"] } },
  });

  return (
    <>
      <ProspectFicheView
        data={data}
        user={{ id: user.id, role: user.role }}
        nowMs={data.nowMs}
      />
      <FicheProduction prospectId={id} client={contractCount > 0} />
      {portal && (
        <div className="mx-auto w-full max-w-5xl px-4 pb-10 md:px-6">
          <AdminPortalAccess
            prospectId={id}
            personnes={portal.personnes}
            contact={portal.contact}
            autres={portal.autres}
          />
        </div>
      )}
    </>
  );
}
