"use client";

/**
 * Carte d'un client dans la liste /clients : avatar, nom, réseaux, canaux synchronisés,
 * ce qui est programmé, ce qui attend le client, et un signal quand un canal
 * est à reconnecter. Toute la carte mène à la fiche.
 *
 * La ligne du bas n'apparaît que s'il y a quelque chose à dire : avec une
 * vingtaine de clients, ceux qui ont de l'activité ressortent d'eux-mêmes.
 *
 * Pour l'administrateur, un interrupteur « Tout est configuré » qu'il actionne
 * lui-même : cadre vert quand c'est fait, rouge sinon (contrat, section 78).
 */
import { Archive, CalendarClock, Hourglass, Megaphone, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";

import { changerConfigure } from "@/app/(app)/planner/clients/actions";
import { MenuRubriqueClient } from "@planner/components/clients/menu-rubrique-client";
import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { PastillesReseaux } from "@planner/components/commun/pastille-reseau";
import { Switch } from "@planner/components/ui/switch";
import { pluriel } from "@planner/lib/format";
import type { ClientCarte } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";

export function CarteClient({
  client,
  groupes,
}: {
  client: ClientCarte;
  groupes: readonly string[];
}) {
  const [configure, montrerConfigure] = useOptimistic(client.archive ? null : client.configure);
  const [, demarrer] = useTransition();

  function basculer(oui: boolean) {
    demarrer(async () => {
      montrerConfigure(oui);
      const resultat = await changerConfigure({ id: client.id, configure: oui });
      if (!resultat.ok) toast.error(resultat.erreur);
    });
  }

  const aReconnecter =
    client.nbCanauxAReconnecter > 0
      ? pluriel(client.nbCanauxAReconnecter, "canal à reconnecter", "canaux à reconnecter")
      : null;
  const avecPied = client.archive || client.nbProgrammees > 0;
  const synchro = `${pluriel(client.nbCanauxSynchronises, "canal synchronisé", "canaux synchronisés")} sur ${client.nbCanaux}${
    client.nbCanauxASynchroniser > 0 ? `, ${client.nbCanauxASynchroniser} à synchroniser` : ""
  }`;

  return (
    <div className="relative h-full">
      <Link
        href={`/planner/clients/${client.id}`}
        className={cn(
          "group flex h-full min-w-0 flex-col justify-center gap-3 rounded-[16px] border border-border bg-card p-4 shadow-arena transition-colors outline-none hover:border-border-strong hover:bg-navy-50/40 focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100",
          client.archive && "bg-card/60",
          configure === true && "border-win-500 ring-1 ring-win-500 hover:border-win-500",
          configure === false && "border-coral-500 ring-1 ring-coral-500 hover:border-coral-500",
        )}
      >
      <div className="flex min-w-0 items-center gap-3 pr-9">
        <AvatarMarque marque={client} taille={44} className={cn(client.archive && "opacity-60")} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] leading-snug font-extrabold text-foreground">{client.nom}</p>
          <div className="mt-1 flex min-h-5 items-center gap-2">
            {client.reseaux.length > 0 ? (
              <>
                <PastillesReseaux reseaux={client.reseaux} max={7} />
                {/* Canaux sur lesquels le Planner publie lui-même, sur le total : vert quand il ne reste rien à synchroniser. */}
                <span
                  title={synchro}
                  className={cn(
                    "shrink-0 text-xs font-bold whitespace-nowrap",
                    client.nbCanauxSynchronises > 0 && client.nbCanauxASynchroniser === 0 ? "text-win-700" : "text-muted-foreground",
                  )}
                >
                  {`${client.nbCanauxSynchronises}/${client.nbCanaux} synchro`}
                  <span className="sr-only">{` (${synchro})`}</span>
                </span>
              </>
            ) : (
              !client.googleAds && (
                <span className="truncate text-xs font-medium text-muted-foreground">
                  Aucun canal pour l&apos;instant
                </span>
              )
            )}
            {client.googleAds && (
              <span title="Google Ads est relié" className="inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap text-win-700">
                <Megaphone aria-hidden="true" className="size-3.5" />
                <span className={client.reseaux.length > 0 ? "sr-only" : undefined}>Google Ads</span>
              </span>
            )}
          </div>
        </div>
        {aReconnecter && (
          <span
            role="img"
            aria-label={aReconnecter}
            title={aReconnecter}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-gold-50 text-gold-700"
          >
            <TriangleAlert aria-hidden="true" className="size-4" />
          </span>
        )}
      </div>

      {avecPied && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-3 pr-9 text-xs font-bold">
          {client.archive ? (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Archive aria-hidden="true" className="size-3.5" />
              Archivé
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-foreground">
                <CalendarClock aria-hidden="true" className="size-3.5 text-info-700" />
                {pluriel(client.nbProgrammees, "programmée", "programmées")}
              </span>
              {client.nbEnAttente > 0 && (
                <span className="inline-flex items-center gap-1.5 text-gold-700">
                  <Hourglass aria-hidden="true" className="size-3.5" />
                  {client.nbEnAttente} en attente du client
                </span>
              )}
            </>
          )}
        </div>
      )}
      </Link>
      <div className="absolute top-2 right-2">
        <MenuRubriqueClient client={client} groupes={groupes} />
      </div>
      {configure !== null && (
        <Switch
          size="sm"
          checked={configure}
          onCheckedChange={basculer}
          aria-label={`Tout est configuré pour « ${client.nom} »`}
          title={configure ? "Tout est configuré" : "Pas encore tout configuré"}
          className="absolute right-2.5 bottom-3 after:-inset-x-2 after:-top-1 after:-bottom-3 data-unchecked:bg-coral-500"
        />
      )}
    </div>
  );
}
