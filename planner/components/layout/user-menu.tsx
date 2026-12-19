"use client";

import type { Role } from "@myc/planner-prisma";

import { AvatarInitiales, teintePourRole } from "@planner/components/commun/avatar-initiales";
import { Icon } from "@planner/components/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@planner/components/ui/dropdown-menu";
import { ROUTE_DECONNEXION } from "@planner/lib/constants";
import { LIBELLES_ROLE } from "@planner/lib/labels";

interface UserMenuProps {
  utilisateur: {
    nom: string;
    email: string;
    role: Role;
  };
  /** Affiche le rôle sous le nom (interface de l'équipe). */
  montrerRole?: boolean;
}

const ENTREE =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-2 text-left text-sm font-medium no-underline outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground";

/** Menu du compte : nom, adresse e-mail, déconnexion. */
export function UserMenu({ utilisateur, montrerRole = true }: UserMenuProps) {
  const role = LIBELLES_ROLE[utilisateur.role];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex shrink-0 items-center gap-2.5 rounded-full p-0.5 transition-colors hover:bg-navy-50 focus:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:rounded-[14px] lg:py-1 lg:pr-3 lg:pl-1"
        // Reprend le nom affiché dès lg (WCAG 2.5.3).
        aria-label={
          montrerRole
            ? `${utilisateur.nom}, ${role} : menu du compte`
            : `${utilisateur.nom} : menu du compte`
        }
      >
        <AvatarInitiales nom={utilisateur.nom} teinte={teintePourRole(utilisateur.role)} />
        <div className="hidden text-left lg:block">
          <p className="max-w-40 truncate text-sm leading-tight font-bold">{utilisateur.nom}</p>
          {montrerRole && (
            <p className="text-[11px] leading-tight text-muted-foreground">{role}</p>
          )}
        </div>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-64 rounded-[14px] p-1.5">
        {/* Menu.GroupLabel de Base UI exige un Menu.Group parent. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-1 px-2 py-1.5">
            <span className="text-sm font-bold text-foreground">{utilisateur.nom}</span>
            <span className="text-xs font-normal break-all text-muted-foreground">
              {utilisateur.email}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        {/*
         * Lien <a> classique vers la route de déconnexion : une navigation
         * du navigateur est plus fiable qu'un formulaire dans un menu Base UI.
         * Surtout pas de <Link> : son préchargement appellerait la route et
         * déconnecterait la personne.
         */}
        <a href={ROUTE_DECONNEXION} className={ENTREE}>
          <Icon name="LogOut" className="size-4" />
          Se déconnecter
        </a>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
