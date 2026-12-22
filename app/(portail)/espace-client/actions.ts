"use server";

/**
 * Server Actions de l'ESPACE CLIENT. Toutes les actions privées passent par
 * requirePortalClient() et re-vérifient que la ressource appartient bien à
 * l'entreprise du client connecté (cloisonnement strict).
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { z } from "zod";

import { preparerEmails } from "@/lib/coordonnees-email";
import { decryptPassword, encryptPassword } from "@/lib/caldav";
import { appBaseUrl } from "@/lib/google-calendar";
import { sendMail } from "@/lib/mailer";
import {
  attemptPortalLogin,
  generateToken,
  hashPassword,
  hashToken,
  passwordIssue,
  RESET_TTL_MS,
} from "@/lib/portal-auth";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  otpauthUri,
  verifyTotp,
} from "@/lib/totp";
import {
  createPortalSession,
  destroyPortalSession,
  requirePortalClient,
  retenirEntreprise,
} from "@/lib/portal-session";
import { pageDemandee } from "@/lib/portal-suite";
import { prisma } from "@/lib/db";
import { prisma as planner } from "@planner/lib/db";
import { preparerExempleCrm } from "@planner/lib/crm/espace";
import type { ResultatAction } from "@planner/lib/erreurs";
import type { EnvoiExemple } from "@planner/lib/exemples";
import { creerTacheDemande, TYPES_DEMANDE, validerPieces, type TypeDemande } from "@/lib/demandes";
import { gestePlanner } from "@/lib/planner-espace";
import { gesteActiviteClient } from "@/lib/portal-activites";
import { sendPushToUser } from "@/lib/push";

const PORTAL_FROM = "contact@makeyourcom.ch";

// ===========================================================================
// CONNEXION / DÉCONNEXION
// ===========================================================================

export async function portalLoginAction(
  email: string,
  password: string,
  totp?: string,
  suite?: string | null,
): Promise<{ error?: string; totpRequired?: boolean }> {
  const res = await attemptPortalLogin(email, password, totp);
  if (!res.ok) {
    if (res.reason === "locked") {
      return {
        error:
          "Trop de tentatives. Compte temporairement bloqué, réessayez dans 15 minutes.",
      };
    }
    if (res.reason === "unverified") {
      return { error: "Votre compte n'est pas encore activé. Vérifiez votre e-mail d'invitation." };
    }
    if (res.reason === "totp_required") {
      return { totpRequired: true };
    }
    if (res.reason === "totp_invalid") {
      return { error: "Code de vérification incorrect.", totpRequired: true };
    }
    return { error: "E-mail ou mot de passe incorrect." };
  }
  await createPortalSession(res.id);
  redirect(pageDemandee(typeof suite === "string" ? suite : null));
}

// ===========================================================================
// 2FA (TOTP) — activation/désactivation par le client
// ===========================================================================

export async function startPortalTotpEnrollment(): Promise<{
  error?: string;
  secret?: string;
  qrDataUrl?: string;
}> {
  const client = await requirePortalClient();
  if (client.preview) return { error: "Mode aperçu admin : action désactivée." };
  const acc = await prisma.clientAccount.findUnique({
    where: { id: client.id },
    select: { totpEnabled: true },
  });
  if (acc?.totpEnabled) return { error: "La double authentification est déjà activée." };

  const secret = generateTotpSecret();
  await prisma.clientAccount.update({
    where: { id: client.id },
    data: { totpSecretEnc: encryptPassword(secret) },
  });
  const uri = otpauthUri(secret, client.email, "MakeYourCom Espace client");
  const qrDataUrl = await QRCode.toDataURL(uri);
  return { secret, qrDataUrl };
}

export async function confirmPortalTotpEnrollment(
  code: string,
): Promise<{ error?: string; recoveryCodes?: string[] }> {
  const client = await requirePortalClient();
  if (client.preview) return { error: "Mode aperçu admin : action désactivée." };
  const acc = await prisma.clientAccount.findUnique({
    where: { id: client.id },
    select: { totpSecretEnc: true, totpEnabled: true },
  });
  if (!acc?.totpSecretEnc) return { error: "Générez d'abord le QR code." };
  if (acc.totpEnabled) return { error: "La 2FA est déjà activée." };
  if (!verifyTotp(decryptPassword(acc.totpSecretEnc), (code ?? "").trim())) {
    return { error: "Code incorrect, réessayez." };
  }
  const recovery = generateRecoveryCodes(8);
  const hashes = await Promise.all(recovery.map((c) => bcrypt.hash(c, 10)));
  await prisma.clientAccount.update({
    where: { id: client.id },
    data: { totpEnabled: true, totpRecoveryCodes: hashes },
  });
  return { recoveryCodes: recovery };
}

export async function disablePortalTotp(
  code: string,
): Promise<{ ok?: boolean; error?: string }> {
  const client = await requirePortalClient();
  if (client.preview) return { error: "Mode aperçu admin : action désactivée." };
  const acc = await prisma.clientAccount.findUnique({
    where: { id: client.id },
    select: { totpSecretEnc: true, totpEnabled: true, totpRecoveryCodes: true },
  });
  if (!acc?.totpEnabled || !acc.totpSecretEnc) {
    return { error: "La 2FA n'est pas activée." };
  }
  const c = (code ?? "").trim();
  let ok = verifyTotp(decryptPassword(acc.totpSecretEnc), c);
  if (!ok) {
    for (const h of acc.totpRecoveryCodes) {
      if (await bcrypt.compare(c, h)) {
        ok = true;
        break;
      }
    }
  }
  if (!ok) return { error: "Code incorrect." };
  await prisma.clientAccount.update({
    where: { id: client.id },
    data: { totpEnabled: false, totpSecretEnc: null, totpRecoveryCodes: [] },
  });
  return { ok: true };
}

export async function portalLogoutAction(): Promise<void> {
  await destroyPortalSession();
  redirect("/espace-client/login");
}

// ===========================================================================
// ACTIVATION (via token d'invitation)
// ===========================================================================

export async function activateAccountAction(
  token: string,
  password: string,
): Promise<{ error?: string }> {
  const issue = passwordIssue(password);
  if (issue) return { error: issue };

  const acc = await prisma.clientAccount.findFirst({
    where: { inviteTokenHash: hashToken(token) },
    select: { id: true, inviteExpiresAt: true, isActive: true },
  });
  if (!acc || !acc.isActive) return { error: "Lien d'invitation invalide." };
  if (!acc.inviteExpiresAt || acc.inviteExpiresAt < new Date()) {
    return { error: "Lien d'invitation expiré. Demandez une nouvelle invitation." };
  }

  await prisma.clientAccount.update({
    where: { id: acc.id },
    data: {
      passwordHash: await hashPassword(password),
      emailVerified: true, // l'invitation a été reçue sur son e-mail → vérifié
      inviteTokenHash: null,
      inviteExpiresAt: null,
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  await createPortalSession(acc.id);
  redirect("/espace-client");
}

// ===========================================================================
// RÉINITIALISATION DU MOT DE PASSE
// ===========================================================================

export async function requestPortalResetAction(
  email: string,
): Promise<{ ok: true }> {
  const normalized = email.toLowerCase().trim();
  const acc = await prisma.clientAccount.findUnique({
    where: { email: normalized },
    select: { id: true, isActive: true, email: true },
  });
  // Réponse générique (pas d'énumération d'e-mails) : on envoie seulement si
  // le compte existe et est actif.
  if (acc && acc.isActive) {
    const raw = generateToken();
    await prisma.clientAccount.update({
      where: { id: acc.id },
      data: {
        resetTokenHash: hashToken(raw),
        resetExpiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    });
    const url = `${appBaseUrl()}/espace-client/reinitialiser/${raw}`;
    await sendMail({
      from: PORTAL_FROM,
      fromName: "MakeYourCom",
      to: acc.email,
      subject: "Réinitialisation de votre mot de passe — Espace client",
      html: `<p>Bonjour,</p><p>Vous avez demandé à réinitialiser votre mot de passe de l'espace client MakeYourCom.</p><p><a href="${url}">Cliquez ici pour choisir un nouveau mot de passe</a> (lien valable 1 heure).</p><p>Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.</p>`,
      text: `Réinitialisez votre mot de passe (lien valable 1h) : ${url}`,
    });
  }
  return { ok: true };
}

export async function resetPortalPasswordAction(
  token: string,
  password: string,
): Promise<{ error?: string }> {
  const issue = passwordIssue(password);
  if (issue) return { error: issue };

  const acc = await prisma.clientAccount.findFirst({
    where: { resetTokenHash: hashToken(token) },
    select: { id: true, resetExpiresAt: true, isActive: true },
  });
  if (!acc || !acc.isActive) return { error: "Lien invalide." };
  if (!acc.resetExpiresAt || acc.resetExpiresAt < new Date()) {
    return { error: "Lien expiré. Refaites une demande de réinitialisation." };
  }

  await prisma.clientAccount.update({
    where: { id: acc.id },
    data: {
      passwordHash: await hashPassword(password),
      emailVerified: true,
      resetTokenHash: null,
      resetExpiresAt: null,
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  redirect("/espace-client/login?reset=ok");
}

// ===========================================================================
// PLUSIEURS SOCIÉTÉS : laquelle afficher
// ===========================================================================

/** Menu : une société, ou toutes (null). Simple affichage, donc permis en aperçu. */
export async function choisirEntrepriseAction(prospectId: string | null): Promise<void> {
  const client = await requirePortalClient();
  await retenirEntreprise(client.entreprises.find((e) => e.id === prospectId)?.id ?? null);
  revalidatePath("/espace-client", "layout");
}

