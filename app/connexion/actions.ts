"use server";

/**
 * Actions de la connexion.
 *
 *  - `seConnecter`               équipe : e-mail et mot de passe ;
 *  - `demanderLien`              contact client : recevoir un lien par e-mail ;
 *  - `entrerParLien`             clic sur « Se connecter » de la page du lien ;
 *  - `choisirMotDePasseEtEntrer` membre de l'équipe invité : mot de passe, puis session.
 *
 * Fines enveloppes : validation zod, puis lib/comptes et NextAuth (dont la
 * logique vit dans lib/auth/). En cas de succès, NextAuth lève une « erreur de
 * redirection » qu'il faut relancer telle quelle.
 *
 * Ces actions sont publiques par nature (personne n'est encore connecté) :
 * elles ne font rien d'autre que vérifier un mot de passe ou un lien.
 */
import { AuthError } from "next-auth";
import { after } from "next/server";

import { signIn } from "@planner/auth-crm";
import { SchemaConnexion, SchemaJeton } from "@planner/lib/auth/schemas";
import {
  apercuJeton,
  cheminApresConnexion,
  cheminInterne,
  choisirMotDePasse,
  demanderLienConnexion,
} from "@planner/lib/comptes";
import { SchemaEmail, SchemaMotDePasse } from "@planner/lib/comptes/regles";
import { ACCUEIL_EQUIPE } from "@planner/lib/constants";
import { ErreurMetier } from "@planner/lib/erreurs";

function texte(formulaire: FormData, champ: string): string {
  const valeur = formulaire.get(champ);
  return typeof valeur === "string" ? valeur : "";
}

// ───────────────────────── Équipe : mot de passe ─────────────────────────

export interface EtatConnexion {
  ok: boolean;
  erreur?: string;
  erreursChamps?: {
    email?: string;
    motDePasse?: string;
  };
  /** E-mail saisi, pour le remettre dans le champ après une erreur. */
  email?: string;
}

function estBlocage(erreur: AuthError): boolean {
  return "code" in erreur && (erreur as { code?: unknown }).code === "bloque";
}

export async function seConnecter(
  _etatPrecedent: EtatConnexion | undefined,
  formulaire: FormData,
): Promise<EtatConnexion> {
  const emailSaisi = texte(formulaire, "email");

  const saisie = SchemaConnexion.safeParse({
    email: formulaire.get("email"),
    motDePasse: formulaire.get("motDePasse"),
  });

  if (!saisie.success) {
    const erreursChamps: EtatConnexion["erreursChamps"] = {};
    for (const probleme of saisie.error.issues) {
      const champ = probleme.path[0];
      if (champ === "email" && !erreursChamps.email) erreursChamps.email = probleme.message;
      if (champ === "motDePasse" && !erreursChamps.motDePasse) {
        erreursChamps.motDePasse = probleme.message;
      }
    }
    return { ok: false, erreursChamps, email: emailSaisi };
  }

  try {
    await signIn("motdepasse", {
      email: saisie.data.email,
      motDePasse: saisie.data.motDePasse,
      // Page demandée avant la connexion, si elle est interne ; sinon le tableau de bord.
      redirectTo: cheminInterne(texte(formulaire, "suite")) ?? ACCUEIL_EQUIPE,
    });
    return { ok: true };
  } catch (erreur) {
    if (erreur instanceof AuthError) {
      if (erreur.type === "CredentialsSignin") {
        return {
          ok: false,
          email: emailSaisi,
          erreur: estBlocage(erreur)
            ? "Trop d'essais avec un mauvais mot de passe : ce compte est bloqué pendant 15 minutes. Passé ce délai, la connexion redevient possible ; l'administrateur peut aussi le débloquer ou envoyer un lien pour choisir un nouveau mot de passe."
            : "Adresse e-mail ou mot de passe incorrect.",
        };
      }
      return {
        ok: false,
        email: emailSaisi,
        erreur: "La connexion n'a pas abouti. Un nouvel essai est possible dans quelques secondes.",
      };
    }
    // Succès : NextAuth lève une redirection, à relancer pour que Next l'exécute.
    throw erreur;
  }
}

// ───────────────────────── Clients : demande de lien ─────────────────────────

