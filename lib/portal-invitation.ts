/**
 * Le mail d'invitation à l'espace client : ce qu'on y trouve, la règle « toutes
 * les demandes passent par l'espace client », l'application et la validation.
 * Fichier pur. Il n'annonce que ce que CE client a vraiment. Jamais de grand tiret.
 */
export interface DonneesInvitation {
  /** Lien d'activation, valable 7 jours. */
  url: string;
  /** Toutes les sociétés de cet espace. */
  societes: string[];
  /** Il a déjà choisi un mot de passe : le lien en donne un nouveau. */
  dejaActif: boolean;
  site: boolean;
  blog: boolean;
  reseaux: boolean;
  ficheGoogle: boolean;
  /** Il valide ses publications avant la mise en ligne. */
  valide: boolean;
  /** Mise en ligne sans réponse, tant d'heures avant la date ; null : jamais sans son accord. */
  accordAutomatique: number | null;
}

export interface MailInvitation {
  subject: string;
  html: string;
  text: string;
}

const enHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** « a », « a et b », « a, b et c ». */
export const enListe = (l: string[]) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} et ${l.at(-1)}`);

export function mailInvitation(d: DonneesInvitation): MailInvitation {
  const plusieurs = d.societes.length > 1;
  const subject = d.dejaActif ? "Votre accès à l'espace client MakeYourCom" : "Votre espace client MakeYourCom est prêt";
  const intro = d.dejaActif
    ? "Voici un nouveau lien pour accéder à votre espace client MakeYourCom et choisir votre mot de passe."
    : "Vous avez maintenant la possibilité de créer votre espace client MakeYourCom : tout ce que nous faisons pour vous, réuni au même endroit.";
  const commun = plusieurs ? `Il est commun à ${enListe(d.societes)} : un seul accès, et vous passez d'une société à l'autre en un clic.` : null;

  const travail = [d.site && "votre site internet", d.site && "votre référencement", d.ficheGoogle && "votre fiche Google", d.reseaux && "vos réseaux sociaux"].filter((x): x is string => !!x);
  const parutions = [d.reseaux && "sur les réseaux sociaux", d.ficheGoogle && "sur votre fiche Google"].filter((x): x is string => !!x);
  const contenu: [string, string][] = [
    ["Vos statistiques", "vos résultats, mois par mois."],
    ...(travail.length > 0 ? [["Ce que nous faisons pour vous", `les modifications et améliorations faites sur ${enListe(travail)}. Vous les retrouvez dans « Mes statistiques ».`] as [string, string]] : []),
    ...(d.blog ? [["Votre blog", `le planning de vos futurs articles, à lire en avant-première${d.valide ? " et à valider avant leur mise en ligne" : ""}.`] as [string, string]] : []),
    ...(parutions.length > 0 ? [["Vos futures publications", `ce qui est prévu ${enListe(parutions)}${d.valide ? ", à voir et à valider" : ""}.`] as [string, string]] : []),
    ...(parutions.length > 0 ? [["Vos avis et commentaires", "ceux que nous relevons sur vos comptes, avec leurs réponses."] as [string, string]] : []),
    ["Vos contrats et vos factures", "à consulter et à télécharger."],
    ["Vos coordonnées", "vous les modifiez vous-même, quand vous voulez."],
  ];

  const sujets = [d.site && "site internet", d.site && "référencement", d.blog && "blog", d.ficheGoogle && "fiche Google", d.reseaux && "réseaux sociaux", "publicité"].filter((x): x is string => !!x);
  const demandes = [
    `Dès maintenant, merci de passer par votre espace client pour toute demande ou modification : ${sujets.join(", ")} ou autre.`,
    "Dans « Mes demandes », décrivez ce que vous souhaitez et joignez vos photos ou documents. Vous suivez ensuite l'avancement : reçue, en cours, terminée. Rien ne se perd et tout reste au même endroit.",
  ];
  const telephone = "Une fois connecté sur votre téléphone, ouvrez le menu et touchez « Télécharger l'application ». Votre espace client s'ouvre ensuite comme une application, pour suivre vos futures publications et vos résultats où que vous soyez.";
  const validation = d.valide
    ? `Vous recevez un e-mail dès qu'un contenu est prêt. Vous pouvez l'approuver ou demander une modification. ${
        d.accordAutomatique ? `Sans réponse de votre part ${d.accordAutomatique} heures avant la date prévue, il est considéré comme validé et part à la date prévue.` : "Rien n'est mis en ligne sans votre accord."
      }`
    : null;
  const bouton = d.dejaActif ? "Choisir mon mot de passe" : "Créer mon espace client";
  const sousBouton = "Lien valable 7 jours. Votre identifiant est l'adresse e-mail qui a reçu ce message, et vous choisissez votre mot de passe.";

  const p = (t: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;">${enHtml(t)}</p>`;
  const h = (t: string) => `<h2 style="margin:24px 0 10px;font-size:17px;line-height:1.35;">${enHtml(t)}</h2>`;
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${enHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#F4F6FB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#070F33;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6FB;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
<tr><td style="background:#070F33;border-radius:16px 16px 0 0;padding:20px 26px;font-size:17px;font-weight:800;color:#FFFFFF;">MakeYourCom <span style="color:#FF5D5B;">&#9679;</span> <span style="font-weight:600;">Espace client</span></td></tr>
<tr><td style="background:#FFFFFF;border-radius:0 0 16px 16px;padding:26px 26px 14px;">
${p("Bonjour,")}
${p(intro)}
${commun ? p(commun) : ""}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 10px;"><tr><td style="border-radius:12px;background:#FF5D5B;"><a href="${enHtml(d.url)}" style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:700;color:#070F33;text-decoration:none;">${bouton}</a></td></tr></table>
<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#5B6478;">${enHtml(sousBouton)}</p>
${h("Ce que vous y trouvez")}
<table role="presentation" cellpadding="0" cellspacing="0">${contenu
    .map(([t, x]) => `<tr><td style="padding:0 10px 10px 0;vertical-align:top;font-size:15px;line-height:1.55;color:#FF5D5B;">&#9679;</td><td style="padding:0 0 10px;font-size:15px;line-height:1.55;"><strong>${enHtml(t)}</strong> : ${enHtml(x)}</td></tr>`)
    .join("")}</table>
${h("Toutes vos demandes passent par votre espace client")}
${demandes.map(p).join("\n")}
${validation ? h("Valider vos contenus") + p(validation) : ""}
${h("Sur votre téléphone")}
${p(telephone)}
${p("Une question ? Répondez simplement à ce message.")}
<p style="margin:0 0 14px;font-size:15px;line-height:1.6;">À bientôt,<br>L'équipe MakeYourCom</p>
</td></tr></table>
</td></tr></table>
</body></html>`;

  const text = [
    "Bonjour,",
    [intro, commun].filter(Boolean).join(" "),
    `${bouton} : ${d.url}`,
    sousBouton,
    `Ce que vous y trouvez :\n${contenu.map(([t, x]) => `- ${t} : ${x}`).join("\n")}`,
    `Toutes vos demandes passent par votre espace client\n${demandes.join("\n")}`,
    validation && `Valider vos contenus\n${validation}`,
    `Sur votre téléphone\n${telephone}`,
    "Une question ? Répondez simplement à ce message.",
    "À bientôt,\nL'équipe MakeYourCom",
  ].filter(Boolean).join("\n\n");
  return { subject, html, text };
}
