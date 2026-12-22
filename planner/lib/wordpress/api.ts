/**
 * Appels à l'interface de WordPress (contrat, section 81).
 *
 * La clé ne part que vers le site relié : https seulement, adresse IP publique
 * vérifiée puis utilisée telle quelle, aucune redirection suivie. Aucun message
 * d'erreur ne contient la clé.
 */
import https from "node:https";
import { isIP } from "node:net";

import { ErreurMetier } from "@planner/lib/erreurs";
import { adresseVerifiee, lireAdresse, resoudreParDefaut } from "@planner/lib/medias/import-url";

export interface AccesWordpress {
  /** `https://exemple.ch` : l'interface est sous `/wp-json/`. */
  origine: string;
  utilisateur: string;
  cle: string;
}

export interface Requete {
  methode: "GET" | "POST" | "PUT";
  url: URL;
  enTetes: Record<string, string>;
  corps?: Buffer;
}
export interface Reponse {
  statut: number;
  lieu?: string;
  corps: string;
}
export type Transport = (requete: Requete) => Promise<Reponse>;

const REPONSE_MAX = 8 * 1024 * 1024;

export const transportReel: Transport = async ({ methode, url, enTetes, corps }) => {
  const adresse = await adresseVerifiee(lireAdresse(url.toString()), resoudreParDefaut).catch(() => {
    throw new ErreurWordpress("Le site est introuvable à cette adresse : vérifie l'adresse du site dans son canal.", 0, "ADRESSE");
  });
  const famille = isIP(adresse);
  return new Promise((resolve, reject) => {
    const requete = https.request(
      url,
      {
        method: methode,
        timeout: 45_000,
        headers: { Accept: "application/json", "User-Agent": "MYC-Planner/1.0", ...enTetes, ...(corps ? { "Content-Length": String(corps.length) } : {}) },
        lookup: (_hote, options, rappel) => {
          if (typeof options === "object" && options.all) {
            (rappel as (e: Error | null, a: { address: string; family: number }[]) => void)(null, [{ address: adresse, family: famille }]);
          } else {
            (rappel as (e: Error | null, a: string, f: number) => void)(null, adresse, famille);
          }
        },
      },
      (reponse) => {
        const morceaux: Buffer[] = [];
        let taille = 0;
        reponse.on("data", (m: Buffer) => {
          taille += m.length;
          if (taille > REPONSE_MAX) reponse.destroy(new Error("réponse trop longue"));
          else morceaux.push(m);
        });
        reponse.on("error", reject);
        reponse.on("end", () => resolve({ statut: reponse.statusCode ?? 0, lieu: reponse.headers.location, corps: Buffer.concat(morceaux).toString("utf8") }));
      },
    );
    requete.on("timeout", () => requete.destroy(new Error("délai dépassé")));
    requete.on("error", reject);
    requete.end(corps);
  });
};

/** Refus ou panne de WordPress. `acces` : la clé n'est plus acceptée. `passagere` : on peut réessayer. */
export class ErreurWordpress extends ErreurMetier {
  constructor(
    message: string,
    readonly statut: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ErreurWordpress";
  }
  get acces(): boolean {
    return this.statut === 401;
  }
  get passagere(): boolean {
    return this.statut === 0 || this.statut === 429 || this.statut >= 500;
  }
}

function phrase(statut: number, code: string): string {
  if (code === "rest_not_logged_in") return "Le site n'a pas reçu la clé : son hébergeur ou une extension de sécurité la bloque avant WordPress.";
  if (code === "application_passwords_disabled" || code === "application_passwords_disabled_for_user") return "Les mots de passe d'application sont désactivés sur ce site ou pour ce compte.";
  if (code === "invalid_username" || code === "invalid_email") return "WordPress ne connaît pas cet identifiant. Ce n'est pas le nom donné à la clé ni le nom affiché : c'est la ligne « Identifiant » dans Comptes, Profil. L'adresse e-mail du compte marche aussi.";
  if (code === "incorrect_password") return "L'identifiant existe, mais cette clé n'est pas la sienne : crée la clé en étant connecté avec ce compte, puis colle-la ici.";
  if (statut === 401) return "WordPress refuse cet identifiant ou cette clé. Vérifie l'identifiant, ou crée une nouvelle clé.";
  if (statut === 403) return "WordPress refuse cette action : le compte n'a pas le bon rôle (il faut « Éditeur »), ou une extension de sécurité la bloque.";
  if (statut === 404) return "WordPress ne répond pas à l'adresse attendue : son interface est peut-être fermée par une extension.";
  if (statut === 413) return "L'image est trop lourde pour ce site.";
  if (statut >= 300 && statut < 400) return "Le site renvoie vers une autre adresse : corrige l'adresse du site dans son canal.";
  if (statut === 0) return "Le site n'a pas répondu.";
  return `WordPress a répondu par une erreur (${statut}).`;
}

export async function appeler<T>(
  acces: AccesWordpress | { origine: string },
  chemin: string,
  options: { params?: Record<string, string>; json?: unknown; fichier?: { nom: string; mime: string; donnees: Buffer } } = {},
  transport: Transport = transportReel,
): Promise<T> {
  const url = new URL(`${acces.origine}/wp-json/${chemin}`);
  for (const [cle, valeur] of Object.entries(options.params ?? {})) url.searchParams.set(cle, valeur);
  const enTetes: Record<string, string> = {};
  if ("cle" in acces) enTetes.Authorization = `Basic ${Buffer.from(`${acces.utilisateur}:${acces.cle}`, "utf8").toString("base64")}`;
  let corps: Buffer | undefined;
  if (options.fichier) {
    corps = options.fichier.donnees;
    enTetes["Content-Type"] = options.fichier.mime;
    enTetes["Content-Disposition"] = `attachment; filename="${options.fichier.nom}"`;
  } else if (options.json !== undefined) {
    corps = Buffer.from(JSON.stringify(options.json), "utf8");
    enTetes["Content-Type"] = "application/json; charset=utf-8";
  }
  let reponse: Reponse;
  try {
    reponse = await transport({ methode: corps ? "POST" : "GET", url, enTetes, corps });
  } catch (erreur) {
    if (erreur instanceof ErreurMetier) throw erreur;
    throw new ErreurWordpress(phrase(0, ""), 0, "RESEAU");
  }
  let lu: unknown = null;
  try {
    lu = JSON.parse(reponse.corps.replace(/^\uFEFF/, ""));
  } catch {
    // Page HTML d'un pare-feu ou d'une panne.
  }
  if (reponse.statut < 200 || reponse.statut >= 300) {
    const code = typeof (lu as { code?: unknown } | null)?.code === "string" ? (lu as { code: string }).code : "";
    throw new ErreurWordpress(phrase(reponse.statut, code), reponse.statut, code);
  }
  if (lu === null) throw new ErreurWordpress("Le site a répondu par une page au lieu de ses données : une extension de sécurité bloque sans doute l'accès.", 502, "PAS_JSON");
  return lu as T;
}
