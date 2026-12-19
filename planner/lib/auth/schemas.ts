/**
 * Schémas de validation de la connexion.
 */
import { z } from "zod";

export const SchemaConnexion = z.object({
  email: z
    .string({ error: "L'adresse e-mail est obligatoire." })
    .trim()
    .min(1, "L'adresse e-mail est obligatoire.")
    .max(254, "Cette adresse e-mail est trop longue.")
    .pipe(z.email("Cette adresse e-mail n'a pas la bonne forme.")),
  motDePasse: z
    .string({ error: "Le mot de passe est obligatoire." })
    .min(1, "Le mot de passe est obligatoire.")
    .max(200, "Ce mot de passe est trop long."),
});

export type DonneesConnexion = z.infer<typeof SchemaConnexion>;

export const SchemaJeton = z.object({
  jeton: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{20,200}$/, "Ce lien de connexion n'est pas valide."),
});

/** Met une adresse e-mail sous sa forme de référence (minuscules, sans espaces). */
export function normaliserEmail(email: string): string {
  return email.trim().toLowerCase();
}
