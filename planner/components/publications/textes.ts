/**
 * Phrases de l'écran des publications : état d'un canal en mots simples,
 * compte rendu d'une action groupée, ce qu'on peut encore faire d'une
 * publication. Fichier pur, testé dans __tests__/textes.test.ts.
 */
import type { StatutPublication } from "@myc/planner-prisma";

import type { Teinte } from "@planner/components/commun/teintes";
import { CODE_ARTICLE_RETIRE } from "@planner/lib/blog/codes";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { CODE_ATTENTE_CHROME, CODE_PROGRAMME_GOOGLE } from "@planner/lib/fiches-google/codes";
import { CODE_ATTENTE_FENETRE, CODE_DEPART_A_L_HEURE, CODE_PROGRAMME_RESEAU, CODE_RETRAIT_DEMANDE, CODE_RETRAIT_ECHOUE, RESEAUX_EN_AVANCE } from "@planner/lib/poste/codes";
import { formatDateHeure, formatHeure, pluriel } from "@planner/lib/format";
import { FOURNISSEURS_AVEC_RETRAIT } from "@planner/lib/fournisseurs/types";
import type { CibleVue, PublicationVue } from "@planner/lib/publications/vues";

// ───────────────────────── État d'un canal ─────────────────────────

export interface EtatCanal {
  /** Quelques mots : « Publiée », « Échec »… */
  titre: string;
  /** Phrase d'explication. */
  detail: string;
  teinte: Teinte;
}

type CiblePourEtat = Pick<
  CibleVue,
  "statut" | "publieLe" | "erreur" | "erreurCode" | "prochaineTentativeLe"
> & { reseau?: string };

/** État d'un canal en mots simples, sans code ni terme technique. */
/**
 * Cibles « à finir à la main » qui ne sont pas un simple rappel : le titre à
 * afficher, et la phrase de repli si le fournisseur n'a pas laissé la sienne.
 * Les codes sont ceux des fournisseurs (lib/fournisseurs/{navigateur,meta,youtube}.ts).
 */
const PRECISIONS_A_LA_MAIN: Record<string, { titre: string; detail: string }> = {
  ESSAI_A_BLANC: {
    titre: "Essai à blanc réussi",
    detail: "Tout a été rempli dans la fenêtre, sans cliquer sur le bouton final. Rien n'est parti.",
  },
  ESSAI_META: {
    titre: "Essai réussi, rien n'est publié",
    detail: "L'accord Meta et la lecture des médias ont été vérifiés. Rien n'a été publié.",
  },
  ESSAI_PRIVE: {
    titre: "Essai en privé réussi",
    detail: "La vidéo est sur la chaîne, en privé. Personne ne la voit.",
  },
  GARDEE_PRIVEE: {
    titre: "À finir sur YouTube",
    detail: "La vidéo est sur la chaîne, mais sans la visibilité demandée. Règle-la dans YouTube Studio.",
  },
};

