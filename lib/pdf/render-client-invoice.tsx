/**
 * Rendu PDF d'une facture client (facture + QR-bill CHF + CGV), SANS auth.
 * Partagé par la route staff (/api/factures-clients/[id]/pdf) et la route
 * portail (/api/portal/factures/[id]/pdf). Chaque appelant fait SON contrôle
 * d'accès à partir des métadonnées retournées (prospectId / assigneAId).
 */
import { renderToBuffer } from "@react-pdf/renderer";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";

import { prisma } from "@/lib/db";
import { resolveBanner, resolveLogoDataUrl } from "@/lib/pdf/brand-assets";
import {
  ClientInvoicePdf,
  type ClientInvoicePdfData,
} from "@/lib/pdf/client-invoice-template";

function guessCurrency(pays?: string | null): "CHF" | "EUR" {
  if (!pays) return "CHF";
  const p = pays.toLowerCase();
  if (
    p.includes("suisse") ||
    p.includes("schweiz") ||
    p.includes("switzerland") ||
    p === "ch"
  ) {
    return "CHF";
  }
  return "EUR";
}

export interface RenderedInvoice {
  bytes: Uint8Array;
  numero: string;
  prospectId: string;
  assigneAId: string;
  statut: string;
}

/** Récupère + rend la facture. Null si introuvable. Ne fait AUCUN contrôle d'accès. */
export async function renderClientInvoiceById(
  id: string,
): Promise<RenderedInvoice | null> {
  const invoice = await prisma.clientInvoice.findUnique({
    where: { id },
    include: {
      contract: {
        select: {
          assigneAId: true,
          prospectId: true,
          prospect: {
            select: {
              raisonSociale: true,
              contactPrenom: true,
              contactNom: true,
              contactFonction: true,
              email: true,
              telephone: true,
              adresse: true,
              codePostal: true,
              ville: true,
              canton: true,
              pays: true,
              numeroIDE: true,
              numeroTVA: true,
            },
          },
        },
      },
      lignes: { orderBy: { ordre: "asc" } },
    },
  });
  if (!invoice) return null;

  const setting = await prisma.setting.findFirst();
  const currency: "CHF" | "EUR" =
    invoice.devise === "EUR"
      ? "EUR"
      : invoice.devise === "CHF"
        ? "CHF"
        : guessCurrency(invoice.contract.prospect.pays);

  const banner = resolveBanner();

  const data: ClientInvoicePdfData = {
    numero: invoice.numero,
    dateEmission: invoice.dateEmission,
    dateEcheance: invoice.dateEcheance,
    currency,
    emetteur: {
      raisonSociale: setting?.raisonSociale ?? "ACLR Sàrl",
      marque: setting?.marque ?? "Make Your Com",
      adresse: setting?.adresse ?? undefined,
      codePostal: setting?.codePostal ?? undefined,
      ville: setting?.ville ?? undefined,
      pays: setting?.pays ?? "Suisse",
      iban: setting?.iban ?? undefined,
      bicSwift: setting?.bicSwift ?? undefined,
      nomBanque: setting?.nomBanque ?? undefined,
      ibanEUR: setting?.ibanEUR ?? undefined,
      bicSwiftEUR: setting?.bicSwiftEUR ?? undefined,
      numeroIDE: setting?.numeroIDE ?? undefined,
      numeroTVA: setting?.numeroTVA ?? undefined,
      emailContact: setting?.emailContact ?? undefined,
      siteWeb: setting?.siteWeb ?? undefined,
      logoPath: resolveLogoDataUrl(),
      bannerPath: banner?.dataUrl,
      bannerHeightPt: banner?.heightPt,
    },
    client: {
      raisonSociale: invoice.contract.prospect.raisonSociale,
      contactNom:
        [
          invoice.contract.prospect.contactPrenom,
          invoice.contract.prospect.contactNom,
        ]
          .filter(Boolean)
          .join(" ") || undefined,
      contactFonction: invoice.contract.prospect.contactFonction ?? undefined,
      email: invoice.contract.prospect.email ?? undefined,
      telephone: invoice.contract.prospect.telephone ?? undefined,
      adresse: invoice.contract.prospect.adresse ?? undefined,
      codePostal: invoice.contract.prospect.codePostal ?? undefined,
      ville: invoice.contract.prospect.ville ?? undefined,
      canton: invoice.contract.prospect.canton ?? undefined,
      pays: invoice.contract.prospect.pays ?? undefined,
      numeroIDE: invoice.contract.prospect.numeroIDE ?? undefined,
      numeroTVA: invoice.contract.prospect.numeroTVA ?? undefined,
    },
    lignes: invoice.lignes.map((l) => ({
      designation: l.designation,
      quantite: Number(l.quantite),
      prixUnitaire: Number(l.prixUnitaire),
      montantHT: Number(l.montantHT),
    })),
    sousTotal: Number(invoice.sousTotal),
    totalTVA: Number(invoice.totalTVA),
    total: Number(invoice.total),
    notesClient: invoice.notesClient ?? undefined,
    tvaActive: Number(invoice.totalTVA) > 0,
  };

  const invoicePdfBuffer = await renderToBuffer(<ClientInvoicePdf data={data} />);

  // CHF → attacher le QR-bill statique (template fixe) après la facture.
  const qrTemplatePath = join(
    process.cwd(),
    "public",
    "brand",
    "swiss-qr-bill-template.pdf",
  );
  let finalPdfBytes: Uint8Array;
  if (currency === "CHF" && existsSync(qrTemplatePath)) {
    try {
      const qrTemplateBytes = readFileSync(qrTemplatePath);
      const mainDoc = await PDFDocument.load(new Uint8Array(invoicePdfBuffer));
      const qrDoc = await PDFDocument.load(new Uint8Array(qrTemplateBytes));
      const qrPages = await mainDoc.copyPages(qrDoc, qrDoc.getPageIndices());
      qrPages.forEach((p, i) => mainDoc.insertPage(1 + i, p));
      finalPdfBytes = await mainDoc.save();
    } catch (err) {
      console.error("[QR-bill template merge failed, fallback to invoice only]", err);
      finalPdfBytes = new Uint8Array(invoicePdfBuffer);
    }
  } else {
    finalPdfBytes = new Uint8Array(invoicePdfBuffer);
  }

  return {
    bytes: finalPdfBytes,
    numero: invoice.numero,
    prospectId: invoice.contract.prospectId,
    assigneAId: invoice.contract.assigneAId,
    statut: invoice.statut,
  };
}