const SOCIETE_INCONNUE = "Choisissez la société concernée.";

// ===========================================================================
// COORDONNÉES (self-service du client)
// ===========================================================================

export interface CoordonneesInput {
  contactPrenom?: string;
  contactNom?: string;
  contactFonction?: string;
  /** Adresse principale, pour les échanges. Ne change pas l'identifiant de connexion. */
  email?: string;
  emailFacturation?: string;
  /** Case « Recevoir les factures à la même adresse ». */
  memeEmail: boolean;
  telephone?: string;
  telephoneMobile?: string;
  adresse?: string;
  codePostal?: string;
  ville?: string;
  canton?: string;
  pays?: string;
  numeroIDE?: string;
  numeroTVA?: string;
  siteWeb?: string;
}

export async function updateClientCoordonnees(
  entrepriseId: string,
  input: CoordonneesInput,
): Promise<{ ok?: boolean; error?: string }> {
  const client = await requirePortalClient();
  if (client.preview) {
    return { error: "Mode aperçu admin : modification désactivée." };
  }
  const entreprise = client.entreprises.find((e) => e.id === entrepriseId);
  if (!entreprise) return { error: SOCIETE_INCONNUE };

  const clean = (s?: string) => {
    const t = (s ?? "").trim();
    return t.length ? t.slice(0, 200) : null;
  };

  const emails = preparerEmails(input);
  if (!emails.ok) return { error: emails.erreur };

  await prisma.prospect.update({
    where: { id: entreprise.id },
    data: {
      contactPrenom: clean(input.contactPrenom),
      contactNom: clean(input.contactNom),
      contactFonction: clean(input.contactFonction),
      email: emails.email,
      emailFacturation: emails.emailFacturation,
      telephone: clean(input.telephone),
      telephoneMobile: clean(input.telephoneMobile),
      adresse: clean(input.adresse),
      codePostal: clean(input.codePostal),
      ville: clean(input.ville),
      canton: clean(input.canton),
      pays: clean(input.pays) ?? "Suisse", // champ non-nullable (défaut Suisse)
      numeroIDE: clean(input.numeroIDE),
      numeroTVA: clean(input.numeroTVA),
      siteWeb: clean(input.siteWeb),
    },
  });
  return { ok: true };
}