export function etatDuCanal(
  cible: CiblePourEtat,
  publication: Pick<PublicationVue, "statut" | "fuseau"> = {
    statut: "PROGRAMME",
    fuseau: FUSEAU_PAR_DEFAUT,
  },
): EtatCanal {
  const reseau = RESEAUX_EN_AVANCE[cible.reseau ?? ""]?.nom ?? "le réseau";
  switch (cible.statut) {
    case "EN_ATTENTE":
      return publication.statut === "BROUILLON"
        ? { titre: "Pas encore programmée", detail: "Rien ne partira tant que la publication est un brouillon.", teinte: "navy" }
        : { titre: "En attente", detail: "Elle partira à l'heure prévue.", teinte: "bleu" };
    case "PREPARATION":
      return {
        titre: "Envoi en cours",
        detail: cible.prochaineTentativeLe
          ? `Un premier essai n'a pas abouti. Nouvel essai automatique à ${formatHeure(cible.prochaineTentativeLe, publication.fuseau)}.`
          : "L'envoi vers le réseau est en préparation.",
        teinte: "bleu",
      };
    case "ENVOYE":
      if (cible.erreurCode === CODE_ATTENTE_CHROME) {
        return {
          titre: "En attente de ton Chrome",
          detail: "Ton Chrome la programmera sur la fiche Google dès qu'il sera ouvert, au plus tard dans l'heure qui suit l'heure prévue.",
          teinte: "bleu",
        };
      }
      if (cible.erreurCode === CODE_PROGRAMME_GOOGLE) {
        return {
          titre: "Programmée chez Google",
          detail: "Google la publiera tout seul, même ordinateur éteint. Elle passera en « Publiée » quand ton Chrome l'aura vue en ligne.",
          teinte: "bleu",
        };
      }
      if (cible.erreurCode === CODE_ATTENTE_FENETRE) {
        return {
          titre: "En attente de l'ordinateur",
          detail: `La fenêtre connectée la programmera sur ${reseau} dès que l'ordinateur sera allumé.`,
          teinte: "bleu",
        };
      }
      if (cible.erreurCode === CODE_PROGRAMME_RESEAU) {
        return {
          titre: `Programmée chez ${reseau}`,
          detail: "Le réseau la publiera tout seul, même ordinateur éteint. Elle passera en « Publiée » quand la fenêtre l'aura vue en ligne.",
          teinte: "bleu",
        };
      }
      if (cible.erreurCode === CODE_RETRAIT_DEMANDE) {
        return {
          titre: "Retrait en cours",
          detail: `La fenêtre supprime la vidéo programmée chez ${reseau}. La publication s'annulera ensuite toute seule.`,
          teinte: "bleu",
        };
      }
      if (cible.erreurCode === CODE_RETRAIT_ECHOUE) {
        return {
          titre: `Encore programmée chez ${reseau}`,
          detail: "Le retrait automatique n'a pas abouti : elle sortira à l'heure prévue. Clique de nouveau sur « Annuler » pour savoir comment la retirer.",
          teinte: "or",
        };
      }
      if (cible.erreurCode === CODE_DEPART_A_L_HEURE) {
        return {
          titre: "Prête à partir",
          detail: `Elle n'est pas programmée d'avance chez ${reseau} : la fenêtre la publiera à l'heure prévue, l'ordinateur doit être allumé.`,
          teinte: "bleu",
        };
      }
      return {
        titre: "Envoyée",
        detail: "Le réseau a reçu la publication. On attend sa confirmation.",
        teinte: "bleu",
      };
    case "PUBLIE":
      if (cible.erreurCode === CODE_ARTICLE_RETIRE) {
        return { titre: "Retirée du site", detail: "L'article a été en ligne, puis retiré : il n'est plus visible sur le site.", teinte: "navy" };
      }
      return {
        titre: "Publiée",
        detail: cible.publieLe
          ? `En ligne depuis le ${formatDateHeure(cible.publieLe, publication.fuseau)}.`
          : "Elle est en ligne.",
        teinte: "vert",
      };
    case "ERREUR":
      return {
        titre: "Échec",
        detail:
          (cible.erreur ?? "").trim() ||
          "L'envoi a échoué sans explication du réseau. Relance-le, ou duplique la publication pour la corriger.",
        teinte: "rouge",
      };
    case "A_PUBLIER_MANUELLEMENT": {
      // Un essai, ou une vidéo à finir : c'est le message du fournisseur qui dit ce qui s'est
      // passé. Aucun rappel par e-mail n'est parti dans ces cas-là.
      const precision = cible.erreurCode ? PRECISIONS_A_LA_MAIN[cible.erreurCode] : undefined;
      if (precision) {
        return { titre: precision.titre, detail: (cible.erreur ?? "").trim() || precision.detail, teinte: "or" };
      }
      return {
        titre: "À publier à la main",
        detail:
          "Le rappel est parti par e-mail. Publie-la toi-même sur le réseau, puis marque-la comme publiée ici.",
        teinte: "or",
      };
    }
    case "ANNULE":
      return { titre: "Annulée", detail: "Elle ne sera pas publiée sur ce canal.", teinte: "navy" };
  }
}

