"use client";

/**
 * Fiche d'un client, onglet « Canaux » : son compte Google Ads, une ligne
 * parmi ses canaux (contrat, section 32). L'accord est donné une seule fois pour toute l'agence ; ici, on
 * choisit le compte publicitaire de ce client. Le Planner ne fait que lire.
 */
import { CircleCheck, CircleDashed, Link2, Loader2, Megaphone, MoreHorizontal, TriangleAlert, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { comptesGoogleAds, delierGoogleAds, relierGoogleAds, type CompteAChoisir } from "@/app/(app)/planner/clients/actions-ads";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_LISTE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@planner/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@planner/components/ui/dropdown-menu";
import { cn } from "@planner/lib/utils";

/** « 1234567890 » → « 123-456-7890 », comme Google Ads l'écrit. */
function numeroLisible(compteId: string): string {
  return compteId.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");
}

interface LigneGoogleAdsProps {
  marqueId: string;
  marqueNom: string;
  /** État de l'accord de l'agence. */
  etat: "RELIE" | "A_REFAIRE" | "NON_RELIE";
  /** Compte publicitaire de ce client. */
  compte: { compteId: string; nom: string } | null;
  /** Seul un administrateur relie ou délie. */
  admin: boolean;
}

export function LigneGoogleAds({ marqueId, marqueNom, etat, compte, admin }: LigneGoogleAdsProps) {
  const router = useRouter();
  const [choixOuvert, setChoixOuvert] = useState(false);
  const [aDelier, setADelier] = useState(false);
  const adresseAccord = `https://planner.makeyourcom.ch/api/google/connexion?pour=ads&client=${marqueId}`;

  const [Icone, classe, pastille] =
    etat === "A_REFAIRE"
      ? ([TriangleAlert, "bg-gold-50 text-gold-700", "À reconnecter"] as const)
      : etat === "RELIE" && compte
        ? ([CircleCheck, "bg-win-50 text-win-700", "Synchronisé"] as const)
        : ([CircleDashed, "bg-navy-100 text-navy-700", "Pas synchronisé"] as const);

  const bouton = (taille: string) =>
    !admin || (etat === "RELIE" && compte) ? null : etat === "RELIE" ? (
      <Button type="button" className={taille} onClick={() => setChoixOuvert(true)}>
        <Link2 aria-hidden="true" />
        Choisir le compte
      </Button>
    ) : (
      // Un vrai lien : il quitte le Planner pour l'écran d'accord de Google, puis revient sur cette fiche.
      <a href={adresseAccord} className={cn(buttonVariants({ variant: etat === "A_REFAIRE" ? "outline" : "default" }), taille)}>
        <Link2 aria-hidden="true" />
        {etat === "A_REFAIRE" ? "Reconnecter" : "Synchroniser"}
        <span className="sr-only"> Google Ads</span>
      </a>
    );

  return (
    <>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-gold-50 text-gold-700">
          <Megaphone className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 text-[15px] leading-snug font-extrabold break-words text-foreground">{compte?.nom ?? "Google Ads"}</p>
            <span className={cn("inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-bold", classe)}>
              <Icone aria-hidden="true" className="size-3" />
              {pastille}
            </span>
          </div>
          <p className="mt-0.5 text-[13px] font-medium text-muted-foreground">
            {compte ? `Google Ads · ${numeroLisible(compte.compteId)} · ` : ""}
            {etat === "A_REFAIRE"
              ? "L'accord Google Ads de l'agence est à redonner"
              : compte
                ? "Chiffres des campagnes dans « Statistiques », sans jamais les modifier"
                : admin
                  ? "Pour voir les chiffres des campagnes dans « Statistiques »"
                  : "Un administrateur peut le relier"}
          </p>
          {bouton("") && <div className="mt-2 sm:hidden">{bouton("w-full")}</div>}
        </div>
        {bouton("mt-1 hidden sm:inline-flex")}
        {admin && compte ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-lg" aria-label="Actions pour Google Ads" />}>
              <MoreHorizontal aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              {etat === "RELIE" && (
                <DropdownMenuItem className="min-h-10 gap-2 px-2.5 font-semibold" onClick={() => setChoixOuvert(true)}>
                  <Link2 aria-hidden="true" />
                  Changer de compte
                </DropdownMenuItem>
              )}
              <DropdownMenuItem className="min-h-10 gap-2 px-2.5 font-semibold" onClick={() => setADelier(true)}>
                <Unlink aria-hidden="true" />
                Délier
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          // Garde les boutons alignés avec ceux des autres canaux.
          <span aria-hidden="true" className="hidden size-11 shrink-0 sm:block" />
        )}
      </div>

      {choixOuvert && (
        <DialogueChoix
          marqueId={marqueId}
          marqueNom={marqueNom}
          actuel={compte?.compteId ?? null}
          adresseAccord={adresseAccord}
          onFermer={() => setChoixOuvert(false)}
        />
      )}

      <DialogueConfirmation
        ouvert={aDelier}
        onOuvertChange={setADelier}
        titre={`Délier Google Ads de « ${marqueNom} » ?`}
        libelleConfirmer="Délier"
        destructif
        onConfirmer={async () => {
          const resultat = await delierGoogleAds({ marqueId });
          if (!resultat.ok) return resultat.erreur;
          toast.success("Google Ads n'est plus relié à ce client.");
          router.refresh();
          return null;
        }}
      >
        <p>
          Les chiffres de la campagne disparaissent des statistiques, pour toi et pour le client. Rien ne change chez Google :
          tu pourras choisir le compte à nouveau.
        </p>
      </DialogueConfirmation>
    </>
  );
}

