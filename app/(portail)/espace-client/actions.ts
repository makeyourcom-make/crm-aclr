"use server";

/**
 * Server Actions de l'ESPACE CLIENT. Toutes les actions privées passent par
 * requirePortalClient() et re-vérifient que la ressource appartient bien à
 * l'entreprise du client connecté (cloisonnement strict).
 */
import { redirect } from "next/navigation";

import bcrypt from "bcryptjs";
import QRCode from "qrcode";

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
} from "@/lib/portal-session";
import { prisma } from "@/lib/db";
import { sendPushToUser } from "@/lib/push";

const PORTAL_FROM = "contact@makeyourcom.ch";

// ===========================================================================
// CONNEXION / DÉCONNEXION
// ===========================================================================

export async function portalLoginAction(
  email: string,
  password: string,
  totp?: string,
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
  redirect("/espace-client");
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
// COORDONNÉES (self-service du client)
// ===========================================================================

export interface CoordonneesInput {
  contactPrenom?: string;
  contactNom?: string;
  contactFonction?: string;
  emailFacturation?: string;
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
  input: CoordonneesInput,
): Promise<{ ok?: boolean; error?: string }> {
  const client = await requirePortalClient();
  if (client.preview) {
    return { error: "Mode aperçu admin : modification désactivée." };
  }

  const clean = (s?: string) => {
    const t = (s ?? "").trim();
    return t.length ? t.slice(0, 200) : null;
  };

  const emailFact = clean(input.emailFacturation);
  if (emailFact && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailFact)) {
    return { error: "E-mail de facturation invalide." };
  }

  await prisma.prospect.update({
    where: { id: client.prospectId },
    data: {
      contactPrenom: clean(input.contactPrenom),
      contactNom: clean(input.contactNom),
      contactFonction: clean(input.contactFonction),
      emailFacturation: emailFact,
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
// DEMANDE DE RÉSILIATION
// ===========================================================================

export async function requestResiliationAction(
  contractId: string,
  message?: string,
): Promise<{ ok?: boolean; error?: string; already?: boolean }> {
  const client = await requirePortalClient();
  if (client.preview) {
    return { error: "Mode aperçu admin : la demande de résiliation est désactivée." };
  }

  // Cloisonnement : le contrat doit appartenir à l'entreprise du client.
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: {
      id: true,
      numero: true,
      prospectId: true,
      assigneAId: true,
      statut: true,
    },
  });
  if (!contract || contract.prospectId !== client.prospectId) {
    return { error: "Contrat introuvable." };
  }

  // Pas de doublon : une demande déjà en attente suffit.
  const existing = await prisma.resiliationRequest.findFirst({
    where: { contractId, statut: "EN_ATTENTE" },
    select: { id: true },
  });
  if (existing) return { ok: true, already: true };

  await prisma.resiliationRequest.create({
    data: {
      contractId,
      clientAccountId: client.id,
      prospectId: client.prospectId,
      messageClient: message?.trim() ? message.trim().slice(0, 2000) : null,
    },
  });

  // Alerte staff : push à la commerciale assignée + aux admins actifs.
  const recipients = new Set<string>();
  if (contract.assigneAId) recipients.add(contract.assigneAId);
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", isActive: true },
    select: { id: true },
  });
  for (const a of admins) recipients.add(a.id);

  for (const userId of recipients) {
    try {
      await sendPushToUser(userId, {
        title: "Demande de résiliation",
        body: `${client.raisonSociale} demande la résiliation du contrat ${contract.numero}.`,
        url: `/prospects/${client.prospectId}`,
      });
    } catch {
      // best-effort : l'alerte push ne doit pas faire échouer la demande
    }
  }

  return { ok: true };
}

// ===========================================================================
// « J'AI UNE QUESTION » — message libre du client vers son commercial
// ===========================================================================

export async function sendClientQuestion(
  message: string,
  contractId?: string,
): Promise<{ ok?: boolean; error?: string }> {
  const client = await requirePortalClient();
  if (client.preview) return { error: "Mode aperçu admin : action désactivée." };
  const text = (message ?? "").trim();
  if (text.length < 3) return { error: "Votre message est trop court." };

  // Contrat optionnel : rattaché seulement s'il appartient à l'entreprise.
  let ctId: string | null = null;
  if (contractId) {
    const c = await prisma.contract.findUnique({
      where: { id: contractId },
      select: { prospectId: true },
    });
    if (c && c.prospectId === client.prospectId) ctId = contractId;
  }

  await prisma.clientMessage.create({
    data: {
      clientAccountId: client.id,
      prospectId: client.prospectId,
      contractId: ctId,
      message: text.slice(0, 4000),
    },
  });

  // Alerte : commercial de l'entreprise + admins actifs.
  const prospect = await prisma.prospect.findUnique({
    where: { id: client.prospectId },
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
        body: `${client.raisonSociale} : ${text.slice(0, 120)}`,
        url: `/prospects/${client.prospectId}`,
      });
    } catch {
      // best-effort
    }
  }
  return { ok: true };
}
