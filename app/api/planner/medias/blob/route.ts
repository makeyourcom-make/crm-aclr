/**
 * Jeton d'envoi direct du navigateur vers Vercel Blob (STORAGE_MODE=blob).
 *
 * Le navigateur (`upload` de @vercel/blob/client) appelle cette route pour
 * obtenir un jeton limité à un chemin, un type et un poids ; il envoie ensuite
 * le fichier directement au stockage, sans passer par ce serveur. La session
 * et l'accès au client sont vérifiés ici (lib/medias/blob.ts), avant de
 * remettre le jeton.
 *
 * La ligne du média est créée ensuite par l'action `confirmerEnvoiBlobAction`,
 * appelée par le navigateur à la fin de l'envoi : elle interroge elle-même le
 * stockage. On ne s'appuie pas sur le rappel « envoi terminé » de Vercel,
 * qui arrive sans session (le proxy le renverrait vers la connexion) et
 * n'existe pas en local.
 */
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

import { ErreurMetier, messageErreur } from "@planner/lib/erreurs";
import { autoriserEnvoiBlob } from "@planner/lib/medias/blob";
import { acteurPourEcriture } from "@planner/lib/session";
import { modeStockage } from "@planner/lib/stockage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(requete: Request): Promise<Response> {
  if (modeStockage() !== "blob") {
    return Response.json({ error: "L'envoi direct n'est pas activé sur ce serveur." }, { status: 400 });
  }

  let corps: HandleUploadBody;
  try {
    corps = (await requete.json()) as HandleUploadBody;
  } catch {
    return Response.json({ error: "L'envoi n'a pas pu être préparé. Recharge la page, puis réessaie." }, { status: 400 });
  }
  // Seule la demande de jeton est servie ici.
  if (corps?.type !== "blob.generate-client-token") {
    return Response.json({ error: "Demande non prise en charge." }, { status: 400 });
  }

  try {
    const reponse = await handleUpload({
      body: corps,
      request: requete,
      token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN,
      onBeforeGenerateToken: async (chemin, chargeClient) =>
        autoriserEnvoiBlob(await acteurPourEcriture(), chemin, chargeClient),
    });
    return Response.json(reponse);
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[medias/blob]", (erreur as Error).name);
    // Le SDK du navigateur affiche le champ `error` : message français, sans détail technique.
    return Response.json({ error: messageErreur(erreur) }, { status: 400 });
  }
}
