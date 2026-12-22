'use client';

import React, { useState } from 'react';
import { IconX } from '@/components/icons';

export default function NocConfirmModal({ config, onClose }) {
  const [textoDigitado, setTextoDigitado] = useState('');
  const [executando, setExecutando] = useState(false);

  if (!config) return null;

  const {
    titulo,
    descricao,
    detalhe,
    confirmLabel = 'Confirmar',
    tone = 'danger', // 'danger' | 'warning'
    confirmWord = null,
    onConfirm,
  } = config;

  const palavraOk = !confirmWord || textoDigitado.trim().toUpperCase() === confirmWord.toUpperCase();

  const handleConfirmar = async () => {
    if (!palavraOk || executando) return;
    setExecutando(true);
    try {
      await onConfirm?.();
      setTextoDigitado('');
      onClose();
    } finally {
      setExecutando(false);
    }
  };

  const handleFechar = () => {
    if (executando) return;
    setTextoDigitado('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-[60] flex items-center justify-center p-4 animate-fadeIn"
      onClick={handleFechar}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="noc-confirm-title"
        className={`bg-zinc-900 border rounded-3xl p-6 w-full max-w-md space-y-4 shadow-2xl ${
          tone === 'danger' ? 'border-red-500/40' : 'border-amber-500/40'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-start gap-3">
          <h3
            id="noc-confirm-title"
            className={`font-black text-xs uppercase tracking-wider ${
              tone === 'danger' ? 'text-red-400' : 'text-amber-400'
            }`}
          >
            {titulo}
          </h3>
          <button
            type="button"
            onClick={handleFechar}
            aria-label="Fechar confirmação"
            className="text-zinc-400 hover:text-white w-8 h-8 rounded-xl bg-zinc-800 flex items-center justify-center cursor-pointer shrink-0"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-200 leading-relaxed">{descricao}</p>

        {detalhe && (
          <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-zinc-400 break-words">
            {detalhe}
          </div>
        )}

        {confirmWord && (
          <div className="space-y-1.5">
            <label className="block text-[11px] text-zinc-400">
              Digite <strong className="text-white font-mono">{confirmWord}</strong> para confirmar:
            </label>
            <input
              type="text"
              autoFocus
              value={textoDigitado}
              onChange={(e) => setTextoDigitado(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && palavraOk && !executando) {
                  e.preventDefault();
                  handleConfirmar();
                }
              }}
              placeholder={confirmWord}
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-white focus:outline-none focus:border-red-500"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={executando}
            onClick={handleFechar}
            className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!palavraOk || executando}
            onClick={handleConfirmar}
            className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-40 transition-colors ${
              tone === 'danger'
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
            }`}
          >
            {executando ? 'Executando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
