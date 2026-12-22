import { prisma } from "@/lib/db";
import { requirePortalClient } from "@/lib/portal-session";

const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat("fr-CH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);

const STATUT_LABEL: Record<string, string> = {
  ENVOYEE: "En attente de paiement",
  PAYEE: "Payée",
  EN_RETARD: "En retard",
  ANNULEE: "Annulée",
};

const STATUT_STYLE: Record<string, string> = {
  PAYEE: "bg-green-100 text-green-800",
  ENVOYEE: "bg-amber-100 text-amber-800",
  EN_RETARD: "bg-red-100 text-red-800",
  ANNULEE: "bg-muted text-muted-foreground",
};

export default async function PortalFactures() {
  const client = await requirePortalClient();
  const plusieurs = client.regardees.length > 1;
  const noms = new Map(client.regardees.map((e) => [e.id, e.nom]));

  const invoices = await prisma.clientInvoice.findMany({
    where: {
      contract: { prospectId: { in: [...noms.keys()] } },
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
      contract: { select: { prospectId: true } },
    },
    orderBy: { dateEmission: "desc" },
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Mes factures</h1>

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
                  <td className="px-4 py-3 font-medium">
                    {inv.numero}
                    {plusieurs && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        {noms.get(inv.contract.prospectId)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">{fmtDate(inv.dateEmission)}</td>
                  <td className="px-4 py-3">
                    {Number(inv.total).toLocaleString("fr-CH", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    {inv.devise}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        STATUT_STYLE[inv.statut] ?? "bg-muted text-muted-foreground"
                      }`}
                    >
                      {STATUT_LABEL[inv.statut] ?? inv.statut}
                    </span>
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
