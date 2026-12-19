/**
 * Onglet « Accès » de la fiche client — bloc « Équipe » (contrat section 30).
 * Vue en lecture seule de l'agence qui a accès à ce client : les
 * administrateurs (qui voient tous les clients) et les collaborateurs à qui ce
 * client est attribué, chacun avec son rôle et son état de connexion. La
 * gestion se fait sur la page Équipe : d'où le lien « Gérer l'équipe ». L'œil
 * d'un collaborateur ouvre le Planner tel qu'il le voit (section 21).
 * Complète les contacts du client pour une vue complète de « qui a accès ».
 */
import { ArrowRight, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { PuceRole } from "@planner/components/clients/puce-role";
import { AvatarInitiales, teintePourRole } from "@planner/components/commun/avatar-initiales";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { BoutonVoirComme } from "@planner/components/equipe/bouton-voir-comme";
import { buttonVariants } from "@planner/components/ui/button";
import type { CompteEquipe } from "@planner/lib/comptes";
import { formatDate, pluriel } from "@planner/lib/format";

/** Une ligne d'état : chip facultatif + phrase de connexion. */
function etatConnexion(membre: CompteEquipe): { chip: string | null; ligne: string } {
  if (membre.bloque) return { chip: "Compte bloqué", ligne: "Débloque-le depuis la page Équipe." };
  if (membre.invitationEnAttente) {
    return {
      chip: membre.invitationNonPartie
        ? "E-mail non parti"
        : membre.invitationExpiree
          ? "Invitation expirée"
          : "Invitation en attente",
      ligne: "Ne s'est pas encore connecté",
    };
  }
  if (membre.derniereConnexionLe) {
    return { chip: null, ligne: `Dernière connexion le ${formatDate(membre.derniereConnexionLe)}` };
  }
  return { chip: null, ligne: "Ne s'est pas encore connecté" };
}

export function SectionEquipeAcces({
  marqueId,
  membres,
  erreurLecture,
}: {
  marqueId: string;
  membres: CompteEquipe[];
  erreurLecture: string | null;
}) {
  const lienEquipe = (
    <Link href="/planner/equipe" className={buttonVariants({ variant: "outline", size: "lg" })}>
      Gérer l&apos;équipe
      <ArrowRight aria-hidden="true" />
    </Link>
  );

  return (
    <CarteSection
      titre="Équipe"
      icone={ShieldCheck}
      teinte="bleu"
      description={
        erreurLecture || membres.length === 0
          ? "L'agence qui prépare et publie pour ce client."
          : `${pluriel(membres.length, "personne de l'agence", "personnes de l'agence")} sur ce client`
      }
      action={membres.length > 0 && !erreurLecture ? lienEquipe : undefined}
    >
      {erreurLecture ? (
        <Encart teinte="or" alerte titre="L'équipe ne peut pas être affichée pour l'instant">
          {erreurLecture}
        </Encart>
      ) : membres.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Personne de l&apos;agence n&apos;est encore rattaché à ce client. Attribue-le à un
          community manager depuis la page Équipe.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {membres.map((membre) => {
            const etat = etatConnexion(membre);
            return (
              <li
                key={membre.id}
                className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 md:flex-row md:items-center"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <AvatarInitiales nom={membre.nom} teinte={teintePourRole(membre.role)} taille={40} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="min-w-0 text-[15px] leading-snug font-extrabold break-words text-foreground">
                        {membre.nom}
                      </p>
                      <PuceRole role={membre.role} />
                      {etat.chip && (
                        <span className="inline-flex h-5 items-center rounded-full bg-gold-50 px-2 text-[11px] font-bold text-gold-700">
                          {etat.chip}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[13px] font-medium text-muted-foreground">{membre.email}</p>
                    <p className="text-xs text-muted-foreground">{etat.ligne}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 md:justify-end">
                  <p className="text-xs font-semibold text-muted-foreground md:text-right">
                    {membre.toutesLesMarques ? "Accès à tous les clients" : "Accès à ce client"}
                  </p>
                  {/* Un administrateur voit la même chose que toi : pas d'œil. */}
                  {membre.role === "COLLABORATEUR" && membre.actif && (
                    <BoutonVoirComme userId={membre.id} nom={membre.nom} marqueId={marqueId} />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </CarteSection>
  );
}
