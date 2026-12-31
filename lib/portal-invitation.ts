/**
 * Le mail d'invitation à l'espace client.
 *
 * Le texte est un modèle, modifiable dans « Templates emails » (MODELE_ID) ;
 * sans modèle enregistré, ou s'il est désactivé, celui d'ici sert. Les mots
 * entre accolades se remplissent selon CE client : ce qu'il a déjà, puis ce
 * qu'il pourrait ajouter. Fichier pur. Jamais de grand tiret.
 *
 * Écriture du modèle : une ligne « ## » est un titre, « - » une puce, une ligne
 * vide sépare deux paragraphes, « --- » termine une partie. Une partie (d'un
 * titre au suivant) dont le mot entre accolades n'a rien à dire disparaît en entier.
 */
import { JOURS_SANS_VALIDATION } from "../planner/lib/blog/delai";

export const MODELE_ID = "invitation-espace-client";
export const VARIABLES_INVITATION = ["{{societes}}", "{{bouton}}", "{{services}}", "{{sujets}}", "{{validation}}", "{{options}}"];

export interface ModeleMail {
  objet: string;
  contenu: string;
}

export const MODELE_INVITATION: ModeleMail = {
  objet: "Votre espace client MakeYourCom est prêt",
  contenu: `Bonjour,

Vous avez maintenant la possibilité de créer votre espace client MakeYourCom : tout ce que nous faisons pour vous, réuni au même endroit.

{{societes}}

{{bouton}}

## Ce que vous y trouvez dès aujourd'hui

{{services}}

## Toutes vos demandes passent par votre espace client

Dès maintenant, merci de passer par votre espace client pour toute demande ou modification : {{sujets}} ou autre.

Dans « Mes demandes », décrivez ce que vous souhaitez et joignez vos photos ou documents. Vous suivez ensuite l'avancement : reçue, en cours, terminée.

## Valider vos contenus

{{validation}}

## Sur votre téléphone

Une fois connecté sur votre téléphone, ouvrez le menu et touchez « Télécharger l'application ». Vous suivez vos publications et vos résultats où que vous soyez.

## Et pour développer votre activité

Votre espace peut grandir avec vous. Nous pouvons aussi nous occuper de :

{{options}}

Vous gérez alors toute votre communication de A à Z, depuis un seul endroit. Un sujet vous intéresse ? Écrivez-le dans « Mes demandes » et nous en parlons ensemble.

---

À bientôt,
L'équipe MakeYourCom`,
};

export interface DonneesInvitation {
  /** Lien d'activation, valable 7 jours. */
  url: string;
  /** Toutes les sociétés de cet espace. */
  societes: string[];
  site: boolean;
  blog: boolean;
  reseaux: boolean;
  ficheGoogle: boolean;
  publicite: boolean;
  /** Il valide ses publications avant la mise en ligne. */
  valide: boolean;
  /** Accord d'office sans réponse, tant d'heures avant la date ; null : jamais sans son accord. */
  accordAutomatique: number | null;
}

/** Un client fictif, pour l'aperçu du modèle. */
export const EXEMPLE_INVITATION: DonneesInvitation = {
  url: "https://crm.makeyourcom.ch/espace-client",
  societes: ["Boulangerie du Léman SA"],
  site: true,
  blog: true,
  reseaux: false,
  ficheGoogle: true,
  publicite: false,
  valide: true,
  accordAutomatique: 48,
};

export interface MailPret {
  subject: string;
  html: string;
  text: string;
}

const enHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** « a », « a et b », « a, b et c ». */
export const enListe = (l: string[]) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} et ${l.at(-1)}`);
const presents = (l: (string | false)[]) => l.filter((x): x is string => !!x);

function valeurs(d: DonneesInvitation): Record<string, string> {
  const travail = presents([d.site && "votre site internet", d.site && "votre référencement", d.ficheGoogle && "votre fiche Google", d.reseaux && "vos réseaux sociaux"]);
  const parutions = presents([d.reseaux && "sur les réseaux sociaux", d.ficheGoogle && "sur votre fiche Google"]);
  return {
    societes: d.societes.length > 1 ? `Il est commun à ${enListe(d.societes)} : un seul accès, et vous passez d'une société à l'autre en un clic.` : "",
    services: presents([
      "- Vos statistiques : vos résultats, mois par mois.",
      travail.length > 0 && `- Ce que nous faisons pour vous : les modifications et améliorations faites sur ${enListe(travail)}. Vous les retrouvez dans « Mes statistiques ».`,
      d.blog && `- Votre blog : le planning de vos futurs articles, à lire en avant-première${d.valide ? " et à valider avant leur mise en ligne" : ""}.`,
      parutions.length > 0 && `- Vos futures publications : ce qui est prévu ${enListe(parutions)}${d.valide ? ", à voir et à valider" : ", à voir en avance. Vous pouvez nous faire un retour sur chacune ; sans retour de votre part, elle paraît à la date prévue"}.`,
      parutions.length > 0 && "- Vos avis et commentaires : ceux que nous relevons sur vos comptes.",
      "- Vos contrats et vos factures : à consulter et à télécharger.",
      "- Vos coordonnées : vous les modifiez vous-même, quand vous voulez.",
    ]).join("\n"),
    sujets: presents([d.site && "site internet", d.site && "référencement", d.blog && "blog", d.ficheGoogle && "fiche Google", d.reseaux && "réseaux sociaux", d.publicite && "publicité"]).join(", ") || "vos services",
    validation: d.valide
      ? `Vous recevez un e-mail dès qu'un contenu est prêt. Vous pouvez l'approuver ou demander une modification. ${
          d.accordAutomatique ? `Sans réponse de votre part ${d.accordAutomatique} heures avant la date prévue, il est considéré comme validé et part à la date prévue.` : d.blog
              ? `Rien n'est mis en ligne sans votre accord, sauf un article de blog resté sans réponse : il paraît ${JOURS_SANS_VALIDATION} jours après la date prévue.`
              : "Rien n'est mis en ligne sans votre accord."
        }`
      : "",
    options: presents([
      !d.site && "- Votre site internet : un site à votre image, suivi et amélioré tout au long de l'année.",
      !d.reseaux && "- Vos réseaux sociaux : une présence régulière sur Instagram, Facebook, LinkedIn ou TikTok, que vous suivez depuis votre espace.",
      !d.reseaux && "- La création de contenu : des photos, des vidéos et des textes pensés pour votre métier et votre secteur.",
      !d.reseaux && "- Vos avis et votre engagement : nous répondons pour vous aux avis et aux commentaires, et vous gardez un œil sur tout.",
      !d.blog && "- Votre blog : des articles réguliers sur votre métier, pour être trouvé sur Google.",
      !d.ficheGoogle && "- Votre fiche Google : des informations à jour et des actualités pour les clients près de chez vous.",
      !d.publicite && "- La publicité Google et Meta : des campagnes pour toucher de nouveaux clients dans votre région.",
    ]).join("\n"),
  };
}

const CORAIL = "#FF5D5B";
const SOUS_BOUTON = "Lien valable 7 jours. Votre identifiant est l'adresse e-mail qui a reçu ce message, et vous choisissez votre mot de passe.";

/** « - Titre : suite » : le titre ressort. */
function puce(ligne: string): string {
  const texte = ligne.replace(/^-\s*/, "");
  const [, titre, suite] = /^([^:]{2,60}) : (.+)$/.exec(texte) ?? [];
  return `<tr><td style="padding:0 10px 10px 0;vertical-align:top;font-size:15px;line-height:1.55;color:${CORAIL};">&#9679;</td><td style="padding:0 0 10px;font-size:15px;line-height:1.55;">${titre ? `<strong>${enHtml(titre)}</strong> : ${enHtml(suite)}` : enHtml(texte)}</td></tr>`;
}

