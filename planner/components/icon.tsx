/**
 * Affiche une icône Lucide à partir de son nom (chaîne).
 *
 * Les icônes des routes sont déclarées par leur nom dans `lib/routes.ts` ;
 * ce fichier centralise la correspondance. Pour une icône absente de cette
 * liste, importe-la directement depuis `lucide-react` dans ton composant.
 */
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  ChartColumn,
  MessagesSquare,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  Construction,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FlaskConical,
  Hourglass,
  Image,
  Images,
  Info,
  LayoutDashboard,
  Link,
  ListChecks,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Upload,
  UserRound,
  Users,
  Video,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";

const ICONES = {
  Archive,
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  ChartColumn,
  MessagesSquare,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  Construction,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FlaskConical,
  Hourglass,
  Image,
  Images,
  Info,
  LayoutDashboard,
  Link,
  ListChecks,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Upload,
  UserRound,
  Users,
  Video,
  X,
  Zap,
} as const satisfies Record<string, LucideIcon>;

export type NomIcone = keyof typeof ICONES;

/** Composant Lucide pour un nom ; icône neutre si le nom est inconnu. */
export function iconeParNom(nom: string): LucideIcon {
  return (ICONES as Record<string, LucideIcon>)[nom] ?? Info;
}

interface IconProps extends React.SVGProps<SVGSVGElement> {
  name: string;
  className?: string;
}

export function Icon({ name, className, ...props }: IconProps) {
  const Composant = (ICONES as Record<string, LucideIcon>)[name];
  if (!Composant) {
    // Nom erroné : on n'affiche rien plutôt que de faire tomber la page.
    return null;
  }
  return <Composant aria-hidden="true" className={className} {...props} />;
}
