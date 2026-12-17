'use client';

import React from 'react';
import { IconX } from '@/components/icons';

function montarMensagemCredenciais(info) {
  const origem = typeof window !== 'undefined' ? window.location.origin : 'https://www.foxreplay.com.br';
  if (info.gestor.contaExistente) {
    return (
      `🏟️ *Bem-vindo à Fox Replay — ${info.arena.nome}!*\n\n` +
      `Sua arena já foi ativada no seu cadastro existente (${info.gestor.email}).\n` +
      `Acesse seu Painel do Gestor usando sua senha atual em:\n${origem}/entrar`
    );
  }
  return (
    `🏟️ *Bem-vindo à Fox Replay — ${info.arena.nome}!*\n\n` +
    `Sua conta de Gestor (${info.gestor.email}) foi criada!\n` +
    `Use o link exclusivo abaixo para definir sua senha e ativar seu acesso:\n` +
    `🔗 ${info.gestor.linkAtivacao || `${origem}/entrar`}`
  );
}

export default function NocCreateArenaModal({
  aberto,
  onClose,
  form,
  setForm,
  criando,
  acessoGerado,
  onSubmit,
  onCopiarToast,
  onAbrirDashboardNovaArena,
}) {
  if (!aberto) return null;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 w-full max-w-lg space-y-5 shadow-2xl max-h-[85dvh] overflow-y-auto overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center">
          <h3 className="font-black text-xs uppercase tracking-wider text-amber-400">
            {acessoGerado ? 'Arena Provisionada com Sucesso!' : 'Nova Arena Parceira + Gestor'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="text-zinc-400 hover:text-white w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center text-xs cursor-pointer active:scale-95"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        {acessoGerado ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-zinc-950 border border-emerald-500/30 space-y-2 text-xs">
              <p className="text-emerald-400 font-bold">✓ {acessoGerado.arena.nome} ativada!</p>
              <p className="text-zinc-300">
                <strong>E-mail do Gestor:</strong> {acessoGerado.gestor.email}
              </p>
              {acessoGerado.gestor.contaExistente ? (
                <p className="text-amber-300 text-[11px]">
                  Este e-mail já possuía conta (ex.: atleta). A arena foi vinculada ao mesmo login sem alterar a senha atual.
                </p>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-zinc-300">
                    <strong>Link de Ativação Único:</strong>
                  </p>
                  <code className="block bg-zinc-900 px-2.5 py-1.5 rounded-lg text-amber-400 font-mono text-[11px] break-all select-all">
                    {acessoGerado.gestor.linkAtivacao || 'Convite gerado'}
                  </code>
                  <p className="text-[11px] text-zinc-400">
                    O gestor definirá sua própria senha (mín. 10 caracteres) ao abrir o link.
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(montarMensagemCredenciais(acessoGerado));
                  onCopiarToast('Mensagem de acesso copiada!');
                }}
                className="py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs uppercase cursor-pointer"
              >
                Copiar Acesso
              </button>
              <button
                type="button"
                onClick={() => {
                  const txt = encodeURIComponent(montarMensagemCredenciais(acessoGerado));
                  window.open(`https://api.whatsapp.com/send?text=${txt}`, '_blank', 'noopener,noreferrer');
                }}
                className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase cursor-pointer"
              >
                Enviar no WhatsApp
              </button>
            </div>

            <button
              type="button"
              onClick={() => onAbrirDashboardNovaArena(acessoGerado.arena.id)}
              className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase tracking-wider cursor-pointer"
            >
              Abrir Dashboard da Nova Arena ➔
            </button>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                Nome do Complexo Esportivo
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={form.nome}
                onChange={(e) => setForm((p) => ({ ...p, nome: e.target.value }))}
                placeholder="Ex: Arena Sunset Beach Tennis"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                  Cidade
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={form.cidade}
                  onChange={(e) => setForm((p) => ({ ...p, cidade: e.target.value }))}
                  placeholder="Campinas"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                  UF
                </label>
                <input
                  type="text"
                  required
                  maxLength={2}
                  value={form.estado}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, estado: e.target.value.toUpperCase() }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white text-center uppercase focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                  Cota de Quadras
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={form.limite_quadras}
                  onChange={(e) => {
                    const qtd = Math.max(1, parseInt(e.target.value, 10) || 1);
                    setForm((p) => ({
                      ...p,
                      limite_quadras: qtd,
                      plano_nome: `Plano ${qtd} ${qtd === 1 ? 'Quadra' : 'Quadras'}`,
                    }));
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                  Nome do Plano
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={form.plano_nome}
                  onChange={(e) => setForm((p) => ({ ...p, plano_nome: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-zinc-800 space-y-3">
              <span className="block text-[10px] font-mono uppercase text-amber-400 font-bold">
                Conta do Gestor (Dono da Arena)
              </span>
              <input
                type="text"
                maxLength={120}
                value={form.nome_gestor}
                onChange={(e) => setForm((p) => ({ ...p, nome_gestor: e.target.value }))}
                placeholder="Nome do responsável (opcional)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
              />
              <input
                type="email"
                required
                maxLength={160}
                value={form.email_gestor}
                onChange={(e) => setForm((p) => ({ ...p, email_gestor: e.target.value }))}
                placeholder="gestor@arena.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
              />
              <input
                type="tel"
                maxLength={32}
                value={form.telefone_gestor}
                onChange={(e) => setForm((p) => ({ ...p, telefone_gestor: e.target.value }))}
                placeholder="Telefone / WhatsApp do gestor (ex: (11) 99999-9999)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <button
              type="submit"
              disabled={criando}
              className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase tracking-wider disabled:opacity-50 cursor-pointer"
            >
              {criando ? 'Provisionando Arena...' : 'Criar Arena e Gerar Acesso ➔'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
