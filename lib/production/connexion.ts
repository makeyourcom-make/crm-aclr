/**
 * Ouvrir et fermer la session « Production seule » (voir jeton-session.ts).
 *
 * Les mots de passe et les liens sont vérifiés par le code de l'ex-Planner,
 * avec ses propres blocages : mêmes identifiants qu'avant, rien à recréer.
 */
import "server-only";

import { CredentialsSignin } from "next-auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { signIn as signInCrm } from "@/auth";
import { prisma } from "@/lib/db";
import { verifierMotDePasse, type CompteConnecte } from "@planner/lib/auth/connexion";
import { consommerJeton } from "@planner/lib/auth/jetons";

import {
  COOKIE_PRODUCTION,
  COOKIES_CRM,
  fabriquerJetonProduction,
  lireJetonProduction,
  OPTIONS_COOKIE_PRODUCTION,
} from "./jeton-session";

/** Une adresse connue du CRM (même désactivée) ne passe que par la connexion du CRM : son 2FA et ses blocages. */
export async function compteCrmExiste(email: string): Promise<boolean> {
  const n = await prisma.user.count({ where: { email: { equals: email.trim(), mode: "insensitive" } } });
  return n > 0;
}

export async function ouvrirSessionProduction(compte: Pick<CompteConnecte, "id" | "role">): Promise<void> {
  const temoins = await cookies();
  temoins.set(COOKIE_PRODUCTION, await fabriquerJetonProduction(compte.id, compte.role), OPTIONS_COOKIE_PRODUCTION);
  // Une seule session à la fois dans un navigateur.
  for (const nom of COOKIES_CRM) {
    if (temoins.has(nom)) temoins.set(nom, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure: nom.startsWith("__Secure-") });
  }
}

/** Ferme la session de production ; rend le rôle qu'elle portait, ou null. */
export async function fermerSessionProduction(): Promise<string | null> {
  const temoins = await cookies();
  const jeton = temoins.get(COOKIE_PRODUCTION)?.value;
  if (jeton === undefined) return null;
  temoins.set(COOKIE_PRODUCTION, "", { ...OPTIONS_COOKIE_PRODUCTION, maxAge: 0 });
  return (await lireJetonProduction(jeton))?.role ?? null;
}

export async function compteDeLaSessionProduction(): Promise<string | null> {
  return (await lireJetonProduction((await cookies()).get(COOKIE_PRODUCTION)?.value))?.id ?? null;
}

class Refus extends CredentialsSignin {
  constructor(code: "bloque" | "lien" | "credentials") {
    super();
    this.code = code;
  }
}

/**
 * Remplace le `signIn` de l'ex-Planner pour ses pages /connexion recopiées :
 * mêmes noms, mêmes erreurs, même redirection en cas de succès.
 */
export async function signIn(
  moyen: "motdepasse" | "lien",
  saisie: { email?: string; motDePasse?: string; jeton?: string; redirectTo: string },
): Promise<void> {
  if (moyen === "lien") {
    const compte = await consommerJeton(saisie.jeton ?? "");
    if (!compte) throw new Refus("lien");
    await ouvrirSessionProduction(compte);
    redirect(saisie.redirectTo);
  }
  const email = saisie.email ?? "";
  const motDePasse = saisie.motDePasse ?? "";
  if (await compteCrmExiste(email)) {
    await fermerSessionProduction();
    await signInCrm("credentials", { email, password: motDePasse, totp: "", redirectTo: saisie.redirectTo });
    return;
  }
  const resultat = await verifierMotDePasse(email, motDePasse);
  if (!resultat.ok) throw new Refus(resultat.motif === "bloque" ? "bloque" : "credentials");
  await ouvrirSessionProduction(resultat.compte);
  redirect(saisie.redirectTo);
}
