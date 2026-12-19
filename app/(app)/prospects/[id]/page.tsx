import { notFound } from "next/navigation";

import {
  AdminPortalAccess,
  type PortalStatus,
} from "@/components/portal/admin-portal-access";
import { FicheProduction } from "@/components/production/fiche-production";
import { ProspectFicheView } from "@/components/prospects/prospect-fiche-view";
import { ProspectReports } from "@/components/rapports/prospect-reports";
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

  // Rapports clients : affichés aux clients signés (un contrat existe).
  const [reports, contractCount, acc2, pInfo] = await Promise.all([
    prisma.clientReport.findMany({
      where: { prospectId: id },
      orderBy: [{ periode: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        service: true,
        periode: true,
        titre: true,
        resume: true,
        fileUrl: true,
        fileName: true,
        notifieLe: true,
        publiePar: { select: { name: true } },
      },
    }),
    prisma.contract.count({ where: { prospectId: id, statut: { in: ["ACTIF", "SUSPENDU"] } } }),
    prisma.clientAccount.findUnique({
      where: { prospectId: id },
      select: { isActive: true, passwordHash: true },
    }),
    prisma.prospect.findUnique({ where: { id }, select: { raisonSociale: true } }),
  ]);
  const showReports = contractCount > 0 || reports.length > 0;
  const now = new Date();
  const defaultMois = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  return (
    <>
      <ProspectFicheView
        data={data}
        user={{ id: user.id, role: user.role }}
        nowMs={data.nowMs}
      />
      <FicheProduction prospectId={id} client={contractCount > 0} />
      {showReports && (
        <div className="mx-auto w-full max-w-5xl px-4 pb-6 md:px-6">
          <ProspectReports
            prospectId={id}
            client={pInfo?.raisonSociale ?? "Le client"}
            defaultMois={defaultMois}
            hasPortalAccount={!!(acc2?.isActive && acc2.passwordHash)}
            reports={reports.map((r) => ({
              id: r.id,
              service: r.service,
              periode: r.periode.toISOString(),
              titre: r.titre,
              resume: r.resume,
              fileUrl: r.fileUrl,
              fileName: r.fileName,
              notifie: !!r.notifieLe,
              publiePar: r.publiePar.name ?? "l'équipe",
            }))}
          />
        </div>
      )}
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
