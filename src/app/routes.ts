import type { LucideIcon } from "lucide-react";
import {
  Activity,
  ArchiveRestore,
  Briefcase,
  CalendarDays,
  Database,
  History,
  Landmark,
  LayoutDashboard,
  Palette,
  Server,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";

export const appRoutes = [
  {
    id: "overview",
    label: "Visão geral",
    eyebrow: "Workspace",
    icon: LayoutDashboard,
  },
  {
    id: "agenda",
    label: "Agenda",
    eyebrow: "Workspace",
    icon: CalendarDays,
  },
  {
    id: "agenda-clients",
    label: "Clientes",
    eyebrow: "Workspace / Agenda",
    icon: Users,
    parentId: "agenda",
  },
  {
    id: "agenda-professionals",
    label: "Profissionais",
    eyebrow: "Workspace / Agenda",
    icon: Briefcase,
    parentId: "agenda",
  },
  {
    id: "movement",
    label: "Movimento",
    eyebrow: "Workspace",
    icon: Landmark,
  },
  {
    id: "movement-financial",
    label: "Financeiro",
    eyebrow: "Workspace / Movimento",
    icon: Wallet,
    parentId: "movement",
  },
  {
    id: "movement-history",
    label: "Movimentação",
    eyebrow: "Workspace / Movimento",
    icon: History,
    parentId: "movement",
  },
  {
    id: "oracle",
    label: "Conexão Oracle",
    eyebrow: "Dados",
    icon: Database,
  },
  {
    id: "oracle-dba",
    label: "Usuários Oracle",
    eyebrow: "Dados / Oracle",
    icon: ShieldCheck,
    parentId: "oracle",
  },
  {
    id: "backup-restore",
    label: "Backup e Restauração",
    eyebrow: "Dados / Oracle",
    icon: ArchiveRestore,
  },
  {
    id: "oracle-info",
    label: "Informações Oracle",
    eyebrow: "Dados / Oracle",
    icon: Server,
    parentId: "oracle",
  },
  {
    id: "diagnostics",
    label: "Diagnóstico técnico",
    eyebrow: "Sistema",
    icon: Activity,
  },
  {
    id: "appearance",
    label: "Aparência",
    eyebrow: "Design system",
    icon: Palette,
  },
] as const satisfies readonly {
  id: string;
  label: string;
  eyebrow: string;
  icon: LucideIcon;
  parentId?: string;
}[];

export type AppView = (typeof appRoutes)[number]["id"];

/** Telas do módulo Agenda (a principal e suas filhas na sidebar). */
export function isAgendaView(view: AppView): boolean {
  return view.startsWith("agenda");
}
