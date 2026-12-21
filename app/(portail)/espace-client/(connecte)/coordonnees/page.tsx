import type { CoordonneesInput } from "@/app/(portail)/espace-client/actions";
import { CoordonneesForm } from "@/components/portal/coordonnees-form";
import { prisma } from "@/lib/db";
import { requirePortalClient } from "@/lib/portal-session";

export default async function CoordonneesPage() {
  const client = await requirePortalClient();

  const p = await prisma.prospect.findUnique({
    where: { id: client.prospectId },
    select: {
      contactPrenom: true,
      contactNom: true,
      contactFonction: true,
      email: true,
      emailFacturation: true,
      telephone: true,
      telephoneMobile: true,
      adresse: true,
      codePostal: true,
      ville: true,
      canton: true,
      pays: true,
      numeroIDE: true,
      numeroTVA: true,
      siteWeb: true,
    },
  });

  const initial: CoordonneesInput = {
    contactPrenom: p?.contactPrenom ?? undefined,
    contactNom: p?.contactNom ?? undefined,
    contactFonction: p?.contactFonction ?? undefined,
    email: p?.email ?? (client.email || undefined),
    emailFacturation: p?.emailFacturation ?? undefined,
    // Vide en base = les factures partent à l'adresse principale.
    memeEmail: !p?.emailFacturation,
    telephone: p?.telephone ?? undefined,
    telephoneMobile: p?.telephoneMobile ?? undefined,
    adresse: p?.adresse ?? undefined,
    codePostal: p?.codePostal ?? undefined,
    ville: p?.ville ?? undefined,
    canton: p?.canton ?? undefined,
    pays: p?.pays ?? undefined,
    numeroIDE: p?.numeroIDE ?? undefined,
    numeroTVA: p?.numeroTVA ?? undefined,
    siteWeb: p?.siteWeb ?? undefined,
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Mes coordonnées</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Ces informations figurent sur vos factures. Mettez-les à jour si elles
          changent.
        </p>
      </div>
      <CoordonneesForm
        initial={initial}
        readOnly={client.preview}
        identifiant={client.acces === "aucun" ? null : client.email}
      />
    </div>
  );
}
