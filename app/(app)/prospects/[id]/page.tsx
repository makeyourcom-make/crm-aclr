import { notFound } from "next/navigation";

import {
  AdminPortalAccess,
  type PortalStatus,
} from "@/components/portal/admin-portal-access";
import { FicheProduction } from "@/components/production/fiche-production";
import { ProspectFicheView } from "@/components/prospects/prospect-fiche-view";
import { prisma } from "@/lib/db";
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

  let portal: { status: PortalStatus; email: string | null } | null = null;
  if (user.role === "ADMIN") {
    const [acc, prospect] = await Promise.all([
      prisma.clientAccount.findUnique({
        where: { prospectId: id },
        select: { isActive: true, passwordHash: true, email: true },
      }),
      prisma.prospect.findUnique({
        where: { id },
        select: { email: true },
      }),
    ]);
    const status: PortalStatus = !acc
      ? "none"
      : !acc.isActive
        ? "disabled"
        : acc.passwordHash
          ? "active"
          : "invited";
    portal = { status, email: acc?.email ?? prospect?.email ?? null };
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
            status={portal.status}
            email={portal.email}
          />
        </div>
      )}
    </>
  );
}
