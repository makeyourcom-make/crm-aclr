/**
 * Espace client : « Connecter ma chaîne YouTube » (demande du propriétaire,
 * 8 décembre 2026). Le client est envoyé sur la page de Google, s'y connecte
 * lui-même (identifiant, mot de passe, code si Google en demande un), donne son
 * accord, puis revient ici. Le Planner ne voit jamais son mot de passe.
 *
 * Rien ne s'affiche tant qu'aucune chaîne n'attend un geste et qu'aucun message
 * de retour n'est à montrer. Composant serveur. Vouvoiement.
 */
import { CircleCheck, Link2, TriangleAlert } from "lucide-react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { buttonVariants } from "@planner/components/ui/button";
import { NOM_AGENCE } from "@planner/lib/constants";
import { cn } from "@planner/lib/utils";
import type { ChainesEspace } from "@planner/lib/youtube/connexion";

interface ChainesYoutubeProps {
  marqueId: string;
  etat: ChainesEspace;
  /** Message laissé par le retour de l'écran de Google. */
  retour: { ok: boolean; message: string } | null;
}

export function ChainesYoutube({ marqueId, etat, retour }: ChainesYoutubeProps) {
  const aFaire = etat.chaines.filter((chaine) => chaine.etat !== "CONNECTEE");
  if (aFaire.length === 0 && !retour) return null;

  return (
    <div className="space-y-3">
      {retour && (
        <Encart
          teinte={retour.ok ? "vert" : "or"}
          icone={retour.ok ? CircleCheck : TriangleAlert}
          titre={retour.ok ? "Chaîne connectée" : "La connexion n'a pas abouti"}
          vivant={retour.ok}
          alerte={!retour.ok}
        >
          {retour.message}
        </Encart>
      )}

      {aFaire.length > 0 && (
        <CarteSection
          titre={aFaire.length > 1 ? "Connectez vos chaînes YouTube" : "Connectez votre chaîne YouTube"}
          icone={Link2}
          teinte="bleu"
          description={`Pour que ${NOM_AGENCE} puisse y publier les vidéos que vous validez.`}
        >
          <ul className="divide-y divide-border">
            {aFaire.map((chaine) => {
              const libelle = chaine.etat === "A_RECONNECTER" ? "Reconnecter ma chaîne" : "Connecter ma chaîne";
              return (
                <li key={chaine.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <PastilleReseau reseau="YOUTUBE" taille="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] leading-snug font-extrabold break-words text-foreground">
                      {chaine.libelle}
                    </p>
                    <p className="mt-0.5 text-[13px] font-medium text-muted-foreground">
                      {chaine.etat === "A_RECONNECTER"
                        ? "Google demande de redonner l'accord."
                        : "Pas encore connectée."}
                    </p>
                  </div>
                  {etat.acces === "ok" ? (
                    // Un vrai lien : il quitte l'espace pour la page de Google, puis y revient.
                    <a
                      href={`https://planner.makeyourcom.ch/api/google/connexion?canal=${encodeURIComponent(chaine.id)}&espace=${encodeURIComponent(marqueId)}`}
                      aria-label={`${libelle} : ${chaine.libelle}`}
                      className={cn(buttonVariants({ size: "lg" }), "w-full sm:w-auto")}
                    >
                      <Link2 aria-hidden="true" />
                      {libelle}
                    </a>
                  ) : (
                    <span
                      className={cn(
                        buttonVariants({ size: "lg", variant: "outline" }),
                        "pointer-events-none w-full opacity-60 sm:w-auto",
                      )}
                      aria-disabled="true"
                    >
                      <Link2 aria-hidden="true" />
                      {libelle}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          {etat.acces === "ok" ? (
            <div className="mt-4 space-y-1.5 text-[13px] leading-relaxed text-muted-foreground">
              <p>
                Le bouton ouvre la page de Google : vous vous y connectez avec votre identifiant et votre
                mot de passe, et Google peut vous demander un code de vérification. Nous ne voyons jamais
                votre mot de passe.
              </p>
              <p>
                Google affiche ensuite un avertissement, « Google n&apos;a pas validé cette application » :
                c&apos;est normal pour l&apos;outil interne d&apos;une agence. Choisissez « Paramètres
                avancés », puis le lien « Accéder à… », et cochez « Tout sélectionner ».
              </p>
              <p>
                Si le nom de votre chaîne n&apos;est pas dans la liste de Google, choisissez la première
                ligne, celle qui porte votre nom et votre adresse e-mail.
              </p>
            </div>
          ) : (
            <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
              {etat.acces === "apercu"
                ? "Aperçu de l'équipe : le bouton est inactif. Le client le voit actif s'il a le droit de valider."
                : "Votre accès permet de consulter les publications. La connexion de la chaîne se fait depuis un accès qui permet de les valider."}
            </p>
          )}
        </CarteSection>
      )}
    </div>
  );
}
