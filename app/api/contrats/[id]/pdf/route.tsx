/**
 * GET /api/contrats/[id]/pdf — PDF complet du contrat (bon de commande +
 * signatures + CGV). Accessible à l'admin / la commerciale assignée (RLS), ou
 * SANS session avec ?token={lienSignature} valide (page publique de signature).
 */
import { NextResponse } from "next/server";

import { renderContractById } from "@/lib/pdf/render-contract";
import { getSessionUser } from "@/lib/session";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const publicToken = new URL(req.url).searchParams.get("token");

  const r = await renderContractById(id);
  if (!r) return new NextResponse("Not found", { status: 404 });

  if (publicToken) {
    if (!r.signatureTokens.includes(publicToken)) {
      return new NextResponse("Forbidden", { status: 403 });
    }
  } else {
    const user = await getSessionUser();
    if (!user) return new NextResponse("Unauthorized", { status: 401 });
    if (user.role !== "ADMIN" && r.assigneAId !== user.id) {
      return new NextResponse("Forbidden", { status: 403 });
    }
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
