'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';
import { marcarLida, marcarTodasLidas } from './notif-actions';

export type Notif = {
  id: string;
  tipo: string;
  titulo: string;
  descricao: string | null;
  link: string | null;
  lida_em: string | null;
  created_at: string;
};

function fmtRel(iso: string): string {
  const d = new Date(iso);
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return 'agora';
  if (diffMin < 60) return `há ${diffMin}min`;
  const h = Math.floor(diffMin / 60);
  if (h < 24) return `há ${h}h`;
  const dd = Math.floor(h / 24);
  if (dd < 7) return `há ${dd}d`;
  return d.toLocaleDateString('pt-BR');
}

export function NotifSino({ notifs }: { notifs: Notif[] }) {
  const [aberto, setAberto] = useState(false);
  const [pending, startTransition] = useTransition();
  const naoLidas = notifs.filter((n) => !n.lida_em).length;
  const ref = useRef<HTMLDivElement>(null);

  // "(2) Plataforma RGT" na aba: quem está em outra aba vê que tem aviso.
  //
  // Observa o <head> em vez de só escrever uma vez: o Next reescreve o título
  // depois da hidratação e a cada navegação, e apagava o número na hora (visto
  // no teste de 28/10). Reaplicar só quando difere encerra o ciclo do
  // observador, que dispara de novo com a própria escrita.
  useEffect(() => {
    const aplicar = () => {
      const base = document.title.replace(/^\(\d+\) /, '');
      const alvo = naoLidas > 0 ? `(${naoLidas}) ${base}` : base;
      if (document.title !== alvo) document.title = alvo;
    };
    aplicar();
    const observador = new MutationObserver(aplicar);
    observador.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observador.disconnect();
  }, [naoLidas]);

  useEffect(() => {
    function fechar(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false);
    }
    if (aberto) document.addEventListener('mousedown', fechar);
    return () => document.removeEventListener('mousedown', fechar);
  }, [aberto]);

  function handleMarcarLida(id: string) {
    startTransition(async () => {
      await marcarLida(id);
    });
  }

  function handleMarcarTodas() {
    startTransition(async () => {
      await marcarTodasLidas();
    });
  }

  return (
    <div className="relative" ref={ref}>
      {/* Sino com a palavra ao lado (a partir de sm): quem não tem intimidade
          com computador nem sempre reconhece o ícone sozinho (22/12/2026). */}
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-label="Notificações"
        aria-expanded={aberto}
        className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium hover:bg-neutral-100 ${
          naoLidas > 0 ? 'text-neutral-900' : 'text-neutral-600'
        }`}
      >
        <span className="relative">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
          </svg>
          {naoLidas > 0 && (
            <span className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs leading-none font-bold text-white">
              {naoLidas > 9 ? '9+' : naoLidas}
            </span>
          )}
        </span>
        <span className="hidden sm:inline">Notificações</span>
      </button>

      {aberto && (
        <div className="absolute top-12 right-0 z-50 w-80 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg sm:w-96">
          <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3">
            <span className="text-base font-semibold text-neutral-900">Notificações</span>
            {naoLidas > 0 && (
              <button
                type="button"
                onClick={handleMarcarTodas}
                disabled={pending}
                className="text-sm font-medium text-sky-700 hover:text-sky-800 hover:underline disabled:opacity-40"
              >
                Marcar todas como lidas
              </button>
            )}
          </div>

          {notifs.length === 0 ? (
            <p className="p-8 text-center text-sm text-neutral-500">Nenhuma notificação</p>
          ) : (
            <ul className="max-h-96 divide-y divide-neutral-100 overflow-y-auto">
              {notifs.map((n) => {
                const naoLida = !n.lida_em;
                const conteudo = (
                  <div className="flex gap-3 px-4 py-3 hover:bg-neutral-50">
                    <div
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${naoLida ? 'bg-sky-600' : 'bg-transparent'}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm ${naoLida ? 'font-semibold text-neutral-900' : 'text-neutral-700'}`}
                      >
                        {n.titulo}
                      </p>
                      {n.descricao && (
                        <p className="mt-0.5 line-clamp-2 text-sm text-neutral-700">
                          {n.descricao}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-neutral-500">{fmtRel(n.created_at)}</p>
                    </div>
                  </div>
                );

                return (
                  <li key={n.id}>
                    {n.link ? (
                      <Link
                        href={n.link}
                        onClick={() => {
                          setAberto(false);
                          if (naoLida) handleMarcarLida(n.id);
                        }}
                      >
                        {conteudo}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => naoLida && handleMarcarLida(n.id)}
                        className="w-full text-left"
                      >
                        {conteudo}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
