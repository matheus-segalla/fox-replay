import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TOTEM_DIR = path.join(process.cwd(), 'scripts', 'totem');
const RELEASE_FILES = ['totem_fox.py', 'display.html'];

let cachedRelease = null;

function normalizarLf(conteudo) {
  return String(conteudo || '').replace(/\r\n/g, '\n');
}

function sha256Hex(texto) {
  return crypto.createHash('sha256').update(texto, 'utf8').digest('hex');
}

function extrairVersaoDaemon(conteudoPython) {
  const match = /^TOTEM_VERSION\s*=\s*["']([^"'\r\n]+)["']/m.exec(conteudoPython);
  return match ? match[1].trim() : '2.0.0';
}

function carregarReleaseDoDisco() {
  const files = {};
  let version = '2.0.0';

  for (const filename of RELEASE_FILES) {
    const fullPath = path.join(TOTEM_DIR, filename);
    if (!fs.existsSync(fullPath)) {
      if (filename === 'totem_fox.py') {
        throw new Error(`Arquivo oficial do totem ausente no servidor: ${filename}`);
      }
      continue;
    }

    const raw = fs.readFileSync(fullPath, 'utf8');
    const normalized = normalizarLf(raw);
    const hash = sha256Hex(normalized);

    if (filename === 'totem_fox.py') {
      version = extrairVersaoDaemon(normalized);
    }

    files[filename] = {
      sha256: hash,
      bytes: Buffer.byteLength(normalized, 'utf8'),
      content: normalized,
    };
  }

  return {
    version,
    sha256: files['totem_fox.py']?.sha256 || null,
    files,
  };
}

/**
 * Retorna os metadados (e opcionalmente o conteúdo) da release oficial do totem
 * embarcada no deploy atual do servidor.
 */
export function getTotemRelease({ incluirConteudo = false } = {}) {
  const useCache = process.env.NODE_ENV === 'production';
  const release = useCache && cachedRelease ? cachedRelease : carregarReleaseDoDisco();
  if (useCache) {
    cachedRelease = release;
  }

  const files = {};
  for (const [name, info] of Object.entries(release.files)) {
    files[name] = incluirConteudo
      ? { sha256: info.sha256, bytes: info.bytes, content: info.content }
      : { sha256: info.sha256, bytes: info.bytes };
  }

  return {
    version: release.version,
    sha256: release.sha256,
    files,
  };
}
