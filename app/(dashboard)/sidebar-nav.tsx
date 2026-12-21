'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  Home,
  Users,
  Briefcase,
  CheckSquare,
  Shield,
  Search,
  TrendingUp,
  MessageSquare,
  MessagesSquare,
  Percent,
  Bot,
  Workflow,
  Plus,
  Sun,
  CalendarClock,
  type LucideIcon,
} from 'lucide-react';
import { veBanco, type Role } from '@/lib/auth/perfis';

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Só pra quem a página aceita. Sem isso, aparece pra todo mundo. */
  mostrar?: (perfil: string | null) => boolean;
};

export const NAV_BASE: NavItem[] = [
  // O Comercial (estagiário) começa o dia pelo "Hoje"; o Dashboard dele só
  // redirecionava pra lá, então some do menu. Gestão e admin abrem a pasta
  // de alguém por /hoje?pessoa=<id>, sem item próprio.
  { label: 'Hoje', href: '/hoje', icon: Sun, mostrar: (p) => p === 'comercial' },
  { label: 'Dashboard', href: '/', icon: Home, mostrar: (p) => p !== 'comercial' },
  // O Comercial (estagiário) não vê: são dados de pessoas (Renato, 03/12).
  { label: 'Banco de processos', href: '/admin/prospeccao', icon: Search, mostrar: veBanco },
  {
    label: 'Busca programada',
    href: '/admin/buscas',
    icon: CalendarClock,
    mostrar: (p) => p === 'admin' || p === 'gestao',
  },
  // O jurídico não fala com credor nem tem pasta (teste de 21/12: abriam e davam erro).
  { label: 'CRM', href: '/crm', icon: Users, mostrar: (p) => p !== 'juridico' },
  {
    label: 'Conversas',
    href: '/conversas',
    icon: MessagesSquare,
    mostrar: (p) => p !== 'juridico',
  },
  { label: 'Operações', href: '/operacoes', icon: Briefcase },
  { label: 'Tarefas', href: '/tarefas', icon: CheckSquare },
];

/**
 * `perfis` copia quem a página aceita (o gate dela): item que a pessoa não
 * pode abrir não aparece, e página que aceita gestão não fica escondida dela.
 * Mudou o gate da página, muda aqui.
 */
export const NAV_ADMIN: (NavItem & { perfis: readonly Role[] })[] = [
  { label: 'Usuários', href: '/admin/usuarios', icon: Shield, perfis: ['admin'] },
  {
    label: 'Mensagens',
    href: '/admin/mensagens',
    icon: MessageSquare,
    perfis: ['admin', 'gestao'],
  },
  { label: 'Robô', href: '/admin/robo', icon: Bot, perfis: ['admin', 'gestao'] },
  { label: 'Regras', href: '/admin/regras', icon: Workflow, perfis: ['admin', 'gestao'] },
  { label: 'Índices', href: '/admin/indices', icon: TrendingUp, perfis: ['admin', 'gestao'] },
  { label: 'Percentual', href: '/admin/desagio', icon: Percent, perfis: ['admin', 'gestao'] },
];

function itemAtivo(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav({
  perfil,
  contadores,
}: {
  perfil: string | null;
  /** Número à direita do item, por href (ex.: credores que faltam no Hoje). */
  contadores?: Record<string, number>;
}) {
  const pathname = usePathname();
  const admin = NAV_ADMIN.filter((item) => item.perfis.some((p) => p === perfil));

  // "Nova operação" separada e em cima (Renato, 03/12/2026): é a porta de
  // entrada de quem cadastra, inclusive do parceiro externo no futuro.
  // Mesmos perfis que a RLS deixa criar operação.
  const podeCriar =
    perfil === 'admin' || perfil === 'gestao' || perfil === 'broker' || perfil === 'comercial';
  const base = NAV_BASE.filter((item) => !item.mostrar || item.mostrar(perfil));

  return (
    <nav className="flex flex-col gap-1">
      {podeCriar && (
        <Link
          href="/operacoes/nova"
          className="mb-3 flex items-center justify-center gap-2 rounded-lg bg-[#0b0b0c] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.97]"
        >
          <Plus className="size-4" />
          Nova operação
        </Link>
      )}
      {base.map((item) => (
        <NavLink
          key={item.href}
          item={item}
          active={itemAtivo(pathname, item.href)}
          contador={contadores?.[item.href]}
        />
      ))}
      {admin.length > 0 && (
        <>
          <div className="mt-5 mb-1 px-3 text-[11px] font-medium tracking-wider text-neutral-400 uppercase">
            Administração
          </div>
          {admin.map((item) => (
            <NavLink key={item.href} item={item} active={itemAtivo(pathname, item.href)} />
          ))}
        </>
      )}
    </nav>
  );
}

function NavLink({
  item,
  active,
  contador,
}: {
  item: NavItem;
  active: boolean;
  contador?: number;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className={cn(
        'relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors duration-200 active:scale-[0.98]',
        // Item ativo em cinza claro com texto preto (revisão de design, 16/12/2026):
        // a cor fica na faixa do topo de cada página, não no menu.
        active
          ? 'bg-neutral-200/70 font-semibold text-neutral-950'
          : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900',
      )}
    >
      <Icon className={cn('size-4', active ? 'text-neutral-950' : 'text-neutral-500')} />
      <span>{item.label}</span>
      {!!contador && (
        <span className="ml-auto rounded-md bg-neutral-900 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white tabular-nums">
          {contador}
        </span>
      )}
    </Link>
  );
}
