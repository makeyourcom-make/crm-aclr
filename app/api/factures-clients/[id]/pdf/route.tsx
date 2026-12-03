import { NextResponse } from "next/server";

import { renderClientInvoiceById } from "@/lib/pdf/render-client-invoice";
import { getSessionUser } from "@/lib/session";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  const { id } = await params;

  const r = await renderClientInvoiceById(id);
  if (!r) return new NextResponse("Not found", { status: 404 });

  // RLS : admin, ou commercial assigné au contrat.
  if (user.role !== "ADMIN" && r.assigneAId !== user.id) {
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
