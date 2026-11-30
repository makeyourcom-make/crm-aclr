import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
async function main() {
  const xenia = await prisma.prospect.findMany({
    where: { raisonSociale: { contains: "Xenia", mode: "insensitive" } },
    select: { id: true, raisonSociale: true, ville: true, pays: true, email: true, assigneA: { select: { name: true } }, mergedIntoId: true },
  });
  console.log("XENIA:", JSON.stringify(xenia, null, 2));

  const refac = await prisma.contract.findFirst({
    where: { numero: { contains: "REFAC" } },
    select: { id: true, numero: true, statut: true, modalitePaiement: true, dureeMois: true, reconductible: true, reconductionAuto: true,
      montantOneShot: true, montantMensuel: true, valeurAn1: true, dateSignature: true, dateDebut: true, devise: true,
      lignesMeta: true, prospect: { select: { raisonSociale: true } }, assigneA: { select: { id: true, name: true } },
      products: { select: { id: true, nom: true, prixMensuel: true, categorie: true } } },
  });
  console.log("\nREFAC modèle:", JSON.stringify(refac, null, 2));
}
main().finally(() => prisma.$disconnect());
