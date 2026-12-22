export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MIN_PASSWORD_LENGTH = 10;

const RTSP_CREDS_REGEX = /(rtsps?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi;
const RTSP_MASKED_REGEX = /rtsps?:\/\/\*{3}:\*{3}@/i;

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Valida requisitos mínimos de senha para cadastro, redefinição e troca.
 * @param {unknown} senha
 * @returns {{ valido: boolean, erro: string | null }}
 */
export function validarNovaSenha(senha) {
  if (typeof senha !== 'string' || senha.length < MIN_PASSWORD_LENGTH) {
    return {
      valido: false,
      erro: `A senha deve ter no mínimo ${MIN_PASSWORD_LENGTH} caracteres.`,
    };
  }
  return { valido: true, erro: null };
}

/**
 * Mascara credenciais embutidas em URLs RTSP/RTSPS (`rtsp://user:pass@` -> `rtsp://***:***@`).
 * @param {unknown} url
 * @returns {string | null}
 */
export function mascararUrlRtsp(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  return url.trim().replace(RTSP_CREDS_REGEX, '$1***:***@');
}

/**
 * Indica se a URL contém credenciais previamente mascaradas (`***:***@`).
 * @param {unknown} url
 * @returns {boolean}
 */
export function contemRtspMascarada(url) {
  return typeof url === 'string' && RTSP_MASKED_REGEX.test(url);
}

/**
 * Indica se a URL de imagem pertence a uma origem configurada em `next.config.mjs`
 * (`remotePatterns` ou caminho relativo `/`), permitindo otimização automática AVIF/WebP.
 * @param {unknown} src
 * @returns {boolean}
 */
export function isOptimizableImageUrl(src) {
  if (typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();

    const supaEnv = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (supaEnv) {
      try {
        const supaHost = new URL(supaEnv).hostname.toLowerCase();
        if (host === supaHost && parsed.pathname.startsWith('/storage/v1/object/public/')) {
          return true;
        }
      } catch {}
    }

    const r2Env = process.env.NEXT_PUBLIC_R2_PUBLIC_URL || process.env.R2_PUBLIC_URL;
    if (r2Env) {
      try {
        const r2Host = new URL(r2Env).hostname.toLowerCase();
        if (host === r2Host) return true;
      } catch {}
    }

    return false;
  } catch {
    return false;
  }
}
