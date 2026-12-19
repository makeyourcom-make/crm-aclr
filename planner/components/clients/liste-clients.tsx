"use client";

/**
 * Liste des clients : recherche par nom (immédiate, sans aller-retour),
 * interrupteur pour montrer les clients archivés, cartes rangées par groupe.
 */
import { Building2, Search, SearchX, X } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { CarteClient } from "@planner/components/clients/carte-client";
import { DialogueNouveauClient } from "@planner/components/clients/dialogue-nouveau-client";
import { TitreRubrique } from "@planner/components/clients/titre-rubrique";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { CLASSE_CHAMP } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { Switch } from "@planner/components/ui/switch";
import { pluriel } from "@planner/lib/format";
import { filtrerClients, grouperClients } from "@planner/lib/marques/regles";
import type { ClientCarte } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";

interface ListeClientsProps {
  clients: ClientCarte[];
  groupes: readonly string[];
  rechercheInitiale?: string;
}

export function ListeClients({ clients, groupes, rechercheInitiale = "" }: ListeClientsProps) {
  const id = useId();
  const [recherche, setRecherche] = useState(rechercheInitiale);
  const [avecArchives, setAvecArchives] = useState(false);

  const nbArchives = clients.filter((c) => c.archive).length;
  const visibles = useMemo(
    () => filtrerClients(clients, recherche, avecArchives),
    [clients, recherche, avecArchives],
  );
  const parGroupe = useMemo(() => grouperClients(visibles), [visibles]);
  const avecTitres = parGroupe.some((g) => g.groupe !== null);

  if (clients.length === 0) {
    return (
      <EtatVide
        icone={Building2}
        teinte="bleu"
        titre="Aucun client pour l'instant"
        description="Crée ton premier client, puis ajoute ses canaux : tu pourras préparer ses publications tout de suite."
        action={<DialogueNouveauClient groupes={groupes} variante="default" />}
      />
    );
  }

  const recherchePropre = recherche.trim();
  const resume =
    visibles.length === 0
      ? "Aucun client ne correspond."
      : recherchePropre
        ? `${pluriel(visibles.length, "client trouvé", "clients trouvés")}.`
        : `${pluriel(visibles.length, "client")}.`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <label htmlFor={`${id}-recherche`} className="sr-only">
            Rechercher un client
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            id={`${id}-recherche`}
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher un client"
            autoComplete="off"
            className={cn(CLASSE_CHAMP, "pr-11 pl-9 [&::-webkit-search-cancel-button]:hidden")}
          />
          {recherche !== "" && (
            <button
              type="button"
              onClick={() => setRecherche("")}
              aria-label="Effacer la recherche"
              className="absolute top-1/2 right-0.5 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:text-foreground"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>

        {nbArchives > 0 && (
          <div className="flex min-h-10 items-center gap-2.5">
            <Switch
              id={`${id}-archives`}
              checked={avecArchives}
              onCheckedChange={setAvecArchives}
            />
            <label htmlFor={`${id}-archives`} className="cursor-pointer text-sm font-bold text-foreground">
              Afficher les clients archivés ({nbArchives})
            </label>
          </div>
        )}
      </div>

      {/* Annonce du nombre de résultats pour les lecteurs d'écran. */}
      <p className="sr-only" role="status" aria-live="polite">
        {resume}
      </p>

      {visibles.length === 0 ? (
        <EtatVide
          icone={SearchX}
          teinte="navy"
          titre={
            recherchePropre
              ? `Aucun client ne correspond à « ${recherchePropre} »`
              : "Tous les clients sont archivés"
          }
          description={
            recherchePropre
              ? nbArchives > 0 && !avecArchives
                ? "Vérifie l'orthographe, ou affiche aussi les clients archivés."
                : "Vérifie l'orthographe, ou efface la recherche pour revoir toute la liste."
              : "Affiche les clients archivés pour en restaurer un, ou crée un nouveau client."
          }
          action={
            recherchePropre ? (
              <>
                <Button type="button" variant="outline" size="lg" onClick={() => setRecherche("")}>
                  Effacer la recherche
                </Button>
                {nbArchives > 0 && !avecArchives && (
                  <Button type="button" variant="ghost" size="lg" onClick={() => setAvecArchives(true)}>
                    Afficher les archivés
                  </Button>
                )}
              </>
            ) : (
              <Button type="button" variant="outline" size="lg" onClick={() => setAvecArchives(true)}>
                Afficher les clients archivés
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-7">
          {parGroupe.map((groupe) => (
            <section key={groupe.groupe ?? "sans-groupe"} aria-label={groupe.groupe ?? "Autres clients"}>
              {avecTitres &&
                (groupe.groupe !== null ? (
                  <TitreRubrique nom={groupe.groupe} nbClients={groupe.clients.length} />
                ) : (
                  <h2 className="mb-3 flex items-baseline gap-2 text-[13px] font-extrabold tracking-[0.04em] text-muted-foreground uppercase">
                    Autres clients
                    <span className="font-bold tabular-nums">{groupe.clients.length}</span>
                  </h2>
                ))}
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {groupe.clients.map((client) => (
                  <li key={client.id} className="min-w-0">
                    <CarteClient client={client} groupes={groupes} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
