import Link from "next/link";

import { prisma } from "@/lib/db";
import { requirePortalClient } from "@/lib/portal-session";

const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat("fr-CH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);

const STATUT_LABEL: Record<string, string> = {
  ENVOYEE: "Envoyée",
  PAYEE: "Payée",
  EN_RETARD: "En retard",
  ANNULEE: "Annulée",
};

export default async function PortalFactures() {
  const client = await requirePortalClient();

  const invoices = await prisma.clientInvoice.findMany({
    where: {
      contract: { prospectId: client.prospectId },
      statut: { not: "BROUILLON" },
    },
    select: {
      id: true,
      numero: true,
      dateEmission: true,
      dateEcheance: true,
      total: true,
      devise: true,
      statut: true,
    },
    orderBy: { dateEmission: "desc" },
  });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Mes factures</h1>
        <Link
          href="/espace-client"
          className="rounded-[10px] border border-border px-3 py-2 text-sm hover:bg-muted"
        >
          ← Mon contrat
        </Link>
      </header>

      {invoices.length === 0 ? (
        <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
          Aucune facture pour le moment.
        </p>
      ) : (
        <div className="overflow-hidden rounded-[14px] border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Numéro</th>
                <th className="px-4 py-2.5 font-medium">Date</th>
                <th className="px-4 py-2.5 font-medium">Montant</th>
                <th className="px-4 py-2.5 font-medium">Statut</th>
                <th className="px-4 py-2.5 font-medium text-right">PDF</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id} className="border-t border-border">
                  <td className="px-4 py-3 font-medium">{inv.numero}</td>
                  <td className="px-4 py-3">{fmtDate(inv.dateEmission)}</td>
                  <td className="px-4 py-3">
                    {Number(inv.total).toLocaleString("fr-CH", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    {inv.devise}
                  </td>
                  <td className="px-4 py-3">
                    {STATUT_LABEL[inv.statut] ?? inv.statut}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <a
                      href={`/api/portal/factures/${inv.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-info-700 underline-offset-2 hover:underline"
                    >
                      Télécharger
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