/**
 * Faut-il vérifier le réseau avant de relancer ? (L'envoi a peut-être abouti :
 * relancer à l'aveugle publierait un doublon.)
 */
export function aVerifierAvantRelance(cible: Pick<CibleVue, "statut" | "erreurCode">): boolean {
  return cible.statut === "ERREUR" && cible.erreurCode === "A_VERIFIER";
}

// ───────────────────────── Ce qu'on peut faire ─────────────────────────

type CiblePourGestes = Pick<CibleVue, "statut" | "tentatives"> &
  Partial<Pick<CibleVue, "fournisseur" | "prochaineTentativeLe">>;

type PublicationPourGestes = Pick<PublicationVue, "statut" | "validation" | "verrouillee"> & {
  cibles: readonly CiblePourGestes[];
};

/**
 * Envoi déjà remis au fournisseur mais pas encore en ligne, que l'annulation
 * sait retirer là-bas (même règle que `annuler` du workflow) ; ou envoi en
 * attente d'un nouvel essai, que l'annulation arrête.
 */
export function envoiRetirable(cible: CiblePourGestes): boolean {
  if (cible.statut === "ENVOYE") {
    return cible.fournisseur != null && FOURNISSEURS_AVEC_RETRAIT.includes(cible.fournisseur);
  }
  return cible.statut === "PREPARATION" && cible.prochaineTentativeLe != null;
}

const STATUTS_MODIFIABLES: readonly StatutPublication[] = ["BROUILLON", "PROGRAMME"];

/** Le contenu peut-il encore être modifié ? (Brouillon ou programmée, rien n'est parti.) */
export function estModifiable(publication: Pick<PublicationVue, "statut" | "verrouillee">): boolean {
  return STATUTS_MODIFIABLES.includes(publication.statut) && !publication.verrouillee;
}

/** Un envoi a-t-il déjà été tenté (même en échec, même annulé depuis) ? */
export function envoiTente(publication: PublicationPourGestes): boolean {
  return publication.cibles.some(
    (c) => (c.statut !== "EN_ATTENTE" && c.statut !== "ANNULE") || (c.tentatives ?? 0) > 0,
  );
}

export interface GestesPossibles {
  approuverEnInterne: boolean;
  remettreEnBrouillon: boolean;
  annuler: boolean;
  supprimer: boolean;
}

/**
 * Gestes à proposer selon l'état (le serveur reste juge : ceci évite seulement
 * d'offrir un bouton qui sera refusé).
 */
export function gestesPossibles(publication: PublicationPourGestes): GestesPossibles {
  const tente = envoiTente(publication);
  const { statut, validation } = publication;
  const modifiable = estModifiable(publication);
  return {
    approuverEnInterne:
      modifiable &&
      (validation === "A_ENVOYER" || validation === "EN_ATTENTE" || validation === "MODIFS_DEMANDEES"),
    remettreEnBrouillon: !tente && (statut === "PROGRAMME" || statut === "ANNULE"),
    annuler:
      statut !== "ANNULE" &&
      statut !== "PUBLIE" &&
      publication.cibles.some(
        (c) =>
          c.statut === "EN_ATTENTE" ||
          c.statut === "ERREUR" ||
          c.statut === "A_PUBLIER_MANUELLEMENT" ||
          envoiRetirable(c),
      ),
    supprimer: !tente && (statut === "BROUILLON" || statut === "PROGRAMME" || statut === "ANNULE"),
  };
}

// ───────────────────────── Actions groupées ─────────────────────────

export const ACTIONS_GROUPEES = ["validation", "programmer", "annuler", "supprimer"] as const;
export type ActionGroupee = (typeof ACTIONS_GROUPEES)[number];