function rendre(subject: string, contenu: string, vars: Record<string, string>, bouton: { libelle: string; url: string }, sousBouton = SOUS_BOUTON): MailPret {
  const remplir = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (tout, nom: string) => (nom === "bouton" ? tout : (vars[nom] ?? "")));
  const estVide = (partie: string) => [...partie.matchAll(/\{\{(\w+)\}\}/g)].some(([, nom]) => nom !== "bouton" && vars[nom] === "");
  // Une partie sans contenu disparaît avec son titre ; avant le premier titre, seulement le paragraphe.
  const [debut, ...parties] = contenu.replace(/\r\n/g, "\n").trim().split(/\n(?=## |---)/);
  let texte = [...debut.split(/\n\s*\n/).filter((p) => !estVide(p)), ...parties.filter((p) => !estVide(p))].map(remplir).join("\n\n");
  // Le lien est indispensable : si le bouton a été effacé du modèle, il revient à la fin.
  if (!texte.includes("{{bouton}}")) texte += "\n\n{{bouton}}";
  const blocs = texte.split(/\n\s*\n|\n(?=## )|(?<=^## .*)\n/m).map((b) => b.replace(/^---\s*/, "").trim()).filter(Boolean);

  const corps = blocs
    .map((b) => {
      if (b === "{{bouton}}") {
        return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 10px;"><tr><td style="border-radius:12px;background:${CORAIL};"><a href="${enHtml(bouton.url)}" style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:700;color:#070F33;text-decoration:none;">${enHtml(bouton.libelle)}</a></td></tr></table><p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#5B6478;">${enHtml(sousBouton)}</p>`;
      }
      if (b.startsWith("## ")) return `<h2 style="margin:26px 0 10px;font-size:17px;line-height:1.35;">${enHtml(b.slice(3))}</h2>`;
      const lignes = b.split("\n");
      if (lignes.every((l) => l.startsWith("-"))) return `<table role="presentation" cellpadding="0" cellspacing="0">${lignes.map(puce).join("")}</table>`;
      return `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;">${lignes.map((l) => enHtml(l).replaceAll("{{bouton}}", `<a href="${enHtml(bouton.url)}">${enHtml(bouton.libelle)}</a>`)).join("<br>")}</p>`;
    })
    .join("\n");

  return {
    subject,
    text: blocs.map((b) => b.replace(/^## /, "").replaceAll("{{bouton}}", `${bouton.libelle} : ${bouton.url}\n${sousBouton}`)).join("\n\n"),
    html: `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${enHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#F4F6FB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#070F33;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6FB;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
<tr><td style="background:#070F33;border-radius:16px 16px 0 0;padding:20px 26px;font-size:17px;font-weight:800;color:#FFFFFF;">MakeYourCom <span style="color:${CORAIL};">&#9679;</span> <span style="font-weight:600;">Espace client</span></td></tr>
<tr><td style="background:#FFFFFF;border-radius:0 0 16px 16px;padding:26px 26px 14px;">
${corps}
</td></tr></table>
</td></tr></table>
</body></html>`,
  };
}

/** L'invitation d'un client, avec le modèle de l'équipe s'il existe. */
export function mailInvitation(d: DonneesInvitation, modele: ModeleMail = MODELE_INVITATION): MailPret {
  const vars = valeurs(d);
  const objet = modele.objet.replace(/\{\{(\w+)\}\}/g, (_t, nom: string) => vars[nom] ?? "").trim() || MODELE_INVITATION.objet;
  return rendre(objet, modele.contenu, vars, { libelle: "Créer mon espace client", url: d.url });
}

/** Client déjà inscrit qui a besoin d'un nouveau lien : un mail court. */
/** L'équipe a répondu sur une publication, ou il lui manque une précision. */
export function mailReponse(compte: string, message: string, url: string): MailPret {
  return rendre(
    `Votre publication : un message de MakeYourCom (${compte})`,
    "Bonjour,\n\nNous vous avons écrit au sujet de votre retour sur une publication du compte {{compte}} :\n\n{{message}}\n\nRépondez directement sous la publication : vous pouvez y joindre une photo ou une vidéo.\n\n{{bouton}}\n\nMerci et à bientôt,\nL'équipe MakeYourCom",
    { compte, message },
    { libelle: "Ouvrir la publication et répondre", url },
    "Connectez-vous avec votre adresse e-mail et votre mot de passe habituels.",
  );
}

export function mailNouveauLien(url: string): MailPret {
  return rendre(
    "Votre accès à l'espace client MakeYourCom",
    "Bonjour,\n\nVoici un nouveau lien pour accéder à votre espace client MakeYourCom et choisir votre mot de passe.\n\n{{bouton}}\n\nÀ bientôt,\nL'équipe MakeYourCom",
    {},
    { libelle: "Choisir mon mot de passe", url },
  );
}
