/**
 * Rendu PDF d'un contrat (bon de commande + signatures + CGV), SANS auth.
 * Partagé par la route staff (/api/contrats/[id]/pdf) et la route portail
 * (/api/portal/contrats/[id]/pdf). Chaque appelant fait SON contrôle d'accès à
 * partir des métadonnées retournées (prospectId / assigneAId / signatureTokens).
 */
import { renderToBuffer } from "@react-pdf/renderer";

import { prisma } from "@/lib/db";
import { resolveBanner, resolveLogoDataUrl } from "@/lib/pdf/brand-assets";
import { ContractPdf, type ContractPdfData } from "@/lib/pdf/contract-template";

export interface RenderedContract {
  bytes: Uint8Array;
  numero: string;
  prospectId: string;
  assigneAId: string;
  signatureTokens: string[];
}

export async function renderContractById(
  id: string,
): Promise<RenderedContract | null> {
  const contract = await prisma.contract.findUnique({
    where: { id },
    include: {
      assigneA: { select: { id: true, name: true } },
      prospect: {
        select: {
          raisonSociale: true,
          contactPrenom: true,
          contactNom: true,
          adresse: true,
          codePostal: true,
          ville: true,
          pays: true,
          numeroIDE: true,
          numeroTVA: true,
        },
      },
      products: {
        select: {
          id: true,
          nom: true,
          description: true,
          prixOneShot: true,
          prixMensuel: true,
        },
      },
      signatures: {
        select: {
          lienSignature: true,
          nomClient: true,
          dateSignatureClient: true,
          ipClient: true,
          signatureClientDataUrl: true,
          signeParAclr: true,
          dateSignatureAclr: true,
          signatureAclrDataUrl: true,
          nomAclr: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!contract) return null;

  const setting = await prisma.setting.findFirst();
  const latestSignature = contract.signatures[0];
  const banner = resolveBanner();

  type Cible = "ONESHOT" | "RECURRENT" | "DEUX" | null;
  type LigneMeta = {
    productId: string;
    quantite?: number | null;
    prixOneShotOriginal?: number | null;
    prixMensuelOriginal?: number | null;
    offert?: boolean;
    offertCible?: Cible;
    remiseType?: "POURCENT" | "MONTANT" | null;
    remiseValeur?: number | null;
    remiseCible?: Cible;
    remiseDureeMois?: number | null;
  };
  const metaArr: LigneMeta[] = Array.isArray(contract.lignesMeta)
    ? (contract.lignesMeta as unknown as LigneMeta[])
    : [];
  const metaByProduct = new Map(metaArr.map((m) => [m.productId, m]));

  const effectivePart = (
    base: number,
    part: "ONESHOT" | "RECURRENT",
    m?: LigneMeta,
  ): number => {
    if (!m) return base;
    if (m.offert) {
      const c = m.offertCible ?? "DEUX";
      if (part === "ONESHOT" && c !== "RECURRENT") return 0;
      if (part === "RECURRENT" && c !== "ONESHOT") return 0;
      return base;
    }
    const r = m.remiseValeur ?? 0;
    if (m.remiseType && r > 0) {
      const c = m.remiseCible ?? "DEUX";
      const borne = (m.remiseDureeMois ?? 0) > 0;
      const applies =
        (part === "ONESHOT" && c !== "RECURRENT") ||
        (part === "RECURRENT" && c !== "ONESHOT" && !borne);
      if (!applies) return base;
      if (m.remiseType === "POURCENT") return base * Math.max(0, 1 - r / 100);
      return Math.max(0, base - r);
    }
    return base;
  };

  const devise = contract.devise ?? "CHF";
  const promoLabelOf = (
    m: LigneMeta | undefined,
    baseMens: number,
  ): string | null => {
    if (!m?.remiseType) return null;
    const n = m.remiseDureeMois ?? 0;
    const r = m.remiseValeur ?? 0;
    if (n <= 0 || r <= 0) return null;
    if ((m.remiseCible ?? "DEUX") === "ONESHOT") return null;
    const mois = n === 1 ? "le 1er mois" : `les ${n} premiers mois`;
    const red =
      m.remiseType === "POURCENT"
        ? baseMens * Math.min(1, r / 100)
        : Math.min(baseMens, r);
    if (red >= baseMens - 0.001)
      return n === 1 ? "1er mois offert" : `${n} premiers mois offerts`;
    const val =
      m.remiseType === "POURCENT"
        ? `${r} %`
        : `${r.toLocaleString("fr-CH", { maximumFractionDigits: 2 })} ${devise}`;
    return `−${val} / mois ${mois}`;
  };

  const data: ContractPdfData = {
    numero: contract.numero,
    devise: contract.devise ?? "CHF",
    dateSignature: contract.dateSignature,
    dateDebut: contract.dateDebut,
    dureeMois: contract.dureeMois,
    modalitePaiement: contract.modalitePaiement,
    note: contract.note,
    montantOneShot: Number(contract.montantOneShot),
    montantMensuel: Number(contract.montantMensuel),
    valeurAn1: Number(contract.valeurAn1),
    emetteur: {
      raisonSociale: setting?.raisonSociale ?? "ACLR Sàrl",
      adresse: setting?.adresse ?? undefined,
      codePostal: setting?.codePostal ?? undefined,
      ville: setting?.ville ?? undefined,
      pays: setting?.pays ?? "Suisse",
      numeroIDE: setting?.numeroIDE ?? undefined,
      numeroTVA: setting?.numeroTVA ?? undefined,
      logoPath: resolveLogoDataUrl(),
      bannerPath: banner?.dataUrl,
      bannerHeightPt: banner?.heightPt,
    },
    client: {
      raisonSociale: contract.prospect.raisonSociale,
      contactNom:
        [contract.prospect.contactPrenom, contract.prospect.contactNom]
          .filter(Boolean)
          .join(" ") || undefined,
      adresse: contract.prospect.adresse ?? undefined,
      codePostal: contract.prospect.codePostal ?? undefined,
      ville: contract.prospect.ville ?? undefined,
      pays: contract.prospect.pays ?? undefined,
      numeroIDE: contract.prospect.numeroIDE ?? undefined,
      numeroTVA: contract.prospect.numeroTVA ?? undefined,
    },
    produits: contract.products.map((p) => {
      const meta = metaByProduct.get(p.id);
      const prodOne = p.prixOneShot != null ? Number(p.prixOneShot) : null;
      const prodMens = p.prixMensuel != null ? Number(p.prixMensuel) : null;
      const baseOne = meta?.prixOneShotOriginal ?? prodOne;
      const baseMens = meta?.prixMensuelOriginal ?? prodMens;
      return {
        nom: p.nom,
        description: p.description,
        quantite: meta?.quantite ?? 1,
        prixOneShot: baseOne,
        prixMensuel: baseMens,
        prixOneShotEff: effectivePart(baseOne ?? 0, "ONESHOT", meta),
        prixMensuelEff: effectivePart(baseMens ?? 0, "RECURRENT", meta),
        offert: meta?.offert ?? false,
        remiseType: meta?.remiseType ?? null,
        remiseValeur: meta?.remiseValeur ?? null,
        promo: promoLabelOf(meta, baseMens ?? 0),
      };
    }),
    signature: latestSignature
      ? {
          nomClient: latestSignature.nomClient,
          dateSignatureClient: latestSignature.dateSignatureClient,
          ipClient: latestSignature.ipClient,
          signatureClientDataUrl: latestSignature.signatureClientDataUrl,
          signeParAclr: latestSignature.signeParAclr,
          dateSignatureAclr: latestSignature.dateSignatureAclr,
          signatureAclrDataUrl: latestSignature.signatureAclrDataUrl,
          nomAclr: latestSignature.nomAclr,
        }
      : undefined,
  };

  const buffer = await renderToBuffer(<ContractPdf data={data} />);

  return {
    bytes: new Uint8Array(buffer),
    numero: contract.numero,
    prospectId: contract.prospectId,
    assigneAId: contract.assigneAId,
    signatureTokens: contract.signatures
      .map((s) => s.lienSignature)
      .filter((t): t is string => !!t),
  };
}