// ===========================================================================
// « J'AI UNE QUESTION » — message libre du client vers son commercial
// ===========================================================================

export async function sendClientQuestion(
  message: string,
  entrepriseId: string,
): Promise<{ ok?: boolean; error?: string }> {
  const client = await requirePortalClient();
  if (client.preview) return { error: "Mode aperçu admin : action désactivée." };
  const text = (message ?? "").trim();
  if (text.length < 3) return { error: "Votre message est trop court." };
  const entreprise = client.entreprises.find((e) => e.id === entrepriseId);
  if (!entreprise) return { error: SOCIETE_INCONNUE };

  await prisma.clientMessage.create({
    data: {
      clientAccountId: client.id,
      prospectId: entreprise.id,
      message: text.slice(0, 4000),
    },
  });

  // Alerte : commercial de l'entreprise + admins actifs.
  const prospect = await prisma.prospect.findUnique({
    where: { id: entreprise.id },
    select: { assigneAId: true },
  });
  const recipients = new Set<string>();
  if (prospect?.assigneAId) recipients.add(prospect.assigneAId);
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", isActive: true },
    select: { id: true },
  });
  for (const a of admins) recipients.add(a.id);
  for (const userId of recipients) {
    try {
      await sendPushToUser(userId, {
        title: "Question d'un client",
        body: `${entreprise.nom} : ${text.slice(0, 120)}`,
        url: `/prospects/${entreprise.id}`,
      });
    } catch {
      // best-effort
    }
  }
  return { ok: true };
}

