import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const BUCKET = 'replays';

/**
 * Baixa o MP4 bruto do Supabase Storage para o disco local do worker.
 */
export async function downloadRawVideo(supabase, rawPath, destFilePath) {
  const { data, error } = await supabase.storage.from(BUCKET).download(rawPath);
  if (error || !data) {
    throw new Error(`Falha ao baixar vídeo bruto (${rawPath}): ${error?.message || 'sem dados'}`);
  }

  const nodeReadable = Readable.fromWeb(data.stream());
  await pipeline(nodeReadable, createWriteStream(destFilePath));
}

/**
 * Faz upload do MP4 final validado para o Supabase Storage com Content-Type video/mp4.
 * Retorna a URL pública definitiva.
 */
export async function uploadFinalVideo(supabase, supabaseUrl, finalPath, sourceFilePath) {
  const fileBuffer = await fs.readFile(sourceFilePath);

  const { error } = await supabase.storage.from(BUCKET).upload(finalPath, fileBuffer, {
    contentType: 'video/mp4',
    cacheControl: 'public, max-age=432000',
    upsert: true,
  });

  if (error) {
    throw new Error(`Falha ao enviar vídeo final (${finalPath}): ${error.message}`);
  }

  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${finalPath}`;
}

/**
 * Remove o arquivo bruto após processamento bem-sucedido (quando habilitado).
 */
export async function deleteRawVideo(supabase, rawPath) {
  const { error } = await supabase.storage.from(BUCKET).remove([rawPath]);
  if (error) {
    throw new Error(`Falha ao remover bruto (${rawPath}): ${error.message}`);
  }
}
