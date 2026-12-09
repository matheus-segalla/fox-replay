/**
 * Retorna a URL base pública da aplicação a partir de variável de ambiente fixa no servidor.
 * Nunca lê Host, X-Forwarded-Host ou Origin da requisição para evitar Host Header Injection.
 */
export function getServerAppUrl() {
  const raw =
    process.env.APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.NODE_ENV === 'production'
      ? 'https://www.foxreplay.com.br'
      : 'http://localhost:3000');

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Variável APP_URL / NEXT_PUBLIC_APP_URL inválida.');
  }

  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new Error('APP_URL deve usar HTTPS em produção.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('APP_URL deve usar protocolo http ou https.');
  }

  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
}
