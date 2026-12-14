import type { LucideIcon } from "lucide-react";
import {
  Activity,
  ArchiveRestore,
  Briefcase,
  Building2,
  CalendarDays,
  Database,
  History,
  Landmark,
  LayoutDashboard,
  Palette,
  Repeat,
  Server,
  ShieldCheck,
  ToggleLeft,
  Trash2,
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
    id: "company",
    label: "Empresas",
    eyebrow: "Workspace",
    icon: Building2,
  },
  {
    id: "company-change",
    label: "Troca Empresa",
    eyebrow: "Workspace / Empresas",
    icon: Repeat,
    parentId: "company",
  },
  {
    id: "company-delete",
    label: "Deleta Empresa",
    eyebrow: "Workspace / Empresas",
    icon: Trash2,
    parentId: "company",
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
    id: "oracle-info",
    label: "Informações Oracle",
    eyebrow: "Dados / Oracle",
    icon: Server,
    parentId: "oracle",
  },
  {
    id: "oracle-objects",
    label: "Objetos do banco",
    eyebrow: "Dados / Oracle",
    icon: ToggleLeft,
    parentId: "oracle",
  },
  {
    id: "backup-restore",
    label: "Backup e Restauração",
    eyebrow: "Dados / Oracle",
    icon: ArchiveRestore,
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
    id: "appearance",
    label: "Aparência",
    eyebrow: "Design system",
    icon: Palette,
  },
  {
    id: "diagnostics",
    label: "Diagnóstico técnico",
    eyebrow: "Sistema",
    icon: Activity,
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