// ===========================================================================
// MES PUBLICATIONS — validation des publications préparées dans le Planner
// ===========================================================================

/** La société du client à qui appartient cette publication ; null si elle n'est à aucune des siennes. */
async function societeDeLaPublication(entreprises: { id: string }[], publicationId: string): Promise<string | null> {
  const p = await planner.publication.findFirst({
    where: { id: publicationId, marque: { crmProspectId: { in: entreprises.map((e) => e.id) }, archive: false } },
    select: { marque: { select: { crmProspectId: true } } },
  });
  return p?.marque.crmProspectId ?? null;
}

export async function gestePublicationAction(
  geste: "approuver" | "modifier" | "commenter",
  publicationId: string,
  texte = "",
): Promise<{ ok?: boolean; error?: string }> {
  const client = await requirePortalClient();
  if (client.preview) return { error: "Mode aperçu admin : action désactivée." };
  if (!["approuver", "modifier", "commenter"].includes(geste)) return { error: "Action inconnue." };
  if (typeof publicationId !== "string" || publicationId.length > 80) return { error: "Publication introuvable." };
  if (geste !== "approuver" && (texte ?? "").trim().length < 2) {
    return { error: "Dites-nous en quelques mots ce qu'il faut changer." };
  }
  const prospect = await prisma.prospect.findUnique({
    where: { id: client.prospectId },
    select: { contactPrenom: true, contactNom: true, raisonSociale: true },
  });
  const nom =
    [prospect?.contactPrenom, prospect?.contactNom].filter(Boolean).join(" ").trim() ||
    prospect?.raisonSociale ||
    null;
  const societe = await societeDeLaPublication(client.entreprises, publicationId);
  if (!societe) return { error: "Cette publication est introuvable. Rechargez la page, puis réessayez." };
  const r = await gestePlanner(societe, nom, geste, publicationId, (texte ?? "").slice(0, 10_000));
  if (!r.ok) return { error: r.erreur };
  revalidatePath("/espace-client");
  revalidatePath("/espace-client/publications");
  revalidatePath("/espace-client/blog", "layout");
  return { ok: true };
}

/** Image ou vidéo d'exemple jointe à une demande de correction : le droit d'envoyer CE fichier. */
export async function preparerExempleAction(publicationId: string, type: string, taille: number): Promise<ResultatAction<EnvoiExemple>> {
  const client = await requirePortalClient();
  if (client.preview) return { ok: false, erreur: "Mode aperçu admin : action désactivée." };
  if (typeof publicationId !== "string" || typeof type !== "string" || typeof taille !== "number") {
    return { ok: false, erreur: "Fichier refusé." };
  }
  const societe = await societeDeLaPublication(client.entreprises, publicationId);
  if (!societe) return { ok: false, erreur: "Cette publication est introuvable. Rechargez la page, puis réessayez." };
  return preparerExempleCrm(societe, publicationId, type, taille);
}

// ===========================================================================
// MON ACTIVITÉ : avis, commentaires et nouveaux abonnés
// ===========================================================================

const SchemaGesteActivite = z.object({
  activiteId: z.string().trim().min(1).max(80),
  geste: z.discriminatedUnion("type", [
    z.object({ type: z.literal("repondre"), texte: z.string().max(5000) }),
    z.object({ type: z.literal("aimer") }),
    z.object({ type: z.literal("suivre") }),
    z.object({ type: z.literal("ignorer") }),
    z.object({ type: z.literal("remettre") }),
    z.object({ type: z.literal("annuler") }),
    z.object({ type: z.literal("reessayer") }),
  ]),
});

