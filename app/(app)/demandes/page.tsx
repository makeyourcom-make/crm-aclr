import { PiecesJointes } from "@/components/demandes/pieces-jointes";
import { Inbox } from "lucide-react";
import Link from "next/link";

import { EmptyState, SectionCard } from "@/components/arena";
import { IconPageHeader } from "@/components/common/icon-page-header";
import { PageShell } from "@/components/common/page-shell";
import { prisma } from "@/lib/db";
import { demandesEquipe } from "@/lib/demandes";
import { requireUser } from "@/lib/session";

import { DemandeActions } from "./demande-actions";

export const metadata = { title: "Demandes clients" };
export const dynamic = "force-dynamic";

function jour(iso: string): string {
  return new Intl.DateTimeFormat("fr-CH", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Zurich",
  }).format(new Date(iso));
}

/**
 * Boîte de réception des demandes envoyées par les clients depuis leur espace
 * (« Mes demandes »). Chaque demande est aussi une tâche du planning de
 * production : la passer « Terminée » ici coche la tâche, et inversement.
 */
export default async function DemandesPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string }>;
}) {
  const user = await requireUser();
  const vue = (await searchParams).vue === "toutes" ? "toutes" : "ouvertes";
  let demandes = await demandesEquipe(vue);
  if (user.role !== "ADMIN") {
    const mes = await prisma.prospect.findMany({
      where: {
        id: { in: demandes.map((d) => d.prospectId) },
        assigneAId: user.id,
      },
      select: { id: true },
    });
    const ids = new Set(mes.map((m) => m.id));
    demandes = demandes.filter((d) => ids.has(d.prospectId));
  }

  return (
    <PageShell>
      <IconPageHeader
        icon={Inbox}
        tone="teal"
        title="Demandes clients"
        description="Les modifications demandées par les clients depuis leur espace. Chacune est une tâche du planning de production."
      />
      <nav className="flex gap-2 text-sm">
        {(["ouvertes", "toutes"] as const).map((v) => (
          <Link
            key={v}
            href={v === "ouvertes" ? "/demandes" : "/demandes?vue=toutes"}
            className={
              v === vue
                ? "rounded-full bg-foreground px-3 py-1 font-medium text-background"
                : "rounded-full border border-border px-3 py-1 hover:bg-muted"
            }
          >
            {v === "ouvertes" ? "À traiter" : "Toutes"}
          </Link>
        ))}
      </nav>
      {demandes.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={
            vue === "ouvertes" ? "Aucune demande à traiter" : "Aucune demande"
          }
          description="Les clients envoient leurs demandes depuis l'onglet « Mes demandes » de leur espace."
        />
      ) : (
        <div className="flex flex-col gap-4">
          {demandes.map((d) => (
            <SectionCard
              key={d.id}
              title={
                <Link
                  href={`/prospects/${d.prospectId}`}
                  className="hover:underline"
                >
                  {d.raisonSociale}
                </Link>
              }
              tone={
                d.statut === "TERMINEE"
                  ? "green"
                  : d.statut === "EN_COURS"
                    ? "gold"
                    : "teal"
              }
              description={`${d.typeLibelle} · reçue le ${jour(d.createdAt)}${d.email ? ` · ${d.email}` : ""}${
                d.tacheDate
                  ? ` · prévue au planning le ${jour(d.tacheDate).replace(/,? \d{2}:\d{2}$/, "")}`
                  : ""
              }`}
            >
              <p className="whitespace-pre-line text-sm">{d.message}</p>
              <PiecesJointes pieces={d.pieces} />
              <DemandeActions id={d.id} statut={d.statut} reponse={d.reponse} />
            </SectionCard>
          ))}
        </div>
      )}
    </PageShell>
  );
}
