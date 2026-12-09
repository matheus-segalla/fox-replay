/**
 * Limites compartilhados de tamanho e tipo MIME para ingestão de mídias do totem (AUD-04).
 */

export const MIN_VIDEO_BYTES = 50_000; // 50 KB
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB
export const MIN_THUMB_BYTES = 1;
export const MAX_THUMB_BYTES = 2 * 1024 * 1024; // 2 MB

export const ALLOWED_VIDEO_MIME_TYPES = new Set(['video/mp4']);
export const ALLOWED_THUMB_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

/**
 * Normaliza um cabeçalho Content-Type removendo parâmetros (ex.: `; codecs=...`).
 * @param {unknown} contentType
 * @returns {string}
 */
export function normalizarContentType(contentType) {
  if (typeof contentType !== 'string') return '';
  return contentType.split(';')[0].trim().toLowerCase();
}

/**
 * Valida o tamanho esperado (em bytes) enviado pelo totem em /api/totem/upload-url.
 * Mantém compatibilidade retroativa quando o valor é omitido (`ausente: true`).
 * @param {unknown} valor
 * @param {{ min: number, max: number }} bounds
 * @returns {{ ausente: boolean, valido: boolean, bytes: number | null }}
 */
export function validarTamanhoEsperado(valor, { min, max }) {
  if (valor === undefined || valor === null) {
    return { ausente: true, valido: true, bytes: null };
  }

  if (typeof valor === 'number' && Number.isInteger(valor) && valor >= min && valor <= max) {
    return { ausente: false, valido: true, bytes: valor };
  }

  return { ausente: false, valido: false, bytes: null };
}
