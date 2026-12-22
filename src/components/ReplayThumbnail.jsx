'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { isOptimizableImageUrl } from '@/lib/validators';
import BrandLogo from '@/components/BrandLogo';

/**
 * Renderiza miniatura ultra-leve de replay sem sobrecarregar decodificadores ou tráfego de vídeo:
 * - Se houver `thumbnailUrl`, exibe a imagem JPEG leve (~25KB) com lazy loading nativo.
 * - Se não houver `thumbnailUrl` (replays legados ou sem imagem gerada) ou se houver erro
 *   de rede no 4G, exibe um poster esportivo elegante em SVG/CSS, ELIMINANDO completamente
 *   o carregamento de arquivos MP4 pesados na listagem de lances.
 */
export default function ReplayThumbnail({ thumbnailUrl, alt = 'Miniatura do lance' }) {
  const [urlComErro, setUrlComErro] = useState(null);
  const erroImagem = Boolean(thumbnailUrl && urlComErro === thumbnailUrl);

  return (
    <div className="w-full h-full relative bg-zinc-950 overflow-hidden select-none">
      {thumbnailUrl && !erroImagem ? (
        <Image
          src={thumbnailUrl}
          alt={alt}
          fill
          unoptimized={!isOptimizableImageUrl(thumbnailUrl)}
          loading="lazy"
          onError={() => setUrlComErro(thumbnailUrl)}
          sizes="(max-width: 640px) 100vw, (max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"
          className="object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
        />
      ) : (
        /* Poster esportivo estilizado sem consumo de banda de vídeo */
        <div className="w-full h-full flex flex-col items-center justify-center relative bg-gradient-to-br from-[#18191C] via-[#0B0C0E] to-[#000000] p-4 text-center">
          {/* Textura de fundo e linhas geométricas de quadra */}
          <div className="absolute inset-0 bg-[radial-gradient(#2D3139_1px,transparent_1px)] [background-size:16px_16px] opacity-30 pointer-events-none" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent pointer-events-none" />
          
          {/* Marca d'água sutil Fox Replay */}
          <div className="relative z-10 flex flex-col items-center gap-2 opacity-75 group-hover:opacity-95 transition-opacity">
            <BrandLogo variant="wordmark" className="h-6 w-auto" />
            <span className="text-[11px] font-medium text-[#9FA8B6]">
              Vídeo HD 30s
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
