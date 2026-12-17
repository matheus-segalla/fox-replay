'use client';

import React from 'react';
import { IconX } from '@/components/icons';

export default function NocTokenModal({ tokenInfo, onClose, onCopiar }) {
  if (!tokenInfo) return null;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-zinc-900 border border-emerald-500/40 rounded-3xl p-6 w-full max-w-md space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center">
          <h3 className="font-black text-xs uppercase tracking-wider text-emerald-400">
            Novo Token Gerado (Exibição Única)
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="text-zinc-400 hover:text-white w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center text-xs cursor-pointer"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[11px] text-zinc-300 leading-relaxed">
          Copie agora o novo token abaixo e atualize{' '}
          <code className="text-amber-400">/etc/foxreplay/config.json</code> no Raspberry Pi. Por segurança, ele não será exibido novamente após fechar esta janela.
        </p>
        <code className="block p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-amber-400 break-all select-all">
          {tokenInfo.novoToken}
        </code>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onCopiar(tokenInfo.novoToken)}
            className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase cursor-pointer"
          >
            Copiar Token
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs uppercase cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
