import { NextResponse } from "next/server";

import { renderContractById } from "@/lib/pdf/render-contract";
import { getPortalClient } from "@/lib/portal-session";

/**
 * PDF d'un contrat pour l'ESPACE CLIENT. Auth = session portail ; cloisonnement :
 * le contrat doit appartenir à l'entreprise du client.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const client = await getPortalClient();
  if (!client) return new NextResponse("Unauthorized", { status: 401 });
  const { id } = await params;

  const r = await renderContractById(id);
  if (!r) return new NextResponse("Not found", { status: 404 });
  if (!client.entreprises.some((e) => e.id === r.prospectId)) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  return new NextResponse(r.bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${r.numero}.pdf"`,
    },
  });
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