export async function gesteActiviteAction(saisie: unknown): Promise<{ ok?: boolean; error?: string }> {
  const client = await requirePortalClient();
  if (client.preview) return { error: "Mode aperçu admin : action désactivée." };
  const lu = SchemaGesteActivite.safeParse(saisie);
  if (!lu.success) return { error: "Demande illisible. Actualisez la page et réessayez." };
  const prospect = await prisma.prospect.findUnique({
    where: { id: client.prospectId },
    select: { contactPrenom: true, contactNom: true, raisonSociale: true },
  });
  const nom =
    [prospect?.contactPrenom, prospect?.contactNom].filter(Boolean).join(" ").trim() || prospect?.raisonSociale || null;
  try {
    const r = await gesteActiviteClient(client.entreprises, nom, lu.data.activiteId, lu.data.geste);
    if (!r.ok) return { error: r.erreur };
  } catch (erreur) {
    console.error("[espace client : activité]", erreur);
    return { error: "L'action n'a pas abouti. Réessayez dans un instant." };
  }
  revalidatePath("/espace-client/activite");
  return { ok: true };
}

// ===========================================================================
// MES DEMANDES : une demande de modification crée une tâche de production
// ===========================================================================

export async function creerDemandeAction(
  type: string,
  message: string,
  piecesBrutes: unknown,
  entrepriseId: string,
): Promise<{ ok?: boolean; error?: string }> {
  const client = await requirePortalClient();
  if (client.preview) return { error: "Mode aperçu admin : action désactivée." };
  if (!(type in TYPES_DEMANDE)) return { error: "Choisissez ce que concerne votre demande." };
  const texte = (message ?? "").trim();
  if (texte.length < 5) return { error: "Décrivez votre demande en quelques mots." };
  const entreprise = client.entreprises.find((e) => e.id === entrepriseId);
  if (!entreprise) return { error: SOCIETE_INCONNUE };
  // Les fichiers sont toujours rangés au dossier du compte, quelle que soit la société choisie.
  const pieces = validerPieces(piecesBrutes, client.prospectId);

  // Garde-fou anti-doublon : même texte envoyé deux fois en 2 minutes.
  const recent = await prisma.clientDemande.findFirst({
    where: {
      prospectId: entreprise.id,
      message: texte.slice(0, 5000),
      createdAt: { gte: new Date(Date.now() - 120_000) },
    },
    select: { id: true },
  });
  if (recent) return { ok: true };

  const demande = await prisma.clientDemande.create({
    data: {
      prospectId: entreprise.id,
      clientAccountId: client.id,
      type,
      message: texte.slice(0, 5000),
      ...(pieces.length ? { piecesJointes: pieces as unknown as Prisma.InputJsonValue } : {}),
    },
    select: { id: true },
  });
  try {
    await creerTacheDemande({
      id: demande.id,
      prospectId: entreprise.id,
      type: type as TypeDemande,
      message: texte,
      pieces,
    });
  } catch (e) {
    // La demande reste enregistrée (visible dans la boîte « Demandes clients »).
    console.error("[demandes] tâche non créée", e);
  }

  // Alerte interne (push) : commercial de l'entreprise + admins actifs.
  const [prospect, admins] = await Promise.all([
    prisma.prospect.findUnique({ where: { id: entreprise.id }, select: { assigneAId: true } }),
    prisma.user.findMany({ where: { role: "ADMIN", isActive: true }, select: { id: true } }),
  ]);
  const destinataires = new Set<string>(admins.map((a) => a.id));
  if (prospect?.assigneAId) destinataires.add(prospect.assigneAId);
  for (const userId of destinataires) {
    try {
      await sendPushToUser(userId, {
        title: "Nouvelle demande client",
        body: `${entreprise.nom} : ${texte.slice(0, 120)}`,
        url: "/demandes",
      });
    } catch {
      // best-effort
    }
  }
  revalidatePath("/espace-client/demandes");
  revalidatePath("/demandes");
  return { ok: true };
}
