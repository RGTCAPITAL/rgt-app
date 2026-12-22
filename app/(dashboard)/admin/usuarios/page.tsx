import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ComoFunciona, type TopicoAjuda } from '@/components/ui/como-funciona';
import { SectionHero } from '@/components/ui/section-hero';
import { UsuariosLista, type UsuarioRow } from './usuarios-lista';

export default async function AdminUsuariosPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: meuPerfil } = await supabase
    .from('usuarios')
    .select('perfil:perfis(slug)')
    .eq('id', user.id)
    .single<{ perfil: { slug: string } | null }>();

  if (meuPerfil?.perfil?.slug !== 'admin') redirect('/');

  const { data: usuarios } = await supabase
    .from('usuarios')
    .select('id, email, nome, ativo, created_at, perfil:perfis(slug)')
    .order('created_at', { ascending: true })
    .returns<
      {
        id: string;
        email: string;
        nome: string | null;
        ativo: boolean;
        created_at: string;
        perfil: { slug: string } | null;
      }[]
    >();

  const rows: UsuarioRow[] = (usuarios ?? []).map((u) => ({
    id: u.id,
    email: u.email,
    nome: u.nome,
    ativo: u.ativo,
    created_at: u.created_at,
    perfil_slug: u.perfil?.slug ?? null,
  }));

  return (
    <div>
      {/* Faixa do topo como nas outras telas de administração (22/12/2026).
          O "como funciona" saiu do rodapé cinza e abre com um clique. */}
      <SectionHero
        title="Usuários"
        subtitle={`${rows.length} usuário${rows.length === 1 ? '' : 's'} cadastrado${rows.length === 1 ? '' : 's'}`}
        tom="ardosia"
      >
        <ComoFunciona sobreCor topicos={TOPICOS_USUARIOS} />
      </SectionHero>

      <UsuariosLista usuarios={rows} meuId={user.id} />
    </div>
  );
}

const TOPICOS_USUARIOS: TopicoAjuda[] = [
  {
    titulo: 'Quem vê esta tela',
    texto: 'Só o admin. As mudanças valem na hora.',
  },
  {
    titulo: 'Entrada por convite',
    texto: 'Não existe cadastro aberto: todo usuário entra por convite daqui.',
  },
  {
    titulo: 'Único admin ativo',
    texto: 'Não pode se rebaixar nem se desativar, para ninguém ficar sem acesso.',
  },
  {
    titulo: 'Conta desativada',
    texto: 'Não entra mais. Ela pode ser excluída se nunca chegou a trabalhar.',
  },
];
