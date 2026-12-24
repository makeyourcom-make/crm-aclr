/**
 * Page d'un client dans la Production : ce que son contrat prévoit, pour régler
 * l'espace en conséquence. Admin du CRM seulement, sans aucun montant.
 */
import { FileText } from "lucide-react";
import Link from "next/link";

import { prisma } from "@/lib/db";
import { servicesOf } from "@/lib/portal-contract";
import { getSessionUser } from "@/lib/session";
import { prisma as planner } from "@planner/lib/db";

export async function ContratDuClient({ marqueId }: { marqueId: string }) {
  const user = await getSessionUser();
  if (user?.role !== "ADMIN") return null;
  const marque = await planner.marque.findUnique({ where: { id: marqueId }, select: { crmProspectId: true } });
  if (!marque?.crmProspectId) return null;
  const contrats = await prisma.contract.findMany({
    where: { prospectId: marque.crmProspectId, statut: "ACTIF" },
    orderBy: { dateDebut: "asc" },
    select: { id: true, numero: true, lignesMeta: true, products: { select: { id: true, nom: true, type: true } } },
  });

  return (
    <section aria-label="Prévu au contrat" className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[14px] border border-border bg-card px-4 py-3 text-sm">
      <span className="inline-flex items-center gap-2 font-bold">
        <FileText aria-hidden="true" className="size-4 text-lvl-700" />
        Prévu au contrat
      </span>
      {contrats.length === 0 && <span className="text-muted-foreground">Aucun contrat actif.</span>}
      {contrats.map((c) => (
        <span key={c.id} className="min-w-0 break-words">
          {servicesOf({ lignesMeta: c.lignesMeta, products: c.products, derniereFactureLignes: [] }).join(", ") || "Services non détaillés"}{" "}
          <Link href={`/contrats/${c.id}`} className="font-semibold text-info-700 hover:underline">
            {c.numero}
          </Link>
        </span>
      ))}
      <Link href={`/prospects/${marque.crmProspectId}`} className="font-semibold text-info-700 hover:underline sm:ml-auto">
        Voir la fiche entreprise
      </Link>
    </section>
  );
}
