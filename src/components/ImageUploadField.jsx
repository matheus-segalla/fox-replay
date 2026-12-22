'use client';

import React, { useRef, useState } from 'react';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import { isOptimizableImageUrl } from '@/lib/validators';
import { validarUrlHttp } from '@/lib/auth';

const TIPOS_PERMITIDOS = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024; // 5MB

export default function ImageUploadField({
  arenaId,
  prefixo = 'imagem',
  value = '',
  onChange,
  label = 'Imagem',
  hint = 'PNG, JPG ou WebP até 5MB',
  compact = false,
}) {
  const inputRef = useRef(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [mostrarUrlManual, setMostrarUrlManual] = useState(false);

  const handleSelecionarArquivo = async (e) => {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;
    setErro('');

    if (!arenaId) {
      setErro('Selecione uma arena antes de enviar imagens.');
      return;
    }

    if (!TIPOS_PERMITIDOS.includes(arquivo.type)) {
      setErro('Formato inválido. Envie PNG, JPG ou WebP.');
      return;
    }

    if (arquivo.size > MAX_BYTES) {
      setErro('Imagem muito grande. Limite máximo: 5MB.');
      return;
    }

    setEnviando(true);
    try {
      const ext =
        arquivo.type === 'image/png'
          ? 'png'
          : arquivo.type === 'image/webp'
          ? 'webp'
          : 'jpg';
      const caminho = `${arenaId}/${prefixo}_${Date.now()}.${ext}`;

      const { error: errUpload } = await supabase.storage
        .from('midia-arenas')
        .upload(caminho, arquivo, {
          contentType: arquivo.type,
          upsert: true,
        });

      if (errUpload) throw errUpload;

      const { data: urlData } = supabase.storage
        .from('midia-arenas')
        .getPublicUrl(caminho);

      if (urlData?.publicUrl) {
        onChange(urlData.publicUrl);
      }
    } catch (err) {
      console.error('Erro no upload de imagem:', err);
      setErro(
        err.message?.includes('Bucket')
          ? 'Bucket midia-arenas ainda não foi criado (execute a Migração SQL V3).'
          : err.message || 'Falha ao enviar imagem.'
      );
    } finally {
      setEnviando(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const temPreviewValido = Boolean(value && validarUrlHttp(value));

  return (
    <div className="space-y-2">
      {label && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold text-[#9FA8B6] uppercase tracking-wider">
            {label}
          </span>
          {hint && !compact && (
            <span className="text-[10px] text-[#8A93A2] font-normal">{hint}</span>
          )}
        </div>
      )}

      <div className="flex items-center gap-2.5">
        {temPreviewValido && (
          <div className="w-10 h-10 rounded-xl border border-[#2D3139] bg-[#0B0C0E] p-1 shrink-0 relative overflow-hidden">
            <Image src={value} alt={label} fill unoptimized={!isOptimizableImageUrl(value)} className="object-contain p-0.5" />
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleSelecionarArquivo}
          className="hidden"
        />

        <button
          type="button"
          disabled={enviando || !arenaId}
          onClick={() => inputRef.current?.click()}
          className={`flex-1 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 ${
            temPreviewValido
              ? 'bg-[#22242A] border-[#2D3139] text-[#ECF0F5] hover:border-[#F8A902] hover:text-[#FBBF24]'
              : 'bg-[#F8A902]/12 border-[#F8A902]/35 text-[#FBBF24] hover:bg-[#F8A902]/20'
          }`}
        >
          {enviando ? (
            <>
              <span className="w-3.5 h-3.5 border-2 border-[#F8A902] border-t-transparent rounded-full animate-spin" />
              <span>Enviando...</span>
            </>
          ) : (
            <span>{temPreviewValido ? 'Trocar imagem' : 'Enviar imagem'}</span>
          )}
        </button>

        {temPreviewValido && (
          <button
            type="button"
            onClick={() => onChange('')}
            title="Remover imagem"
            aria-label="Remover imagem"
            className="px-2.5 py-2 rounded-xl bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/30 text-[#F87171] text-[11px] font-bold transition-colors cursor-pointer"
          >
            ✕
          </button>
        )}
      </div>

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMostrarUrlManual((v) => !v)}
          className="text-[10px] text-[#8A93A2] hover:text-[#ECF0F5] underline cursor-pointer"
        >
          {mostrarUrlManual ? 'Ocultar campo de URL' : 'Ou colar URL externa'}
        </button>
      </div>

      {mostrarUrlManual && (
        <input
          type="url"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://exemplo.com/imagem.png"
          className="w-full px-3 py-2 bg-[#0B0C0E] border border-[#2D3139] rounded-lg text-xs text-[#ECF0F5] placeholder:text-[#8A93A2] font-medium focus:outline-none focus:border-[#F8A902]"
        />
      )}

      {erro && <p className="text-[11px] text-[#F87171] font-medium">{erro}</p>}
    </div>
  );
}
