"use client";

import { Loader2, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import type { DroitClient } from "@myc/planner-prisma";
import { useId, useMemo, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

import { inviterUnClient, inviterUnMembre, modifierUnMembre } from "@/app/(app)/planner/equipe/actions";
import { Encart } from "@planner/components/commun/encart";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { NOM_MAX, SchemaEmail } from "@planner/lib/comptes/regles";
import { DESCRIPTIONS_DROIT } from "@planner/lib/labels";
import { LIBELLES_DROIT_COURT } from "@planner/lib/marques/regles";
import { cn } from "@planner/lib/utils";

export interface MarqueAChoisir {
  id: string;
  nom: string;
}

export interface MembreAModifier {
  id: string;
  nom: string;
  email: string;
  role: "ADMIN" | "COLLABORATEUR";
  toutesLesMarques: boolean;
  marqueIds: string[];
}

type RoleEquipe = "ADMIN" | "COLLABORATEUR";
/** À l'invitation seulement : un contact de client, sans mot de passe. */
type RoleChoisi = RoleEquipe | "CLIENT";

const ROLES: { valeur: RoleChoisi; titre: string; detail: string }[] = [
  {
    valeur: "COLLABORATEUR",
    titre: "Community manager",
    detail: "Ses clients : publications, calendrier, statistiques, réponses aux commentaires et connexion des canaux.",
  },
  {
    valeur: "ADMIN",
    titre: "Administrateur",
    detail: "Comme un community manager, et gère en plus l'équipe et les réglages.",
  },
];

const ROLE_CLIENT: (typeof ROLES)[number] = {
  valeur: "CLIENT",
  titre: "Client",
  detail: "Consulte ou valide les publications de son entreprise.",
};

const DROITS: readonly DroitClient[] = ["VALIDATION", "LECTURE"];

const CHOISIR_UN_CLIENT = "Choisis au moins un client pour cette personne.";

const CARTE_CHOIX =
  "flex min-h-11 cursor-pointer items-start gap-3 rounded-[12px] border border-border-strong bg-card px-3 py-2.5 transition-colors hover:bg-navy-50 has-checked:border-navy-700 has-checked:bg-navy-50 has-focus-visible:ring-4 has-focus-visible:ring-navy-100 has-disabled:cursor-not-allowed has-disabled:opacity-60";
const PUCE = "mt-0.5 size-[18px] shrink-0 accent-navy-700";

/**
 * Fenêtre « Inviter un membre » (sans `membre`) ou « Modifier » (avec).
 *
 * Nom, adresse e-mail, rôle, puis l'accès aux clients pour un collaborateur :
 * tous, ou une liste choisie. L'adresse ne se change pas après l'invitation.
 *
 * À l'invitation, un troisième rôle, « Client » : la personne ne voit que les
 * clients cochés, pour valider ou seulement consulter, et entre par un lien
 * reçu par e-mail. Un compte de l'équipe ne devient pas un client : ce rôle
 * n'est pas proposé à la modification.
 */
export function DialogueMembre({
  ouvert,
  onFermer,
  marques,
  membre,
  estMoi = false,
}: {
  ouvert: boolean;
  onFermer(): void;
  marques: MarqueAChoisir[];
  membre?: MembreAModifier;
  /** La personne modifie son propre compte : son rôle ne se change pas. */
  estMoi?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [enCours, lancer] = useTransition();

  const [nom, setNom] = useState(membre?.nom ?? "");
  const [email, setEmail] = useState(membre?.email ?? "");
  const [role, setRole] = useState<RoleChoisi>(membre?.role ?? "COLLABORATEUR");
  const [droit, setDroit] = useState<DroitClient>("VALIDATION");
  const [toutes, setToutes] = useState(membre?.toutesLesMarques ?? true);
  const [choisies, setChoisies] = useState<string[]>(membre?.marqueIds ?? []);
  const [erreurs, setErreurs] = useState<{ nom?: string; email?: string; clients?: string }>({});
  const [erreur, setErreur] = useState<string | null>(null);

  // Un client archivé déjà attribué reste dans la liste, pour pouvoir le retirer.
  const liste = useMemo(() => [...marques].sort((a, b) => a.nom.localeCompare(b.nom, "fr")), [marques]);

  function basculer(marqueId: string, coche: boolean) {
    setChoisies((actuelles) =>
      coche ? [...new Set([...actuelles, marqueId])] : actuelles.filter((m) => m !== marqueId),
    );
    setErreurs((e) => ({ ...e, clients: undefined }));
  }

  function envoyer(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    const client = role === "CLIENT";
    const restreint = role === "COLLABORATEUR" && !toutes;
    const problemes: typeof erreurs = {};
    if (nom.trim() === "") problemes.nom = "Le nom est obligatoire.";
    if (!membre) {
      const adresse = SchemaEmail.safeParse(email);
      if (!adresse.success) problemes.email = adresse.error.issues[0]?.message;
    }
    if (client && choisies.length === 0) problemes.clients = CHOISIR_UN_CLIENT;
    setErreurs(problemes);
    setErreur(null);
    if (Object.keys(problemes).length > 0) {
      // Le premier champ à corriger reprend le curseur.
      const premier = problemes.nom ? "nom" : problemes.email ? "email" : null;
      if (premier) document.getElementById(`${id}-${premier}`)?.focus();
      return;
    }

    const adresse = email.trim().toLowerCase();
    lancer(async () => {
      let message = membre ? "Modifications enregistrées." : `Invitation envoyée à ${adresse}.`;
      let resultat: { ok: true } | { ok: false; erreur: string };
      if (role === "CLIENT") {
        const invitation = await inviterUnClient({ nom, email, droit, marqueIds: choisies });
        if (invitation.ok && invitation.dejaSuivis > 0) {
          message += ` Cette personne suivait déjà ${invitation.dejaSuivis} des clients cochés.`;
        }
        resultat = invitation;
      } else {
        const commun = {
          nom,
          role,
          toutesLesMarques: role === "ADMIN" ? true : toutes,
          marqueIds: restreint ? choisies : [],
        };
        resultat = membre
          ? await modifierUnMembre({ userId: membre.id, ...commun })
          : await inviterUnMembre({ email, ...commun });
      }
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        // Le compte a pu être créé même si l'e-mail n'est pas parti.
        router.refresh();
        return;
      }
      toast.success(message);
      router.refresh();
      onFermer();
    });
  }

  const client = role === "CLIENT";
  const restreint = role === "COLLABORATEUR" && !toutes;
  // Le rôle Client n'existe qu'à l'invitation.
  const roles = membre ? ROLES : [...ROLES, ROLE_CLIENT];

  const listeClients = (titre: string, vide: string) => (
    <div>
      <p id={`${id}-clients-titre`} className={CLASSE_LIBELLE}>
        {titre}{" "}
        <span className="font-medium text-muted-foreground">
          ({choisies.length} sur {liste.length})
        </span>
      </p>
      {liste.length === 0 ? (
        <Encart teinte="or">{vide}</Encart>
      ) : (
        <ul
          aria-labelledby={`${id}-clients-titre`}
          aria-describedby={erreurs.clients ? `${id}-clients-erreur` : undefined}
          className={cn(
            "max-h-56 overflow-y-auto rounded-[12px] border bg-card p-1",
            erreurs.clients ? "border-alert-500" : "border-border-strong",
          )}
        >
          {liste.map((m) => (
            <li key={m.id}>
              <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-[9px] px-2.5 py-1.5 text-sm font-medium hover:bg-navy-50 has-focus-visible:bg-navy-50">
                <input
                  type="checkbox"
                  checked={choisies.includes(m.id)}
                  onChange={(e) => basculer(m.id, e.target.checked)}
                  className="size-[18px] shrink-0 accent-navy-700"
                />
                <span className="min-w-0 break-words">{m.nom}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {erreurs.clients && (
        <p id={`${id}-clients-erreur`} role="alert" className={CLASSE_ERREUR_CHAMP}>
          {erreurs.clients}
        </p>
      )}
    </div>
  );

  return (
    <Dialog
      open={ouvert}
      onOpenChange={(etat) => {
        if (!etat && !enCours) onFermer();
      }}
    >
      <DialogContent className="flex flex-col gap-0 overflow-hidden rounded-[20px] p-0 sm:max-w-lg">
        <form onSubmit={envoyer} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0 gap-1.5 p-5 pr-12 sm:p-6 sm:pr-12">
            <DialogTitle className="font-display text-xl leading-tight font-extrabold tracking-[-0.02em]">
              {membre ? `Modifier ${membre.nom}` : "Inviter un membre"}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {membre
                ? "Le changement s'applique tout de suite, sans que la personne ait à se reconnecter."
                : client
                  ? "La personne reçoit un e-mail avec un lien pour entrer dans son espace, sans mot de passe à retenir. Le lien reste valable 7 jours."
                  : "La personne reçoit un e-mail pour choisir son mot de passe. Le lien reste valable 7 jours."}
            </DialogDescription>
          </DialogHeader>

          {/* Seul le milieu défile : le titre et les boutons restent visibles. */}
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 sm:px-6 sm:pb-6">
            <div>
              <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
                Nom
              </label>
              <input
                id={`${id}-nom`}
                type="text"
                autoComplete="off"
                required
                maxLength={NOM_MAX}
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                aria-invalid={erreurs.nom ? "true" : undefined}
                aria-describedby={erreurs.nom ? `${id}-nom-erreur` : undefined}
                className={CLASSE_CHAMP}
                placeholder="Prénom Nom"
              />
              {erreurs.nom && (
                <p id={`${id}-nom-erreur`} role="alert" className={CLASSE_ERREUR_CHAMP}>
                  {erreurs.nom}
                </p>
              )}
            </div>

            <div>
              <label htmlFor={`${id}-email`} className={CLASSE_LIBELLE}>
                Adresse e-mail
              </label>
              <input
                id={`${id}-email`}
                type="email"
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                disabled={!!membre}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={erreurs.email ? "true" : undefined}
                aria-describedby={
                  erreurs.email ? `${id}-email-erreur` : membre ? `${id}-email-aide` : undefined
                }
                className={CLASSE_CHAMP}
                placeholder={client ? "prenom@entreprise.ch" : "prenom@makeyourcom.ch"}
              />
              {erreurs.email && (
                <p id={`${id}-email-erreur`} role="alert" className={CLASSE_ERREUR_CHAMP}>
                  {erreurs.email}
                </p>
              )}
              {membre && (
                <p id={`${id}-email-aide`} className={CLASSE_AIDE}>
                  L&apos;adresse sert à se connecter : elle ne se change pas.
                </p>
              )}
            </div>

            <fieldset disabled={estMoi}>
              <legend className={CLASSE_LIBELLE}>Rôle</legend>
              {/* Trois rôles à l'invitation : l'un sous l'autre, pour que chaque explication se lise. */}
              <div className={cn("grid gap-2", roles.length === 2 && "sm:grid-cols-2")}>
                {roles.map((r) => (
                  <label key={r.valeur} className={CARTE_CHOIX}>
                    <input
                      type="radio"
                      name={`${id}-role`}
                      value={r.valeur}
                      checked={role === r.valeur}
                      onChange={() => {
                        setRole(r.valeur);
                        setErreurs((e) => ({ ...e, clients: undefined }));
                      }}
                      className={PUCE}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-foreground">{r.titre}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        {r.detail}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {estMoi && (
                <p className={CLASSE_AIDE}>
                  Tu ne peux pas changer ton propre rôle : un autre administrateur doit le faire.
                </p>
              )}
            </fieldset>

            {client ? (
              <>
                <fieldset>
                  <legend className={CLASSE_LIBELLE}>Ce que cette personne peut faire</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {DROITS.map((d) => (
                      <label key={d} className={CARTE_CHOIX}>
                        <input
                          type="radio"
                          name={`${id}-droit`}
                          value={d}
                          checked={droit === d}
                          onChange={() => setDroit(d)}
                          className={PUCE}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-foreground">
                            {LIBELLES_DROIT_COURT[d]}
                          </span>
                          <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                            {DESCRIPTIONS_DROIT[d]}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div>
                  {listeClients(
                    "Clients de cette personne",
                    "Aucun client n'existe encore. Crée d'abord un client, puis invite son contact.",
                  )}
                  <p className={CLASSE_AIDE}>
                    Elle ne voit que les clients cochés. Le droit se change ensuite sur la fiche de
                    chaque client.
                  </p>
                </div>
              </>
            ) : role === "COLLABORATEUR" ? (
              <fieldset>
                <legend className={CLASSE_LIBELLE}>Accès aux clients</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className={CARTE_CHOIX}>
                    <input
                      type="radio"
                      name={`${id}-acces`}
                      checked={toutes}
                      onChange={() => setToutes(true)}
                      className={PUCE}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-foreground">Tous les clients</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        Y compris ceux qui arriveront plus tard.
                      </span>
                    </span>
                  </label>
                  <label className={CARTE_CHOIX}>
                    <input
                      type="radio"
                      name={`${id}-acces`}
                      checked={!toutes}
                      onChange={() => setToutes(false)}
                      className={PUCE}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-foreground">
                        Certains clients
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        La personne ne voit que ceux que tu coches.
                      </span>
                    </span>
                  </label>
                </div>

                {restreint && (
                  <div className="mt-3">
                    {listeClients(
                      "Clients attribués",
                      "Aucun client n'existe encore. Tu pourras en attribuer plus tard.",
                    )}
                    {choisies.length === 0 && liste.length > 0 && (
                      <p className={CLASSE_AIDE}>
                        Aucun client coché : la personne ne verra rien tant que tu ne lui en
                        attribues pas. Tu peux le faire plus tard, avec « Modifier ».
                      </p>
                    )}
                  </div>
                )}
              </fieldset>
            ) : (
              <p className={cn(CLASSE_AIDE, "mt-0")}>
                Un administrateur a toujours accès à tous les clients.
              </p>
            )}

            {erreur && (
              <Encart teinte="rouge" alerte>
                {erreur}
              </Encart>
            )}
          </div>

          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-navy-50/60 p-4 sm:flex-row sm:justify-end sm:px-6">
            <Button type="button" variant="outline" size="lg" onClick={onFermer} disabled={enCours}>
              Annuler
            </Button>
            <Button type="submit" size="lg" disabled={enCours}>
              {enCours ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                !membre && <Send aria-hidden="true" />
              )}
              {enCours
                ? membre
                  ? "Enregistrement…"
                  : "Envoi de l'invitation…"
                : membre
                  ? "Enregistrer"
                  : "Envoyer l'invitation"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
