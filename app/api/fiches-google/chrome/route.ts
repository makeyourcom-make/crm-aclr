/**
 * Extension Chrome des fiches Google (contrat, section 35) : travail à faire, accord
 * avant l'envoi, résultat, liste des établissements. Protégée par la clé créée dans
 * « Connexions » ; chaque appel vaut signe de vie.
 */
import { z } from "zod";

import { cleDepuisEnTete } from "@planner/lib/connecteur/cle";
import { accorderReponseAvis, rangerAvis, rendreReponseAvis, SchemaAvisLus, SchemaReponseAvis } from "@planner/lib/fiches-google/avis";
import { mettreEnPause, ouvrirParCle, rangerEtablissements, SchemaEtablissement } from "@planner/lib/fiches-google/chrome";
import {
  accorderModification,
  rangerProfil,
  rendreModification,
  SchemaAccordProfil,
  SchemaModifRendue,
  SchemaProfilRendu,
} from "@planner/lib/fiches-google/profil";
import { accorderEnvoi, prendreTravailChrome, rendreResultatChrome, SchemaResultatChrome } from "@planner/lib/fiches-google/envoi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Saisie = z.discriminatedUnion("action", [
  z.object({ action: z.literal("travail"), /** La liste vient d'échouer : ne pas la redemander tout de suite. */ sansListe: z.boolean().optional(), /** Absente avant la 1.1 : pas d'avis. */ avis: z.boolean().optional(), /** Absente avant la 1.2 : pas de fiche à lire ni à modifier. */ profil: z.boolean().optional() }),
  z.object({ action: z.literal("accord"), id: z.string().min(3).max(120) }),
  z.object({ action: z.literal("resultat"), resultat: SchemaResultatChrome }),
  z.object({ action: z.literal("fiches"), fiches: z.array(SchemaEtablissement).max(500) }),
  z.object({ action: z.literal("pause"), message: z.string().trim().min(1).max(600) }),
  // Avis des fiches (section 61).
  z.object({ action: z.literal("avis_lus"), lecture: SchemaAvisLus }),
  z.object({ action: z.literal("accord_avis"), id: z.string().min(3).max(60) }),
  z.object({ action: z.literal("avis_repondu"), resultat: SchemaReponseAvis }),
  // Fiche elle-même : lecture et modifications (section 67).
  z.object({ action: z.literal("profil_lu"), lecture: SchemaProfilRendu }),
  z.object({ action: z.literal("accord_profil"), modif: SchemaAccordProfil }),
  z.object({ action: z.literal("profil_modifie"), resultat: SchemaModifRendue }),
]);

export async function POST(requete: Request) {
  try {
    const extension = await ouvrirParCle(cleDepuisEnTete(requete.headers.get("authorization")));
    if (!extension) return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403 });
    const lu = Saisie.safeParse(await requete.json().catch(() => null));
    if (!lu.success) return Response.json({ ok: false, erreur: "Demande illisible." }, { status: 400 });

    switch (lu.data.action) {
      case "travail":
        return Response.json({ ok: true, pause: extension.pause, travail: extension.pause ? null : await prendreTravailChrome(new Date(), undefined, lu.data.sansListe, lu.data.avis === true, lu.data.profil === true) });
      case "accord":
        return Response.json({ ok: true, accord: !extension.pause && (await accorderEnvoi(lu.data.id)) });
      case "resultat":
        if (lu.data.resultat.issue === "intervention") await mettreEnPause(lu.data.resultat.message || "Google demande une vérification.");
        return Response.json({ ok: true, enregistre: await rendreResultatChrome(lu.data.resultat) });
      case "fiches":
        await rangerEtablissements(lu.data.fiches);
        return Response.json({ ok: true });
      case "avis_lus":
        return Response.json({ ok: true, nouveaux: await rangerAvis(lu.data.lecture) });
      case "accord_avis":
        return Response.json({ ok: true, accord: !extension.pause && (await accorderReponseAvis(lu.data.id)) });
      case "avis_repondu":
        return Response.json({ ok: true, enregistre: await rendreReponseAvis(lu.data.resultat) });
      case "profil_lu":
        return Response.json({ ok: true, enregistre: await rangerProfil(lu.data.lecture) });
      case "accord_profil":
        return Response.json({ ok: true, accord: !extension.pause && (await accorderModification(lu.data.modif)) });
      case "profil_modifie":
        return Response.json({ ok: true, enregistre: await rendreModification(lu.data.resultat) });
      case "pause":
        await mettreEnPause(lu.data.message);
        return Response.json({ ok: true });
    }
  } catch (erreur) {
    console.error("[fiches-google/chrome] demande impossible", erreur);
    return Response.json({ ok: false, erreur: "La demande n'a pas pu être traitée." }, { status: 500 });
  }
}
