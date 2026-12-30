export const PRIVATE_BUCKETS = ['player-photos', 'club-logos', 'imagenes-ayuda', 'client-assets'] as const;
export type PrivateBucket = typeof PRIVATE_BUCKETS[number];
const isPrivateBucket = (bucket: string): bucket is PrivateBucket => PRIVATE_BUCKETS.some(item => item === bucket);

export function storageReference(bucket: PrivateBucket, path: string, version?: string): string {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `storage://${bucket}/${encodedPath}${version ? `#v=${encodeURIComponent(version)}` : ''}`;
}

export function playerPhotoPath(playerId: string, ownerClientId: string, existingSource?: string | null, projectUrl?: string): string {
  const reference = existingSource ? parseStorageReference(existingSource, projectUrl) : null;
  if (!reference) return `${ownerClientId}/${playerId}.jpg`;
  if (reference.bucket !== 'player-photos' || !(
    reference.path === `${ownerClientId}/${playerId}.jpg`
    || reference.path === `sin-club/${playerId}.jpg`
    || reference.path.startsWith(`${ownerClientId}/${playerId}/`)
  )) throw new Error('La ruta de la foto no corresponde al jugador y su cliente. No se ha cambiado el archivo.');
  return reference.path;
}

export function parseStorageReference(value: string, projectUrl?: string): { bucket: PrivateBucket; path: string } | null {
  let bucket: string;
  let path: string;
  if (value.startsWith('storage://')) {
    const match = /^storage:\/\/([^/]+)\/(.+)$/.exec(value);
    if (!match) throw new Error('Referencia de archivo inválida.');
    bucket = match[1];
    path = decodeURIComponent(match[2].split(/[?#]/, 1)[0]);
  } else {
    let url: URL;
    try { url = new URL(value); } catch { return null; }
    if (projectUrl && url.origin !== new URL(projectUrl).origin) return null;
    const match = /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/.exec(url.pathname);
    if (!match) return null;
    bucket = match[1];
    path = decodeURIComponent(match[2]);
  }
  if (!isPrivateBucket(bucket)) return null;
  if (!path || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Ruta de archivo inválida.');
  }
  return { bucket, path };
}
