import React from 'react';
import Image from 'next/image';
import { getIniciais } from '@/lib/formatters';
import { isOptimizableImageUrl } from '@/lib/validators';

const SIZE_STYLES = {
  sm: {
    box: 'w-9 h-9 rounded-xl',
    padding: 'p-1',
    text: 'text-xs',
    sizes: '36px',
  },
  md: {
    box: 'w-11 h-11 rounded-xl',
    padding: 'p-1.5',
    text: 'text-xs',
    sizes: '44px',
  },
  lg: {
    box: 'w-20 h-20 sm:w-24 sm:h-24 rounded-2xl',
    padding: 'p-1.5 sm:p-2',
    text: 'text-lg sm:text-xl',
    sizes: '(max-width: 640px) 80px, 96px',
  },
};

/**
 * Avatar oficial da arena com enquadramento inteiro (object-contain) e fundo claro.
 */
export default function ArenaAvatar({
  src,
  name = 'Arena',
  size = 'md',
  className = '',
  fallbackText = null,
}) {
  const cfg = SIZE_STYLES[size] || SIZE_STYLES.md;

  if (src) {
    return (
      <div
        className={`${cfg.box} ${cfg.padding} bg-white border border-[#2D3139] overflow-hidden shrink-0 flex items-center justify-center ${className}`.trim()}
      >
        <div className="relative w-full h-full">
          <Image
            src={src}
            alt={name || 'Arena'}
            fill
            sizes={cfg.sizes}
            unoptimized={!isOptimizableImageUrl(src)}
            className="object-contain"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${cfg.box} bg-[#22242A] border border-[#2D3139] text-[#F8A902] font-black tracking-wider ${cfg.text} overflow-hidden shrink-0 flex items-center justify-center ${className}`.trim()}
    >
      {fallbackText || getIniciais(name)}
    </div>
  );
}
