/**
 * Chiffrement et jetons.
 *
 * - `chiffrer` / `dechiffrer` : AES-256-GCM avec la clé `CLE_CHIFFREMENT`
 *   (32 octets, en base64 ou en hexadécimal). Sert aux jetons des canaux
 *   (`Canal.configChiffree`) et aux liens de partage (`LienPartage.tokenChiffre`).
 *   Format versionné : `v1:<iv>:<sceau>:<donnees>` (base64url), pour pouvoir
 *   changer d'algorithme ou de clé plus tard sans casser l'existant.
 * - `genererJeton` : 32 octets aléatoires en base64url (liens magiques, partage).
 * - `hacherJeton` : SHA-256 en hexadécimal ; seul ce hachage est stocké.
 *
 * La clé ne sort jamais de ce module et n'apparaît dans aucun message d'erreur.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const VERSION = "v1";
const ALGORITHME = "aes-256-gcm";
const TAILLE_IV = 12;
const TAILLE_SCEAU = 16;

/** Erreur de chiffrement : message français, sans aucune donnée sensible. */
export class ErreurChiffrement extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurChiffrement";
  }
}

function lireCle(): Buffer {
  const brute = process.env.PLANNER_CLE_CHIFFREMENT?.trim();
  if (!brute) {
    throw new ErreurChiffrement(
      "La clé de chiffrement est absente : renseigne CLE_CHIFFREMENT dans .env.local.",
    );
  }
  const cle = /^[0-9a-fA-F]{64}$/.test(brute)
    ? Buffer.from(brute, "hex")
    : Buffer.from(brute, "base64");
  if (cle.length !== 32) {
    throw new ErreurChiffrement(
      "La clé de chiffrement doit faire 32 octets (base64 ou hexadécimal).",
    );
  }
  return cle;
}

/** Chiffre un texte. Deux appels sur le même texte donnent deux résultats différents. */
export function chiffrer(texte: string): string {
  const cle = lireCle();
  const iv = randomBytes(TAILLE_IV);
  const chiffreur = createCipheriv(ALGORITHME, cle, iv);
  const donnees = Buffer.concat([chiffreur.update(texte, "utf8"), chiffreur.final()]);
  const sceau = chiffreur.getAuthTag();
  return [
    VERSION,
    iv.toString("base64url"),
    sceau.toString("base64url"),
    donnees.toString("base64url"),
  ].join(":");
}

/** Déchiffre une valeur produite par `chiffrer`. Lève `ErreurChiffrement` sinon. */
export function dechiffrer(valeur: string): string {
  const parties = valeur.split(":");
  if (parties.length !== 4 || parties[0] !== VERSION) {
    throw new ErreurChiffrement("Valeur chiffrée illisible : format ou version inconnus.");
  }
  const iv = Buffer.from(parties[1], "base64url");
  const sceau = Buffer.from(parties[2], "base64url");
  const donnees = Buffer.from(parties[3], "base64url");
  if (iv.length !== TAILLE_IV || sceau.length !== TAILLE_SCEAU) {
    throw new ErreurChiffrement("Valeur chiffrée illisible : format ou version inconnus.");
  }
  const cle = lireCle();
  try {
    const dechiffreur = createDecipheriv(ALGORITHME, cle, iv);
    dechiffreur.setAuthTag(sceau);
    return Buffer.concat([dechiffreur.update(donnees), dechiffreur.final()]).toString("utf8");
  } catch {
    throw new ErreurChiffrement(
      "Valeur chiffrée illisible : elle a été modifiée ou la clé a changé.",
    );
  }
}

/** Vrai si la valeur a la forme d'une valeur chiffrée par ce module. */
export function estChiffre(valeur: string | null | undefined): boolean {
  return typeof valeur === "string" && valeur.startsWith(`${VERSION}:`) && valeur.split(":").length === 4;
}

/** Jeton aléatoire : 32 octets en base64url (43 caractères, sûr dans une adresse). */
export function genererJeton(): string {
  return randomBytes(32).toString("base64url");
}

/** Hachage SHA-256 (hexadécimal) d'un jeton : c'est lui qu'on stocke et qu'on cherche. */
export function hacherJeton(jeton: string): string {
  return createHash("sha256").update(jeton, "utf8").digest("hex");
}
