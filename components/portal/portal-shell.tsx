"use client";

/**
 * Coquille de l'espace client : menu à gauche, contenu à droite. Le menu reste
 * en place d'une rubrique à l'autre, seul le contenu change. Sur téléphone, il
 * s'ouvre depuis une barre en haut (<dialog> natif : Échap et focus gérés).
 */
import {
  BarChart3,
  CalendarDays,
  Check,
  ClipboardList,
  Download,
  FileSignature,
  House,
  LogOut,
  Menu,
  MessagesSquare,
  Newspaper,
  Receipt,
  ShieldCheck,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useRef, useTransition, type ReactNode } from "react";

import { choisirEntrepriseAction, portalLogoutAction } from "@/app/(portail)/espace-client/actions";
import { Logo } from "@/components/brand/logo";
import { FenetreInstallation, lancerInstallation, useDejaInstallee } from "@/components/portal/installer-application";
import { cn } from "@/lib/utils";

const RUBRIQUES: { href: string; libelle: string; icone: LucideIcon }[] = [
  { href: "/espace-client", libelle: "Accueil", icone: House },
  { href: "/espace-client/coordonnees", libelle: "Mes coordonnées", icone: UserRound },
  { href: "/espace-client/demandes", libelle: "Mes demandes", icone: ClipboardList },
  { href: "/espace-client/publications", libelle: "Mes publications", icone: CalendarDays },
  { href: "/espace-client/blog", libelle: "Mon blog", icone: Newspaper },
  { href: "/espace-client/activite", libelle: "Mon activité", icone: MessagesSquare },
  { href: "/espace-client/statistiques", libelle: "Mes statistiques", icone: BarChart3 },
  { href: "/espace-client/factures", libelle: "Mes factures", icone: Receipt },
  { href: "/espace-client/contrat", libelle: "Mon contrat", icone: FileSignature },
  { href: "/espace-client/securite", libelle: "Ma sécurité", icone: ShieldCheck },
];

/** La rubrique ouverte ; un article du blog reste dans « Mon blog ». */
const estIci = (chemin: string, href: string) =>
  chemin === href || (href !== "/espace-client" && chemin.startsWith(`${href}/`));

/** Rubriques à plusieurs colonnes. */
const PAGES_LARGES = ["/espace-client/activite", "/espace-client/statistiques"];

interface Identite {
  raisonSociale: string;
  email: string;
  /** Aperçu admin : pas de déconnexion. */
  preview: boolean;
  /** Toutes les sociétés du client. */
  entreprises: { id: string; nom: string }[];
  /** Celle qu'il regarde ; null = toutes. */
  choisie: string | null;
  /** Il a un planning d'articles : la rubrique « Mon blog » existe. */
  blog: boolean;
}

/** Client à plusieurs sociétés : le choix vaut pour toutes les rubriques. */
function ChoixEntreprise({ client, onChoisi }: { client: Identite; onChoisi?: () => void }) {
  const [enCours, demarrer] = useTransition();
  const choix = [{ id: null as string | null, nom: "Toutes mes sociétés" }, ...client.entreprises];
  return (
    <div role="group" aria-label="Société affichée" aria-busy={enCours} className="flex flex-col gap-1">
      {choix.map((c) => {
        const actif = c.id === client.choisie;
        return (
          <button
            key={c.id ?? "toutes"}
            type="button"
            aria-pressed={actif}
            disabled={enCours}
            onClick={() =>
              demarrer(async () => {
                if (!actif) await choisirEntrepriseAction(c.id);
                onChoisi?.();
              })
            }
            className={cn(
              "flex min-h-11 items-center gap-2 rounded-[12px] border px-3 py-2 text-left text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-60",
              actif ? "border-white/40 bg-navy-600 text-white" : "border-white/10 text-navy-200 hover:bg-navy-600/70 hover:text-white",
            )}
          >
            <span className="min-w-0 flex-1 break-words">{c.nom}</span>
            {actif && <Check aria-hidden="true" className="size-4 shrink-0 text-coral-400" />}
          </button>
        );
      })}
    </div>
  );
}

