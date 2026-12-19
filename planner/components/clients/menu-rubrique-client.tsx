"use client";

/**
 * Menu « ⋮ » d'une carte client (liste /clients) : déplacer le client dans une
 * rubrique existante, le ranger sans rubrique, ou créer une rubrique pour lui.
 * Le serveur reste juge ; son refus s'affiche tel quel.
 */
import { Check, Ellipsis, FolderPlus, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { deplacerClient } from "@/app/(app)/planner/clients/actions";
import { CLASSE_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@planner/components/ui/dropdown-menu";
import { normaliserRecherche } from "@planner/lib/marques/regles";
import { GROUPE_MAX } from "@planner/lib/marques/schemas";

interface MenuRubriqueClientProps {
  client: { id: string; nom: string; groupe: string | null };
  /** Rubriques déjà utilisées, proposées au déplacement. */
  groupes: readonly string[];
}

const CLASSE_ENTREE = "min-h-10 gap-2.5 px-2.5 text-sm font-semibold";

export function MenuRubriqueClient({ client, groupes }: MenuRubriqueClientProps) {
  const id = useId();
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [fenetre, setFenetre] = useState(false);
  const [nouveau, setNouveau] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);

  const cleActuelle = client.groupe ? normaliserRecherche(client.groupe) : null;

  function deplacer(groupe: string | null, reussite: string) {
    demarrer(async () => {
      const resultat = await deplacerClient({ id: client.id, groupe });
      if (!resultat.ok) {
        if (fenetre) setErreur(resultat.erreur);
        else toast.error(resultat.erreur);
        return;
      }
      setFenetre(false);
      toast.success(reussite);
      router.refresh();
    });
  }

  function creer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    const nom = nouveau.replace(/\s+/g, " ").trim();
    if (nom === "") {
      setErreur("Donne un nom à la rubrique.");
      return;
    }
    setErreur(null);
    deplacer(nom, `« ${client.nom} » est dans « ${nom} ».`);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Ranger « ${client.nom} » dans une rubrique`}
              className="size-8 text-muted-foreground hover:text-foreground"
            />
          }
        >
          {enCours ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <Ellipsis aria-hidden="true" />
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60 max-w-[calc(100vw-2rem)] p-1.5">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-2.5 text-xs font-bold text-muted-foreground">
              Ranger dans une rubrique
            </DropdownMenuLabel>
            {groupes.map((g) => {
              const actuel = cleActuelle !== null && normaliserRecherche(g) === cleActuelle;
              return (
                <DropdownMenuItem
                  key={g}
                  className={CLASSE_ENTREE}
                  disabled={actuel}
                  onClick={() => deplacer(g, `« ${client.nom} » est dans « ${g} ».`)}
                >
                  <Check aria-hidden="true" className={actuel ? "opacity-100" : "opacity-0"} />
                  <span className="truncate">{g}</span>
                </DropdownMenuItem>
              );
            })}
            {client.groupe && (
              <DropdownMenuItem
                className={CLASSE_ENTREE}
                onClick={() => deplacer(null, `« ${client.nom} » n'a plus de rubrique.`)}
              >
                <span className="w-4" aria-hidden="true" />
                Sans rubrique
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className={CLASSE_ENTREE}
            onClick={() => {
              setNouveau("");
              setErreur(null);
              setFenetre(true);
            }}
          >
            <FolderPlus aria-hidden="true" />
            Nouvelle rubrique…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={fenetre} onOpenChange={(prochain) => !enCours && setFenetre(prochain)}>
        <DialogContent className="sm:max-w-md" showCloseButton={false}>
          <form className="grid gap-4" onSubmit={creer} noValidate>
            <DialogHeader>
              <DialogTitle className="font-display text-lg leading-tight font-extrabold">
                Nouvelle rubrique
              </DialogTitle>
              <DialogDescription>
                « {client.nom} » sera rangé dans cette rubrique. Tu pourras y mettre d&apos;autres
                clients ensuite.
              </DialogDescription>
            </DialogHeader>

            <div>
              <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
                Nom de la rubrique
              </label>
              <input
                id={`${id}-nom`}
                type="text"
                value={nouveau}
                onChange={(e) => setNouveau(e.target.value)}
                maxLength={GROUPE_MAX}
                autoComplete="off"
                autoFocus
                disabled={enCours}
                className={CLASSE_CHAMP}
                placeholder="Make Media"
              />
              {erreur && (
                <p role="alert" className="mt-1.5 text-sm font-semibold text-destructive">
                  {erreur}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={enCours}
                onClick={() => setFenetre(false)}
              >
                Annuler
              </Button>
              <Button type="submit" size="lg" disabled={enCours}>
                {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
                {enCours ? "Déplacement…" : "Ranger ici"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