function DialogueChoix({
  marqueId,
  marqueNom,
  actuel,
  adresseAccord,
  onFermer,
}: {
  marqueId: string;
  marqueNom: string;
  actuel: string | null;
  adresseAccord: string;
  onFermer(): void;
}) {
  const id = useId();
  const router = useRouter();
  const [comptes, setComptes] = useState<CompteAChoisir[] | null>(null);
  const [choisi, setChoisi] = useState(actuel ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function lire() {
    setErreur(null);
    demarrer(async () => {
      const resultat = await comptesGoogleAds();
      if (resultat.ok) setComptes(resultat.comptes);
      else setErreur(resultat.erreur);
    });
  }

  function relier() {
    setErreur(null);
    demarrer(async () => {
      const resultat = await relierGoogleAds({ marqueId, compteId: choisi });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      toast.success("Compte Google Ads relié : ses chiffres sont dans « Statistiques ».");
      router.refresh();
      onFermer();
    });
  }

  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && !enCours && onFermer()}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="font-display text-lg leading-snug font-extrabold">{`Compte Google Ads de « ${marqueNom} »`}</DialogTitle>
          <DialogDescription className="leading-relaxed">
            Vérifie bien le nom : le client verra les chiffres du compte que tu choisis.
          </DialogDescription>
        </DialogHeader>
        {comptes && comptes.length > 0 && (
          <div>
            <label htmlFor={`${id}-compte`} className="mb-1.5 block text-[13px] font-bold text-foreground">
              Compte
            </label>
            <select id={`${id}-compte`} className={CLASSE_LISTE} value={choisi} onChange={(e) => setChoisi(e.target.value)}>
              <option value="">Choisir…</option>
              {comptes.map((c) => (
                <option key={c.compteId} value={c.compteId}>
                  {`${c.nom} (${numeroLisible(c.compteId)})`}
                </option>
              ))}
            </select>
          </div>
        )}
        {comptes && comptes.length === 0 && (
          <Encart teinte="or">Le compte Google relié ne voit aucun compte Google Ads de client.</Encart>
        )}
        {erreur && (
          <Encart teinte="rouge" alerte>
            {erreur}
          </Encart>
        )}
        <a href={adresseAccord} className="text-[13px] font-bold text-info-700 hover:underline">
          Le compte n&apos;y est pas ? Redonner l&apos;accord avec un autre compte Google
        </a>
        <DialogFooter>
          <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={onFermer}>
            Annuler
          </Button>
          {comptes ? (
            <Button type="button" size="lg" disabled={enCours || !comptes.some((c) => c.compteId === choisi)} onClick={relier}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              Relier ce compte
            </Button>
          ) : (
            <Button type="button" size="lg" disabled={enCours} onClick={lire}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              {enCours ? "Lecture des comptes…" : erreur ? "Réessayer" : "Voir les comptes"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
