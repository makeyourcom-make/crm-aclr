"use client";

/**
 * Onglet « Accès » de la fiche d'un client : les contacts du client qui ont
 * accès à leur espace. Une seule fenêtre « Inviter une personne » (contrat
 * section 30), le même choix de rôle que la page Équipe — Collaborateur,
 * Administrateur, Client — scopé à ce client. Un collaborateur ne voit que le
 * rôle « Client » (il ne peut inviter que des contacts) ; le serveur revérifie.
 * On gère aussi : changer le droit d'un contact (valider ou lecture seule),
 * renvoyer une invitation, retirer, et (administrateur) voir son espace tel
 * qu'il le voit : l'œil, section 21.
 */
import type { DroitClient } from "@myc/planner-prisma";
import { Loader2, MailPlus, Send, UserMinus, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  changerDroitContact,
  inviterContactClient,
  renvoyerInvitationContact,
  retirerContactClient,
} from "@/app/(app)/planner/clients/actions";
import { inviterUnMembre } from "@/app/(app)/planner/equipe/actions";
import { ChoixExplique } from "@planner/components/clients/champs";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { PuceRole } from "@planner/components/clients/puce-role";
import { AvatarInitiales } from "@planner/components/commun/avatar-initiales";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import {
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE_PETITE,
} from "@planner/components/commun/styles-formulaire";
import { BoutonVoirComme } from "@planner/components/equipe/bouton-voir-comme";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import type { ContactVue } from "@planner/lib/comptes";
import { NOM_MAX, SchemaEmail } from "@planner/lib/comptes/regles";
import { formatDate, pluriel } from "@planner/lib/format";
import { DESCRIPTIONS_DROIT } from "@planner/lib/labels";
import { LIBELLES_DROIT_COURT } from "@planner/lib/marques/regles";
import { cn } from "@planner/lib/utils";

const DROITS: readonly DroitClient[] = ["VALIDATION", "LECTURE"];

interface SectionContactsProps {
  marqueId: string;
  nomClient: string;
  contacts: ContactVue[];
  /** L'acteur est administrateur : la fenêtre propose aussi les rôles Collaborateur et Administrateur. */
  estAdmin: boolean;
  /** Client archivé : ses contacts ne le voient plus, il n'y a rien à regarder. */
  archive: boolean;
  /** Message à afficher si la liste n'a pas pu être lue. */
  erreurLecture: string | null;
}

