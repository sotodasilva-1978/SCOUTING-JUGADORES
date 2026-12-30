// Se conserva el nombre del comando; ahora solo permite inventario sin escrituras.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseStorageReference, type PrivateBucket } from '../src/lib/storageRefs';

type Row = Record<string, unknown>;
type Reference = { table: 'players' | 'clients'; id: string; field: string; value: string; owner: string; bucket: PrivateBucket; path: string };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buckets: PrivateBucket[] = ['player-photos', 'club-logos', 'imagenes-ayuda', 'client-assets'];

async function allRows(sb: SupabaseClient, table: string, columns: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.from(table).select(columns).order('id').range(offset, offset + 999);
    if (error) throw error;
    const page: unknown = data;
    if (!Array.isArray(page) || !page.every((row): row is Row =>
      row !== null && typeof row === 'object' && !Array.isArray(row))) {
      throw new Error(`Respuesta inesperada al inventariar ${table}.`);
    }
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

async function listPaths(sb: SupabaseClient, bucket: string, prefix = ''): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { offset, limit: 1000, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw error;
    for (const entry of data) {
      const objectPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) paths.push(...await listPaths(sb, bucket, objectPath));
      else paths.push(objectPath);
    }
    if (data.length < 1000) return paths;
  }
}

async function main() {
  if (process.argv.includes('--help')) {
    console.log('tsx scripts/rotate-private-assets.ts --preview\nSolo inventario. No mueve, cambia ni elimina archivos o referencias. --apply no esta permitido.');
    return;
  }
  if (process.argv.includes('--apply')) throw new Error('La rotacion esta deshabilitada: deben conservarse todas las rutas y archivos. No se ha accedido a Supabase.');
  if (!process.argv.includes('--preview')) throw new Error('Indica --preview. No se ha accedido a Supabase.');
  dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
  dotenv.config({ path: path.join(root, '.env'), quiet: true });
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error('Faltan VITE_SUPABASE_URL y SUPABASE_SERVICE_KEY (sin prefijo VITE_ para la clave secreta).');
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: bucketData, error: bucketError } = await sb.storage.listBuckets();
  if (bucketError) throw bucketError;
  const existingBuckets = buckets.filter(bucket => bucketData.some(item => item.id === bucket));
  const [players, clients, clubs] = await Promise.all([
    allRows(sb, 'players', 'id,owner_club_id,avatar_url'),
    allRows(sb, 'clients', 'id,name,logo_url,background_image_url'),
    allRows(sb, 'clubs', 'id,logo_url'),
  ]);
  const catalogPaths = new Set(clubs.flatMap(row => {
    const ref = typeof row.logo_url === 'string' ? parseStorageReference(row.logo_url, url) : null;
    if (ref && (ref.bucket !== 'club-logos' || !(
      ref.path === `${row.id}.png` || new RegExp(`^${row.id}-[0-9]+[.]png$`).test(ref.path)
    ))) throw new Error('Un escudo del catalogo usa una ruta no verificable. No se modifica.');
    return ref ? [`${ref.bucket}/${ref.path}`] : [];
  }));
  const references: Reference[] = [];
  const legacyOwners = new Map<string, string>();
  for (const [table, rows, fields] of [
    ['players', players, ['avatar_url']], ['clients', clients, ['logo_url', 'background_image_url']],
  ] as const) {
    for (const row of rows) for (const field of fields) {
      const value = row[field];
      if (typeof value !== 'string') continue;
      const ref = parseStorageReference(value, url);
      if (!ref) continue;
      const owner = table === 'players' ? row.owner_club_id : row.id;
      if (typeof owner !== 'string' || typeof row.id !== 'string') throw new Error('Referencia sin propietario. Reconciliar antes de continuar.');
      const source = `${ref.bucket}/${ref.path}`;
      if (table === 'players' && (ref.bucket !== 'player-photos' || !(
        ref.path.startsWith(`${owner}/${row.id}/`) || ref.path === `${owner}/${row.id}.jpg`
        || ref.path === `sin-club/${row.id}.jpg`
      ))) throw new Error('Una foto apunta fuera de la ruta de su jugador/cliente. Requiere revision; no se modifica.');
      if (table === 'clients') {
        if (ref.bucket === 'client-assets') {
          if (!ref.path.startsWith(`${owner}/`)) throw new Error('Archivo de marca asociado a otro cliente.');
        } else {
          if (ref.bucket !== (field === 'logo_url' ? 'club-logos' : 'imagenes-ayuda')) {
            throw new Error('Una imagen de marca usa un bucket inesperado. No se modifica.');
          }
          if (legacyOwners.has(source) && legacyOwners.get(source) !== owner) {
            throw new Error('Un archivo privado antiguo esta asociado a varios clientes. No se modifica.');
          }
          legacyOwners.set(source, owner);
        }
      }
      if (catalogPaths.has(source)) {
        throw new Error('Hay un archivo usado a la vez por el catalogo y por datos privados. Requiere revision; no se modifica.');
      }
      references.push({ table, id: row.id, field, value, owner, ...ref });
    }
  }
  const inventory = (await Promise.all(existingBuckets.map(async bucket =>
    (await listPaths(sb, bucket)).map(objectPath => ({ bucket, path: objectPath }))
  ))).flat();
  const available = new Set(inventory.map(item => `${item.bucket}/${item.path}`));
  if (references.some(ref => !available.has(`${ref.bucket}/${ref.path}`))
    || [...catalogPaths].some(ref => !available.has(ref))) {
    throw new Error('Hay referencias a archivos inexistentes. No se modifica ninguna referencia.');
  }
  const signed = references.filter(ref => ref.value.includes('/storage/v1/object/sign/')).length;
  console.log(`Referencias privadas: ${references.length}. Objetos existentes: ${inventory.length}. Referencias firmadas: ${signed}.`);
  console.log(`Buckets de datos publicos: ${bucketData.filter(item => existingBuckets.some(bucket => bucket === item.id) && item.public).length}.`);
  console.log('Solo inventario. No se ha modificado ningun dato, ruta ni archivo. No certifica RLS ni revoca enlaces firmados.');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Error en el inventario. No se han realizado escrituras.');
  process.exitCode = 1;
});