function MenuEspace({
  client,
  chemin,
  aValider,
  onInstaller,
  onNavigate,
}: {
  client: Identite;
  chemin: string;
  aValider: ReactNode;
  onInstaller: () => void;
  onNavigate?: () => void;
}) {
  // En aperçu, l'équipe voit toujours le bouton, même depuis l'application du CRM.
  const installee = useDejaInstallee() && !client.preview;
  return (
    <div className="flex flex-col gap-5 px-3.5 pb-5">
      {client.entreprises.length > 1 ? (
        <div className="flex flex-col gap-2">
          <ChoixEntreprise client={client} onChoisi={onNavigate} />
          {client.email && <p className="px-3 text-xs break-all text-navy-300">{client.email}</p>}
        </div>
      ) : (
        <div className="px-3">
          <p className="text-base leading-snug font-bold break-words text-white">{client.raisonSociale}</p>
          {client.email && <p className="mt-0.5 text-xs break-all text-navy-300">{client.email}</p>}
        </div>
      )}
      <nav aria-label="Espace client">
        <ul className="flex flex-col gap-1">
          {RUBRIQUES.filter((r) => client.blog || r.href !== "/espace-client/blog").map(({ href, libelle, icone: Icone }) => {
            const actif = estIci(chemin, href);
            return (
              <Fragment key={href}>
                {href === "/espace-client/securite" && !installee && (
                  <li>
                    <button
                      type="button"
                      onClick={onInstaller}
                      aria-haspopup="dialog"
                      className="flex h-11 w-full items-center gap-3 rounded-[12px] px-3 text-left text-sm font-semibold text-navy-200 transition-colors outline-none hover:bg-navy-600/70 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <Download aria-hidden="true" className="size-[18px] shrink-0 text-navy-300" />
                      Télécharger l&apos;application
                    </button>
                  </li>
                )}
                <li>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={actif ? "page" : undefined}
                    className={cn(
                      "flex h-11 items-center gap-3 rounded-[12px] px-3 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/70",
                      actif ? "bg-navy-600 text-white" : "text-navy-200 hover:bg-navy-600/70 hover:text-white",
                    )}
                  >
                    <Icone aria-hidden="true" className={cn("size-[18px] shrink-0", actif ? "text-coral-400" : "text-navy-300")} />
                    <span className="flex-1">{libelle}</span>
                    {href === "/espace-client/publications" && aValider}
                    {actif && <span aria-hidden="true" className="h-[18px] w-1 shrink-0 rounded-full bg-coral-400" />}
                  </Link>
                </li>
              </Fragment>
            );
          })}
        </ul>
      </nav>
      {!client.preview && (
        <form action={portalLogoutAction} className="border-t border-white/10 pt-4">
          <button
            type="submit"
            className="flex h-11 w-full items-center gap-3 rounded-[12px] px-3 text-sm font-semibold text-navy-200 transition-colors outline-none hover:bg-navy-600/70 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <LogOut aria-hidden="true" className="size-[18px] text-navy-300" />
            Se déconnecter
          </button>
        </form>
      )}
    </div>
  );
}

export function PortalShell({
  client,
  aValider,
  children,
}: {
  client: Identite;
  /** Pastille « à valider », montrée sur « Mes publications ». */
  aValider: ReactNode;
  children: ReactNode;
}) {
  const chemin = usePathname();
  const tiroir = useRef<HTMLDialogElement>(null);
  const actuelle = RUBRIQUES.find((r) => estIci(chemin, r.href))?.libelle ?? "Espace client";
  const fermer = () => tiroir.current?.close();
  const fenetreInstallation = useRef<HTMLDialogElement>(null);
  const installer = () => {
    fermer();
    lancerInstallation(fenetreInstallation, client.preview);
  };
  const societe = client.entreprises.find((e) => e.id === client.choisie)?.nom;

  return (
    // Les blocs arrivent l'un après l'autre : sans cette règle, le navigateur suit le bas de la page et l'ouvre au milieu.
    <div className="flex flex-1 flex-col [overflow-anchor:none] md:flex-row">
      {/* Téléphone : barre du haut */}
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-navy-700 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 text-white md:hidden">
        <button
          type="button"
          onClick={() => tiroir.current?.showModal()}
          aria-haspopup="dialog"
          className="inline-flex h-11 items-center gap-2 rounded-[12px] px-3 text-sm font-bold outline-none hover:bg-navy-600 focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <Menu aria-hidden="true" className="size-5" />
          Menu
          {aValider}
        </button>
        <span className="min-w-0 flex-1 truncate text-right text-sm font-semibold text-navy-200">
          {actuelle}
          {societe && <span className="block truncate text-xs font-normal text-navy-300">{societe}</span>}
        </span>
      </header>

      <dialog
        ref={tiroir}
        aria-label="Menu de l'espace client"
        onClick={(e) => {
          if (e.target === e.currentTarget) fermer();
        }}
        className="m-0 h-dvh max-h-none w-[290px] max-w-[85vw] overflow-y-auto bg-navy-700 p-0 text-white backdrop:bg-navy-700/50 md:hidden"
      >
        <div className="flex items-center justify-between px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
          <Logo variant="wordmark" tone="dark" size={34} />
          <button
            type="button"
            onClick={fermer}
            aria-label="Fermer le menu"
            className="flex size-11 items-center justify-center rounded-[12px] text-navy-300 outline-none hover:bg-navy-600 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <MenuEspace client={client} chemin={chemin} aValider={aValider} onInstaller={installer} onNavigate={fermer} />
      </dialog>

      {/* Ordinateur : menu à gauche */}
      <aside className="hidden w-64 shrink-0 bg-navy-700 md:block">
        <div className="sticky top-0 max-h-dvh overflow-y-auto">
          <div className="px-6 pt-6 pb-5">
            <Logo variant="wordmark" tone="dark" size={38} />
          </div>
          <MenuEspace client={client} chemin={chemin} aValider={aValider} onInstaller={installer} />
        </div>
      </aside>

      <FenetreInstallation ref={fenetreInstallation} preview={client.preview} />

      <main className="min-w-0 flex-1">
        <div className={cn("w-full px-4 py-6 md:px-10 md:py-10", PAGES_LARGES.includes(chemin) ? "max-w-6xl" : "max-w-4xl")}>{children}</div>
      </main>
    </div>
  );
}