export function SectionContacts({
  marqueId,
  nomClient,
  contacts,
  estAdmin,
  archive,
  erreurLecture,
}: SectionContactsProps) {
  const [invitationOuverte, setInvitationOuverte] = useState(false);
  const [aRetirer, setARetirer] = useState<ContactVue | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [, demarrer] = useTransition();

  function lancer(
    userId: string,
    geste: () => Promise<{ ok: true; avertissement?: string } | { ok: false; erreur: string }>,
    succes: string,
  ) {
    setOccupe(userId);
    demarrer(async () => {
      const resultat = await geste();
      setOccupe(null);
      if (!resultat.ok) toast.error(resultat.erreur);
      else if (resultat.avertissement) toast.warning(resultat.avertissement);
      else toast.success(succes);
    });
  }

  const boutonInviter = (
    <Button type="button" size="lg" onClick={() => setInvitationOuverte(true)}>
      <UserPlus aria-hidden="true" />
      {estAdmin ? "Inviter une personne" : "Inviter un contact"}
    </Button>
  );

  return (
    <div className="space-y-5">
      <CarteSection
        titre="Contacts"
        icone={Users}
        teinte="violet"
        description={
          contacts.length === 0
            ? "Les personnes du client qui consultent ou valident ses publications."
            : `${pluriel(contacts.length, "personne a", "personnes ont")} accès à l'espace de ce client`
        }
        action={contacts.length > 0 && !erreurLecture ? boutonInviter : undefined}
      >
        {erreurLecture ? (
          <Encart teinte="or" alerte titre="Les contacts ne peuvent pas être affichés pour l'instant">
            {erreurLecture}
          </Encart>
        ) : contacts.length === 0 ? (
          <EtatVide
            icone={MailPlus}
            teinte="violet"
            titre="Aucun contact pour l'instant"
            description="Invite la personne qui valide les publications chez ce client : elle reçoit un e-mail avec un lien pour entrer, sans mot de passe."
            action={boutonInviter}
          />
        ) : (
          <ul className="divide-y divide-border">
            {contacts.map((contact) => {
              const enCours = occupe === contact.userId;
              return (
                <li
                  key={contact.userId}
                  className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 md:flex-row md:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <AvatarInitiales nom={contact.nom} teinte="violet" taille={40} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="min-w-0 text-[15px] leading-snug font-extrabold break-words text-foreground">
                          {contact.nom}
                        </p>
                        <PuceRole role="CLIENT" />
                        {contact.invitationEnAttente && (
                          <span className="inline-flex h-5 items-center rounded-full bg-gold-50 px-2 text-[11px] font-bold text-gold-700">
                            {contact.invitationNonPartie ? "E-mail non parti" : "Invitation en attente"}
                          </span>
                        )}
                        {!contact.actif && (
                          <span className="inline-flex h-5 items-center rounded-full bg-navy-100 px-2 text-[11px] font-bold text-navy-700">
                            Compte désactivé
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[13px] font-medium text-muted-foreground">{contact.email}</p>
                      <p className="text-xs text-muted-foreground">
                        {contact.derniereConnexionLe
                          ? `Dernière connexion le ${formatDate(contact.derniereConnexionLe)}`
                          : "Ne s'est pas encore connecté"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    <label htmlFor={`droit-${contact.userId}`} className="sr-only">
                      Droit de {contact.nom}
                    </label>
                    <select
                      id={`droit-${contact.userId}`}
                      value={contact.droit}
                      disabled={enCours}
                      onChange={(e) => {
                        const droit = e.target.value as DroitClient;
                        lancer(
                          contact.userId,
                          () => changerDroitContact({ marqueId, userId: contact.userId, droit }),
                          `${contact.nom} : ${LIBELLES_DROIT_COURT[droit].toLowerCase()}.`,
                        );
                      }}
                      className={cn(CLASSE_LISTE_PETITE, "h-10 w-auto")}
                    >
                      {DROITS.map((droit) => (
                        <option key={droit} value={droit}>
                          {LIBELLES_DROIT_COURT[droit]}
                        </option>
                      ))}
                    </select>
                    {contact.invitationEnAttente && (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-10"
                        disabled={enCours}
                        onClick={() =>
                          lancer(
                            contact.userId,
                            () => renvoyerInvitationContact({ marqueId, userId: contact.userId }),
                            `Invitation renvoyée à ${contact.email}.`,
                          )
                        }
                      >
                        {enCours ? (
                          <Loader2 aria-hidden="true" className="animate-spin" />
                        ) : (
                          <Send aria-hidden="true" />
                        )}
                        Renvoyer l&apos;invitation
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-10 text-muted-foreground"
                      disabled={enCours}
                      onClick={() => setARetirer(contact)}
                    >
                      <UserMinus aria-hidden="true" />
                      Retirer
                      <span className="sr-only"> {contact.nom}</span>
                    </Button>
                    {estAdmin && contact.actif && !archive && (
                      <BoutonVoirComme userId={contact.userId} nom={contact.nom} marqueId={marqueId} />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CarteSection>

      {invitationOuverte && (
        <DialogueInvitation
          marqueId={marqueId}
          nomClient={nomClient}
          estAdmin={estAdmin}
          onFermer={() => setInvitationOuverte(false)}
        />
      )}

      <DialogueConfirmation
        ouvert={aRetirer !== null}
        onOuvertChange={(ouvert) => {
          if (!ouvert) setARetirer(null);
        }}
        titre={aRetirer ? `Retirer ${aRetirer.nom} ?` : "Retirer ce contact ?"}
        libelleConfirmer="Retirer le contact"
        libelleEnCours="Retrait…"
        destructif
        onConfirmer={async () => {
          if (!aRetirer) return null;
          const resultat = await retirerContactClient({ marqueId, userId: aRetirer.userId });
          if (!resultat.ok) return resultat.erreur;
          toast.success("Contact retiré.");
          return null;
        }}
      >
        <p>
          Cette personne ne pourra plus voir ni valider les publications de {nomClient}. Ses
          commentaires et ses validations passées restent dans l&apos;historique. Tu pourras la
          réinviter plus tard.
        </p>
      </DialogueConfirmation>
    </div>
  );
}

type RoleAcces = "COLLABORATEUR" | "ADMIN" | "CLIENT";

const ROLE_CLIENT = {
  valeur: "CLIENT" as const,
  titre: "Client",
  detail: "Consulte ou valide les publications de ce client, sans mot de passe.",
};

/**
 * Fenêtre « Inviter une personne » (contrat section 30), scopée à ce client.
 * Un administrateur choisit entre Collaborateur, Administrateur et Client ; un
 * collaborateur ne voit que « Client » (il ne peut inviter que des contacts).
 * Le rôle « Client » avec le droit « Lecture » est le lecteur : il consulte sans
 * rien valider. Chaque rôle réutilise l'action existante — le serveur revérifie
 * les permissions.
 */
function DialogueInvitation({
  marqueId,
  nomClient,
  estAdmin,
  onFermer,
}: {
  marqueId: string;
  nomClient: string;
  estAdmin: boolean;
  onFermer(): void;
}) {
  const id = useId();
  const router = useRouter();
  const [nom, setNom] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RoleAcces>("CLIENT");
  const [droit, setDroit] = useState<DroitClient>("VALIDATION");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  const client = role === "CLIENT";
  const roles: { valeur: RoleAcces; titre: string; detail: string }[] = estAdmin
    ? [
        {
          valeur: "COLLABORATEUR",
          titre: "Community manager",
          detail: `Accès à ce client (${nomClient}) : publications, calendrier, statistiques, réponses aux commentaires et connexion des canaux.`,
        },
        {
          valeur: "ADMIN",
          titre: "Administrateur",
          detail: "Accès à tous les clients, et gère en plus l'équipe et les réglages.",
        },
        ROLE_CLIENT,
      ]
    : [ROLE_CLIENT];

  function envoyer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (nom.trim() === "") {
      setErreur("Indique le nom de la personne.");
      return;
    }
    const adresse = SchemaEmail.safeParse(email);
    if (!adresse.success) {
      setErreur(adresse.error.issues[0]?.message ?? "Indique une adresse e-mail valide.");
      return;
    }
    setErreur(null);
    demarrer(async () => {
      const resultat = client
        ? await inviterContactClient({ marqueId, nom, email, droit })
        : await inviterUnMembre({
            nom,
            email,
            role,
            toutesLesMarques: role === "ADMIN",
            marqueIds: role === "COLLABORATEUR" ? [marqueId] : [],
          });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        // Le compte a pu être créé même si l'e-mail n'est pas parti.
        router.refresh();
        return;
      }
      if ("avertissement" in resultat && resultat.avertissement) {
        toast.warning(resultat.avertissement);
      } else {
        toast.success(`Invitation envoyée à ${email.trim().toLowerCase()}.`);
      }
      router.refresh();
      onFermer();
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(ouvrir) => {
        if (!ouvrir && !enCours) onFermer();
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <form className="grid gap-4" onSubmit={envoyer} noValidate>
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-tight font-extrabold">
              {estAdmin ? "Inviter une personne" : "Inviter un contact"}
            </DialogTitle>
            <DialogDescription>
              {client
                ? `La personne reçoit un e-mail avec un lien pour entrer dans l'espace de ${nomClient}. Elle n'a pas de mot de passe à retenir.`
                : "La personne reçoit un e-mail pour choisir son mot de passe. Le lien reste valable 7 jours."}
            </DialogDescription>
          </DialogHeader>

          <div>
            <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
              Prénom et nom
            </label>
            <input
              id={`${id}-nom`}
              type="text"
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              maxLength={NOM_MAX}
              autoComplete="off"
              autoFocus
              required
              disabled={enCours}
              className={CLASSE_CHAMP}
              placeholder="Prénom Nom"
            />
          </div>

          <div>
            <label htmlFor={`${id}-email`} className={CLASSE_LIBELLE}>
              Adresse e-mail
            </label>
            <input
              id={`${id}-email`}
              type="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={254}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              disabled={enCours}
              className={CLASSE_CHAMP}
              placeholder={client ? "prenom@entreprise.ch" : "prenom@makeyourcom.ch"}
            />
          </div>

          {estAdmin && (
            <ChoixExplique<RoleAcces>
              nom={`${id}-role`}
              legende="Rôle"
              valeur={role}
              onChange={setRole}
              disabled={enCours}
              options={roles}
            />
          )}

          {client && (
            <ChoixExplique<DroitClient>
              nom={`${id}-droit`}
              legende="Ce que cette personne peut faire"
              valeur={droit}
              onChange={setDroit}
              disabled={enCours}
              options={DROITS.map((valeur) => ({
                valeur,
                titre: LIBELLES_DROIT_COURT[valeur],
                detail: DESCRIPTIONS_DROIT[valeur],
              }))}
            />
          )}

          {erreur && (
            <Encart teinte="rouge" alerte>
              {erreur}
            </Encart>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={onFermer}>
              Annuler
            </Button>
            <Button type="submit" size="lg" disabled={enCours}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              {enCours ? "Envoi…" : "Envoyer l'invitation"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
