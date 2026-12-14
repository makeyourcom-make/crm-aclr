import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { getPortalClient } from "@/lib/portal-session";

/**
 * Fichier d'un rapport pour l'ESPACE CLIENT. Auth = session portail.
 * Cloisonnement : le rapport doit appartenir à l'entreprise du client. Le
 * fichier est relu côté serveur et renvoyé (l'URL de stockage n'est jamais
 * exposée au navigateur du client).
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const client = await getPortalClient();
  if (!client) return new NextResponse("Unauthorized", { status: 401 });
  const { id } = await params;

  const r = await prisma.clientReport.findUnique({
    where: { id },
    select: { prospectId: true, fileUrl: true, fileName: true },
  });
  if (!r || !r.fileUrl) return new NextResponse("Not found", { status: 404 });
  if (r.prospectId !== client.prospectId) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const src = r.fileUrl.startsWith("/") ? new URL(r.fileUrl, req.url).toString() : r.fileUrl;
  const upstream = await fetch(src, { cache: "no-store" });
  if (!upstream.ok || !upstream.body) {
    return new NextResponse("Fichier indisponible", { status: 502 });
  }
  const name = (r.fileName ?? "rapport.pdf").replace(/["\r\n]/g, "");
  return new NextResponse(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/pdf",
      "Content-Disposition": `inline; filename="${encodeURIComponent(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
