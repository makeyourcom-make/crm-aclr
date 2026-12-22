/**
 * Relier un site WordPress (contrat, section 81) : la clé est essayée avant
 * d'être gardée, chiffrée, dans `Canal.configChiffree`. Rien n'est écrit sur le
 * site pendant un test.
 *
 * Réservé à l'équipe, avec le droit d'écrire chez le client.
 */
import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estEquipe, exigerAccesMarque, type Acteur } from "@planner/lib/permissions";
import { lireConfigSite, modifierConfigSite, type ConfigSite } from "@planner/lib/site/config";
import { appeler, ErreurWordpress, transportReel, type AccesWordpress, type Transport } from "@planner/lib/wordpress/api";
import { cleApplication, WORDPRESS_NON_RELIE, type Arrivee, type EtatWordpress } from "@planner/lib/wordpress/regles";

export function etatWordpress(configChiffree: string | null | undefined): EtatWordpress {
  const w = lireConfigSite(configChiffree).wordpress;
  if (!w) return WORDPRESS_NON_RELIE;
  return { etat: w.aRefaire ? "A_REFAIRE" : "RELIE", origine: w.origine, utilisateur: w.utilisateur, compte: w.compte, arrivee: w.arrivee, verifieLe: w.verifieLe };
}

export async function exigerSite(acteur: Acteur, canalId: string) {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Cette action est réservée à l'équipe.");
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: { id: true, marqueId: true, reseau: true, libelle: true, urlPublique: true, configChiffree: true } });
  if (!canal || canal.reseau !== "SITE_WEB") throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  return { canal, userId: acteur.type === "utilisateur" ? acteur.id : undefined };
}

const DROITS = ["edit_posts", "publish_posts", "edit_published_posts", "upload_files"] as const;

/** Essaie la clé et rend le nom du compte. Lève une phrase claire si elle ne permet pas de publier. */
export async function essayerAcces(acces: AccesWordpress, transport: Transport = transportReel): Promise<{ compte: string }> {
  const racine = await appeler<{ namespaces?: string[] }>({ origine: acces.origine }, "", {}, transport);
  if (!racine.namespaces?.includes("wp/v2")) throw new ErreurMetier("Ce site ne présente pas l'interface de WordPress.");
  const moi = await appeler<{ name?: string; capabilities?: Record<string, boolean> }>(acces, "wp/v2/users/me", { params: { context: "edit" } }, transport);
  if (!DROITS.every((d) => moi.capabilities?.[d] === true)) {
    throw new ErreurMetier("La clé marche, mais ce compte n'a pas le droit de publier des articles et des images. Donne-lui le rôle « Éditeur » dans WordPress.");
  }
  return { compte: (moi.name ?? "").trim().slice(0, 120) || acces.utilisateur };
}

export async function relierWordpress(
  acteur: Acteur,
  canalId: string,
  saisie: { utilisateur: string; cle: string; arrivee: Arrivee },
  maintenant: Date = new Date(),
  transport: Transport = transportReel,
): Promise<EtatWordpress> {
  const { canal, userId } = await exigerSite(acteur, canalId);
  const cle = cleApplication(saisie.cle);
  if (!cle) throw new ErreurMetier("Ce n'est pas un mot de passe d'application : il fait 24 lettres et chiffres. N'écris jamais ici le mot de passe habituel du compte.");
  const utilisateur = saisie.utilisateur.trim();
  if (!utilisateur || utilisateur.includes(":")) throw new ErreurMetier("Écris l'identifiant du compte WordPress.");
  let origine: string;
  try {
    origine = new URL(canal.urlPublique ?? "").origin;
  } catch {
    throw new ErreurMetier("Ce site n'a pas d'adresse : ajoute-la dans le canal, puis recommence.");
  }
  if (!origine.startsWith("https://")) throw new ErreurMetier("L'adresse du site doit commencer par https://. Corrige-la dans le canal, puis recommence.");
  const { compte } = await essayerAcces({ origine, utilisateur, cle }, transport);
  const quand = maintenant.toISOString();
  const config = await modifierConfigSite(canal.id, (c) => ({ ...c, wordpress: { origine, utilisateur, cle, compte, arrivee: saisie.arrivee, connecteLe: quand, verifieLe: quand } }));
  if (!config?.wordpress) throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await audit("canal.wordpress_relie", { userId, entite: "Canal", entiteId: canal.id, metadata: { marqueId: canal.marqueId, origine } });
  return { etat: "RELIE", origine, utilisateur, compte, arrivee: saisie.arrivee, verifieLe: quand };
}

type Wordpress = NonNullable<ConfigSite["wordpress"]>;
const changer = (canalId: string, changement: Partial<Wordpress>) =>
  modifierConfigSite(canalId, (c) => (c.wordpress ? { ...c, wordpress: { ...c.wordpress, ...changement } } : c));

/** Note que la clé n'est plus acceptée : l'écran demande de la refaire. */
export async function noterAccesPerdu(canalId: string): Promise<void> {
  await changer(canalId, { aRefaire: true });
}

/** « Tester la connexion » avec la clé déjà gardée. */
export async function testerWordpress(acteur: Acteur, canalId: string, maintenant: Date = new Date(), transport: Transport = transportReel): Promise<void> {
  const { canal } = await exigerSite(acteur, canalId);
  const w = lireConfigSite(canal.configChiffree).wordpress;
  if (!w) throw new ErreurMetier("Ce site n'est pas encore connecté.");
  try {
    const { compte } = await essayerAcces(w, transport);
    await changer(canal.id, { compte, verifieLe: maintenant.toISOString(), aRefaire: undefined });
  } catch (erreur) {
    // Une panne du site ne remet pas la clé en cause ; un refus ou un rôle retiré, si.
    if (!(erreur instanceof ErreurWordpress && erreur.passagere)) await noterAccesPerdu(canal.id);
    throw erreur;
  }
}

export async function choisirArrivee(acteur: Acteur, canalId: string, arrivee: Arrivee): Promise<void> {
  const { canal, userId } = await exigerSite(acteur, canalId);
  const config = await changer(canal.id, { arrivee });
  if (!config?.wordpress) throw new ErreurMetier("Ce site n'est pas encore connecté.");
  await audit("canal.wordpress_arrivee", { userId, entite: "Canal", entiteId: canal.id, metadata: { arrivee } });
}

/** Oublie la clé. Les articles déjà sur le site y restent. */
export async function delierWordpress(acteur: Acteur, canalId: string): Promise<void> {
  const { canal, userId } = await exigerSite(acteur, canalId);
  await modifierConfigSite(canal.id, (c) => ({ ...c, wordpress: undefined }));
  await audit("canal.wordpress_delie", { userId, entite: "Canal", entiteId: canal.id, metadata: { marqueId: canal.marqueId } });
}
