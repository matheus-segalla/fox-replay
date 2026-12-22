/* eslint-disable @next/next/no-img-element */
import React from 'react';

const BRAND_VARIANTS = {
  shield: {
    src: '/brand/fox-replay-logo.svg',
    width: 1024,
    height: 1024,
  },
  wordmark: {
    src: '/brand/fox-replay-wordmark.svg',
    width: 950,
    height: 462,
  },
};

/**
 * Componente oficial da marca Fox Replay.
 * Renderiza via <img> apontando para os SVGs estáticos em /brand/ para evitar
 * colisões de IDs de gradientes e clipPath no DOM.
 */
export default function BrandLogo({
  variant = 'wordmark',
  className = '',
  priority = false,
  loading,
  width,
  height,
  alt = 'Fox Replay',
  ...props
}) {
  const config = BRAND_VARIANTS[variant] || BRAND_VARIANTS.wordmark;

  return (
    <img
      src={config.src}
      alt={alt}
      width={width ?? config.width}
      height={height ?? config.height}
      loading={loading ?? (priority ? 'eager' : 'lazy')}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      className={`object-contain select-none ${className}`.trim()}
      {...props}
    />
  );
}
