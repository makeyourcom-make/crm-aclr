/**
 * Jeton d'envoi DIRECT navigateur -> Vercel Blob pour les pièces jointes de
 * « Mes demandes » (espace client).
 *
 * Hors middleware staff (préfixe /api/portal, voir proxy.ts) : la session
 * CLIENT est vérifiée ici, dans `onBeforeGenerateToken`. Un client ne peut
 * déposer que sous `client-demandes/<son prospectId>/`. L'aperçu admin
 * (« Voir son espace ») ne peut rien déposer. Le rappel de fin d'envoi de
 * Vercel n'a pas de cookie : il est authentifié par handleUpload lui-même.
 */
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

import { getPortalClient } from "@/lib/portal-session";

const TYPES_PIECES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "video/mp4",
  "video/quicktime",
];

export async function POST(request: Request): Promise<NextResponse> {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const client = await getPortalClient();
        if (!client) throw new Error("Session expirée : reconnectez-vous.");
        if (client.preview) throw new Error("Mode aperçu admin : envoi désactivé.");
        if (!pathname.startsWith(`client-demandes/${client.prospectId}/`) || pathname.includes("..")) {
          throw new Error("Chemin d'envoi non autorisé.");
        }
        return {
          allowedContentTypes: TYPES_PIECES,
          maximumSizeInBytes: 25 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ clientAccountId: client.id }),
        };
      },
      onUploadCompleted: async () => {
        // L'URL est enregistrée par creerDemandeAction juste après.
      },
    });
    return NextResponse.json(jsonResponse);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erreur d'envoi." },
      { status: 400 },
    );
  }
}
