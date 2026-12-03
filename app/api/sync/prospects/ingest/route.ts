/**
 * POST /api/sync/prospects/ingest
 *
 * Reçoit un lot de lignes du master (BASE_PROSPECTS) et les fusionne dans le
 * CRM. Authentifié par l'en-tête `x-sync-key` (= SYNC_API_KEY).
 *
 * Règles d'autorité (cf. lib/sync/prospect-sync) :
 *  - Fiche existante (liée par masterId, ou rattachée par nom) : on met à jour
 *    UNIQUEMENT les champs scrapés (master). Les champs commerciaux du CRM ne
 *    sont jamais écrasés ; les contacts ne sont remplis que s'ils sont vides.
 *  - Fiche nouvelle : on crée tout depuis le master.
 *
 * Réponse : { ok, created, updated, linked }.
 */
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import {
  masterContactFields,
  masterCoordFields,
  masterScrapedFields,
  mapStatutFromMaster,
  normalizeName,
  type MasterRow,
} from "@/lib/sync/prospect-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const key = process.env.SYNC_API_KEY;
  if (!key) return false;
  const got = req.headers.get("x-sync-key") ?? "";
  const a = Buffer.from(got);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request): Promise<NextResponse> {
  if (!authorized(req)) {
    await audit("sync.auth_fail", { metadata: { route: "ingest" } });
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { rows?: MasterRow[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON invalide" }, { status: 400 });
  }
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0) return NextResponse.json({ ok: true, created: 0, updated: 0, linked: 0 });
  if (rows.length > 2000) {
    return NextResponse.json({ ok: false, error: "Lot trop grand (max 2000)" }, { status: 400 });
  }

  const now = new Date();

  // Les nouvelles entreprises arrivant par la synchro NE SONT PLUS auto-attribuées :
  // elles restent dans le pool « non attribué ». L'attribution se fait ensuite
  // DÉLIBÉRÉMENT par territoire (rayon géographique autour de St-Gingolph, cf. le
  // découpage des portefeuilles ~335/commerciale).
  //
  // Avant, elles étaient collées à « la première commerciale active » : après le
  // départ de Sophie, ça déversait tout le pays (Zurich, Tessin…) sur Lou-Anne,
  // qui se retrouvait avec des centaines de fiches hors zone. (Les fiches
  // existantes gardent de toute façon leur attribution — on ne touche qu'aux
  // créations.)
  const defaultAssigneeId: string | null = null;

  const masterIds = rows.map((r) => r.masterId).filter((n) => Number.isInteger(n));
  const nameNorms = [...new Set(rows.map((r) => normalizeName(r.nom)).filter(Boolean))];

  // Fiches déjà liées (par masterId) + fiches CRM non liées matchables (par nom).
  // Les coordonnées sont sélectionnées pour appliquer le fill-if-empty : on ne
  // réécrit un champ depuis le master QUE s'il est vide côté CRM.
  const COORD_SELECT = {
    adresse: true,
    codePostal: true,
    ville: true,
    canton: true,
    pays: true,
    siteWeb: true,
  } as const;
  const [linkedExisting, unlinkedByName] = await Promise.all([
    prisma.prospect.findMany({
      where: { masterId: { in: masterIds } },
      select: { id: true, masterId: true, ...COORD_SELECT },
    }),
    prisma.prospect.findMany({
      where: { masterId: null, nameNorm: { in: nameNorms } },
      select: {
        id: true,
        nameNorm: true,
        telephone: true,
        telephoneMobile: true,
        email: true,
        contactNom: true,
        ...COORD_SELECT,
      },
    }),
  ]);

  const byMasterId = new Map(linkedExisting.map((p) => [p.masterId!, p]));
  const byName = new Map<string, (typeof unlinkedByName)[number]>();
  for (const p of unlinkedByName) if (p.nameNorm && !byName.has(p.nameNorm)) byName.set(p.nameNorm, p);

  const claimed = new Set<string>(); // ids CRM déjà revendiqués dans ce lot
  const toCreate: object[] = [];
  const updateOps: ReturnType<typeof prisma.prospect.update>[] = [];
  let created = 0,
    updated = 0,
    linked = 0;

  for (const row of rows) {
    if (!Number.isInteger(row.masterId) || !row.nom) continue;
    const nn = normalizeName(row.nom);
    const scraped = masterScrapedFields(row);
    const coord = masterCoordFields(row);
    const contact = masterContactFields(row);
    // Coordonnées : remplies depuis le master UNIQUEMENT si vides côté CRM
    // (le CRM/portail fait autorité une fois renseigné).
    const fillCoord = (ex: {
      adresse: string | null;
      codePostal: string | null;
      ville: string | null;
      canton: string | null;
      pays: string;
      siteWeb: string | null;
    }) => ({
      adresse: ex.adresse ?? coord.adresse,
      codePostal: ex.codePostal ?? coord.codePostal,
      ville: ex.ville ?? coord.ville,
      canton: ex.canton ?? coord.canton,
      pays: ex.pays ?? coord.pays,
      siteWeb: ex.siteWeb ?? coord.siteWeb,
    });

    const existingLinked = byMasterId.get(row.masterId);
    if (existingLinked) {
      // Déjà liée : scrapés rafraîchis, coordonnées remplies si vides seulement.
      updateOps.push(
        prisma.prospect.update({
          where: { id: existingLinked.id },
          data: {
            ...scraped,
            ...fillCoord(existingLinked),
            nameNorm: nn,
            masterSyncedAt: now,
          },
        }),
      );
      updated++;
      continue;
    }

    const candidate = byName.get(nn);
    if (candidate && !claimed.has(candidate.id)) {
      // Rattachement d'une fiche CRM existante : on lie, scrapés rafraîchis,
      // coordonnées + contacts remplis seulement s'ils sont vides côté CRM.
      claimed.add(candidate.id);
      updateOps.push(
        prisma.prospect.update({
          where: { id: candidate.id },
          data: {
            masterId: row.masterId,
            nameNorm: nn,
            masterSyncedAt: now,
            ...scraped,
            ...fillCoord(candidate),
            telephone: candidate.telephone ?? contact.telephone,
            telephoneMobile: candidate.telephoneMobile ?? contact.telephoneMobile,
            email: candidate.email ?? contact.email,
            contactNom: candidate.contactNom ?? contact.contactNom,
          },
        }),
      );
      linked++;
      continue;
    }

    // Nouvelle fiche : tout initialisé depuis le master.
    toCreate.push({
      masterId: row.masterId,
      nameNorm: nn,
      masterSyncedAt: now,
      raisonSociale: row.nom.trim().slice(0, 255),
      statut: mapStatutFromMaster(row.statutMaster),
      source: "FICHIER_IMPORT",
      ...(defaultAssigneeId ? { assigneAId: defaultAssigneeId } : {}),
      ...scraped,
      ...coord,
      ...contact,
    });
    created++;
  }

  // Exécution : créations en masse + mises à jour transactionnelles.
  if (toCreate.length > 0) {
    await prisma.prospect.createMany({ data: toCreate as never, skipDuplicates: true });
  }
  // Les updates par tranches pour éviter une transaction géante.
  for (let i = 0; i < updateOps.length; i += 200) {
    await prisma.$transaction(updateOps.slice(i, i + 200));
  }

  // Recale masterSyncedAt = updatedAt pour TOUTES les fiches du lot : ainsi
  // `updatedAt > masterSyncedAt` est faux juste après l'ingest (pas de
  // ré-export parasite), et ne devient vrai qu'à la prochaine modif humaine.
  const ingestedIds = masterIds.filter((n) => Number.isInteger(n));
  if (ingestedIds.length > 0) {
    await prisma.$executeRawUnsafe(
      `UPDATE prospects SET "masterSyncedAt" = "updatedAt" WHERE "masterId" IN (${ingestedIds.join(",")})`,
    );
  }

  return NextResponse.json({ ok: true, created, updated, linked });
}
