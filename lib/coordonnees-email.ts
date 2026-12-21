/**
 * E-mails d'une entreprise : l'adresse principale (échanges) et celle des
 * factures. En base, `emailFacturation` vide = factures à l'adresse principale
 * (même règle que l'envoi des factures : emailFacturation ?? email).
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function preparerEmails(saisie: {
  email?: string;
  emailFacturation?: string;
  /** Case « Recevoir les factures à la même adresse ». */
  memeEmail: boolean;
}): { ok: true; email: string; emailFacturation: string | null } | { ok: false; erreur: string } {
  const email = (saisie.email ?? "").trim();
  if (!email) return { ok: false, erreur: "Indiquez votre e-mail." };
  if (email.length > 200 || !EMAIL.test(email)) return { ok: false, erreur: "L'e-mail n'est pas valide." };
  if (saisie.memeEmail) return { ok: true, email, emailFacturation: null };

  const facturation = (saisie.emailFacturation ?? "").trim();
  if (!facturation) {
    return { ok: false, erreur: "Indiquez l'e-mail de facturation, ou cochez la case pour utiliser la même adresse." };
  }
  if (facturation.length > 200 || !EMAIL.test(facturation)) {
    return { ok: false, erreur: "L'e-mail de facturation n'est pas valide." };
  }
  return {
    ok: true,
    email,
    emailFacturation: facturation.toLowerCase() === email.toLowerCase() ? null : facturation,
  };
}