export interface EtatDemandeLien {
  /** Vrai dès que la demande est prise en compte, que l'adresse soit connue ou non. */
  envoye: boolean;
  erreurEmail?: string;
  email?: string;
}

export async function demanderLien(
  _etatPrecedent: EtatDemandeLien | undefined,
  formulaire: FormData,
): Promise<EtatDemandeLien> {
  const emailSaisi = texte(formulaire, "emailLien");
  const email = SchemaEmail.safeParse(emailSaisi);
  if (!email.success) {
    return {
      envoye: false,
      email: emailSaisi,
      erreurEmail: email.error.issues[0]?.message ?? "Cette adresse e-mail n'a pas la bonne forme.",
    };
  }

  const suite = cheminInterne(texte(formulaire, "suite"));
  // La recherche du compte et l'envoi se font après la réponse : la réponse
  // est la même, et arrive aussi vite, que l'adresse soit connue ou non.
  after(async () => {
    try {
      await demanderLienConnexion(email.data, suite);
    } catch (erreur) {
      console.error("[demanderLien]", erreur);
    }
  });
  return { envoye: true, email: email.data };
}

// ───────────────────────── Page du lien ─────────────────────────

export interface EtatLien {
  /** Le lien n'est plus valable (déjà utilisé, expiré, compte désactivé). */
  refuse?: boolean;
  erreur?: string;
  erreursChamps?: {
    motDePasse?: string;
    confirmation?: string;
  };
}

function lireJeton(formulaire: FormData): string | null {
  const lu = SchemaJeton.safeParse({ jeton: formulaire.get("jeton") });
  return lu.success ? lu.data.jeton : null;
}

/** Ouvre la session avec le lien (ce qui le consomme), puis redirige. */
async function ouvrirSession(jeton: string, redirectTo: string): Promise<EtatLien> {
  try {
    await signIn("lien", { jeton, redirectTo });
    return {};
  } catch (erreur) {
    if (erreur instanceof AuthError) {
      if (erreur.type === "CredentialsSignin") return { refuse: true };
      return {
        erreur: "La connexion n'a pas abouti. Un nouvel essai est possible dans quelques secondes.",
      };
    }
    throw erreur;
  }
}

/** Clic sur « Se connecter » : c'est seulement ici que le lien est consommé. */
export async function entrerParLien(
  _etatPrecedent: EtatLien | undefined,
  formulaire: FormData,
): Promise<EtatLien> {
  const jeton = lireJeton(formulaire);
  if (!jeton) return { refuse: true };

  const apercu = await apercuJeton(jeton);
  if (apercu.etat !== "valable") return { refuse: true };
  if (apercu.motDePasseAChoisir) {
    return { erreur: "Choisis d'abord ton mot de passe : recharge la page pour afficher le formulaire." };
  }
  return ouvrirSession(jeton, cheminApresConnexion(apercu.role, texte(formulaire, "suite")));
}

/** Invitation d'un membre de l'équipe : enregistre le mot de passe, puis ouvre la session. */
export async function choisirMotDePasseEtEntrer(
  _etatPrecedent: EtatLien | undefined,
  formulaire: FormData,
): Promise<EtatLien> {
  const jeton = lireJeton(formulaire);
  if (!jeton) return { refuse: true };

  const motDePasse = texte(formulaire, "motDePasse");
  const confirmation = texte(formulaire, "confirmation");
  const lu = SchemaMotDePasse.safeParse(motDePasse);
  if (!lu.success) {
    return { erreursChamps: { motDePasse: lu.error.issues[0]?.message } };
  }
  if (confirmation !== motDePasse) {
    return {
      erreursChamps: { confirmation: "Les deux mots de passe ne sont pas identiques." },
    };
  }

  let role;
  try {
    ({ role } = await choisirMotDePasse(jeton, lu.data));
  } catch (erreur) {
    if (erreur instanceof ErreurMetier) return { refuse: true };
    console.error("[choisirMotDePasseEtEntrer]", erreur);
    return { erreur: "Le mot de passe n'a pas pu être enregistré. Réessaie dans un instant." };
  }
  return ouvrirSession(jeton, cheminApresConnexion(role, texte(formulaire, "suite")));
}