export const LIBELLES_ACTION_GROUPEE: Record<ActionGroupee, string> = {
  validation: "Envoyer en validation",
  programmer: "Programmer",
  annuler: "Annuler",
  supprimer: "Supprimer",
};

/** « 2 publications envoyées en validation » */
const FAIT: Record<ActionGroupee, { un: string; plusieurs: string }> = {
  validation: { un: "envoyée en validation", plusieurs: "envoyées en validation" },
  programmer: { un: "programmée", plusieurs: "programmées" },
  annuler: { un: "annulée", plusieurs: "annulées" },
  supprimer: { un: "supprimée", plusieurs: "supprimées" },
};

export interface ResultatUnitaire {
  id: string;
  ok: boolean;
  erreur?: string;
}

export interface CompteRendu {
  /** Phrase de synthèse : ce qui a réussi. */
  resume: string;
  nbReussies: number;
  /** Ce qui a été refusé, avec le nom de la publication et la raison. */
  refus: { id: string; nom: string; raison: string }[];
}

/** Compte rendu d'une action groupée : ce qui a réussi, ce qui a été refusé et pourquoi. */
export function compteRendu(
  action: ActionGroupee,
  resultats: readonly ResultatUnitaire[],
  noms: ReadonlyMap<string, string>,
): CompteRendu {
  const reussies = resultats.filter((r) => r.ok).length;
  const refus = resultats
    .filter((r) => !r.ok)
    .map((r) => ({
      id: r.id,
      nom: noms.get(r.id) ?? "Publication",
      raison: r.erreur ?? "Refusée, sans précision.",
    }));
  const fait = FAIT[action];
  const resume =
    reussies === 0
      ? refus.length === 1
        ? "La publication n'a pas pu être traitée."
        : "Aucune publication n'a pu être traitée."
      : `${pluriel(reussies, "publication")} ${reussies > 1 ? fait.plusieurs : fait.un}.`;
  return { resume, nbReussies: reussies, refus };
}

// ───────────────────────── Boutons de l'éditeur ─────────────────────────

export type GesteEditeur = "enregistrer" | "programmer" | "validation";

export interface ActionsEditeur {
  /** Le bouton mis en avant : un seul par écran. */
  principal: GesteEditeur;
  /** Les autres gestes offerts, dans l'ordre d'affichage. */
  secondaires: GesteEditeur[];
  libelles: Record<GesteEditeur, string>;
}

/**
 * Boutons du bas de l'éditeur selon l'état de la publication.
 *
 *   - le client doit valider et ne l'a pas encore fait : « Envoyer en validation » d'abord ;
 *   - sinon, un brouillon se programme ;
 *   - une publication déjà programmée s'enregistre, simplement.
 *
 * `remiseAZero` : le contenu d'une publication approuvée ou en attente vient
 * d'être modifié ; à l'enregistrement, la validation sera à refaire (règle 3).
 */
export function actionsEditeur(etat: {
  statut: StatutPublication;
  validation: PublicationVue["validation"];
  remiseAZero?: boolean;
}): ActionsEditeur {
  const programmee = etat.statut === "PROGRAMME";
  const validation = etat.remiseAZero ? "A_ENVOYER" : etat.validation;
  const libelles: Record<GesteEditeur, string> = {
    enregistrer: programmee ? "Enregistrer les modifications" : "Enregistrer le brouillon",
    programmer: "Programmer",
    validation: "Envoyer en validation",
  };

  if (validation === "A_ENVOYER" || validation === "MODIFS_DEMANDEES") {
    return {
      principal: "validation",
      secondaires: programmee ? ["enregistrer"] : ["programmer", "enregistrer"],
      libelles,
    };
  }
  if (!programmee) {
    return {
      principal: "programmer",
      secondaires: validation === "NON_REQUISE" ? ["validation", "enregistrer"] : ["enregistrer"],
      libelles,
    };
  }
  return {
    principal: "enregistrer",
    secondaires: validation === "NON_REQUISE" ? ["validation"] : [],
    libelles,
  };
}
