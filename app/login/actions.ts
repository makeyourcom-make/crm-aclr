"use server";

/**
 * Server Action de connexion.
 *
 * Pattern Auth.js v5 :
 *   - On valide avec Zod côté serveur
 *   - On appelle signIn('credentials', { ..., redirectTo: '/' })
 *   - NextAuth lève une "redirect error" en cas de succès → on la relance
 *     pour que Next.js fasse sa redirection
 *   - Les AuthError sont capturés et convertis en message utilisateur FR
 */
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";

import { signIn } from "@/auth";
import { compteCrmExiste, fermerSessionProduction, ouvrirSessionProduction } from "@/lib/production/connexion";
import { LoginSchema } from "@/lib/schemas/auth";
import { verifierMotDePasse } from "@planner/lib/auth/connexion";
import { cheminApresConnexion, cheminInterne } from "@planner/lib/comptes/suite";

export interface LoginActionState {
  ok: boolean;
  error?: string;
  fieldErrors?: {
    email?: string;
    password?: string;
  };
}

export async function loginAction(
  _previousState: LoginActionState | undefined,
  formData: FormData,
): Promise<LoginActionState> {
  // 1. Validation Zod côté serveur (le client peut être bypassé)
  const parsed = LoginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    totp: formData.get("totp") ?? undefined,
  });

  if (!parsed.success) {
    const fieldErrors: LoginActionState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path[0];
      if (path === "email") fieldErrors.email = issue.message;
      if (path === "password") fieldErrors.password = issue.message;
    }
    return { ok: false, error: "Formulaire invalide.", fieldErrors };
  }

  // Page demandée avant la connexion, si elle est interne (sinon l'accueil).
  const suite = cheminInterne(formData.get("suite"));

  // 2. Pas de compte CRM à cette adresse : c'est peut-être un compte de
  //    production (ex-Planner), avec le mot de passe qu'il a déjà.
  if (!(await compteCrmExiste(parsed.data.email))) {
    const resultat = await verifierMotDePasse(parsed.data.email, parsed.data.password);
    if (!resultat.ok) {
      return {
        ok: false,
        error:
          resultat.motif === "bloque"
            ? "Trop d'essais avec un mauvais mot de passe : ce compte est bloqué pendant 15 minutes."
            : "Email ou mot de passe incorrect.",
      };
    }
    await ouvrirSessionProduction(resultat.compte);
    redirect(cheminApresConnexion(resultat.compte.role, suite));
  }

  // 3. Tentative de connexion au CRM
  try {
    await fermerSessionProduction();
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      totp: parsed.data.totp ?? "",
      redirectTo: suite ?? "/",
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof AuthError) {
      switch (error.type) {
        case "CredentialsSignin":
          return {
            ok: false,
            error: "Email ou mot de passe incorrect.",
          };
        default:
          return {
            ok: false,
            error: "Une erreur est survenue. Réessaie dans quelques secondes.",
          };
      }
    }
    // En cas de succès, NextAuth throw une redirect-error. On la relance
    // telle quelle pour que Next.js exécute la redirection vers `/`.
    throw error;
  }
}
