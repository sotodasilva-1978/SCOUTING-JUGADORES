// ─── Copias de seguridad de la base de datos ────────────────────────────────
// Núcleo compartido entre la app (Plataforma → Copias de seguridad) y el
// script local `scripts/backup.ts`. No importa `./supabase` a propósito: recibe
// el cliente por parámetro para poder usarse también desde Node con la
// service key. Solo usa la API REST de Supabase, así que no cuesta nada extra.
// La copia es un único JSON autosuficiente: datos + fotos/escudos que usan.
import type { SupabaseClient } from '@supabase/supabase-js';

export const BACKUP_FORMAT = 'as-pro-scout-backup';
export const BACKUP_VERSION = 1;

// Orden de restauración: primero las tablas de las que dependen las demás
// (claves foráneas), después las que cuelgan de jugadores y partidos.
export const BACKUP_TABLES = [
  'clients',
  'clubs',
  'teams',
  'categories',
  'rating_weights',
  'profiles',
  'players',
  'matches',
  'player_career_entries',
  'player_contacts',
  'reports',
  'videos',
  'history_logs',
  'client_club_visibility',
] as const;

export type BackupScope = 'full' | 'client';
type Row = Record<string, any>;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  created_at: string;
  scope: BackupScope;
  client_id: string | null;
  client_name: string | null;
  counts: Record<string, number>;
  tables: Record<string, Row[]>;
  // Archivos de Storage referenciados por los datos: "bucket/ruta" → contenido.
  files?: Record<string, { type: string; data: string }>;
  warnings: string[];
}

export type ProgressFn = (msg: string) => void;

const PAGE_SIZE = 1000;
const IN_CHUNK = 100;   // ids por filtro `.in()` (la URL no puede crecer sin límite)
const UPSERT_CHUNK = 200;

const isMissingTable = (err: any) =>
  err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist|schema cache/i.test(err?.message || '') && !/column/i.test(err?.message || '');

// Descarga todas las filas de una consulta, página a página.
async function fetchAll(
  sb: SupabaseClient,
  table: string,
  filter?: (q: any) => any
): Promise<Row[]> {
  const rows: Row[] = [];
  let ordered = true;
  for (let from = 0; ; from += PAGE_SIZE) {
    let q: any = sb.from(table).select('*');
    if (filter) q = filter(q);
    if (ordered) q = q.order('id', { ascending: true });
    const { data, error } = await q.range(from, from + PAGE_SIZE - 1);
    if (error) {
      // Alguna tabla podría no tener columna `id`: reintenta sin ordenar.
      if (ordered && /id/.test(error.message || '') && !isMissingTable(error)) {
        ordered = false; from -= PAGE_SIZE; continue;
      }
      throw error;
    }
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

async function fetchByIds(sb: SupabaseClient, table: string, column: string, ids: string[]): Promise<Row[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  const rows: Row[] = [];
  for (let i = 0; i < unique.length; i += IN_CHUNK) {
    const chunk = unique.slice(i, i + IN_CHUNK);
    rows.push(...await fetchAll(sb, table, q => q.in(column, chunk)));
  }
  return rows;
}

const dedupeById = (rows: Row[]) => {
  const seen = new Map<string, Row>();
  rows.forEach(r => seen.set(r.id ?? JSON.stringify(r), r));
  return [...seen.values()];
};

const pluck = (rows: Row[], col: string) => rows.map(r => r[col]).filter(Boolean) as string[];

// ── Archivos de Storage (fotos de jugadores, escudos, fondos) ───────────────
const STORAGE_URL_RE = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/;

// Recorre todos los textos de la copia buscando enlaces a Storage.
// Devuelve "bucket/ruta" → un enlace con el que descargarlo.
function storageRefs(tables: Record<string, Row[]>): Map<string, string> {
  const refs = new Map<string, string>();
  for (const rows of Object.values(tables)) {
    for (const row of rows) {
      for (const v of Object.values(row)) {
        if (typeof v !== 'string') continue;
        const m = v.match(STORAGE_URL_RE);
        if (m) refs.set(`${m[1]}/${decodeURIComponent(m[2])}`, v);
      }
    }
  }
  return refs;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const splitRef = (ref: string) => { const i = ref.indexOf('/'); return [ref.slice(0, i), ref.slice(i + 1)] as const; };

async function downloadFiles(sb: SupabaseClient, tables: Record<string, Row[]>, warnings: string[], onProgress: ProgressFn) {
  const files: NonNullable<BackupFile['files']> = {};
  const refs = [...storageRefs(tables)];
  for (let i = 0; i < refs.length; i++) {
    const [ref, url] = refs[i];
    onProgress(`Copiando fotos y escudos (${i + 1}/${refs.length})...`);
    let blob: Blob | null = null;
    try {
      const res = await fetch(url);              // enlace público o firmado
      if (res.ok) blob = await res.blob();
    } catch { /* se intenta por la API */ }
    if (!blob) {
      const [bucket, path] = splitRef(ref);
      const { data } = await sb.storage.from(bucket).download(path);
      blob = data;
    }
    if (blob) files[ref] = { type: blob.type || 'application/octet-stream', data: toBase64(await blob.arrayBuffer()) };
    else warnings.push(`No se pudo copiar el archivo ${ref}`);
  }
  return files;
}

// ── Crear copia ──────────────────────────────────────────────────────────────
export async function createBackup(
  sb: SupabaseClient,
  opts: { scope: BackupScope; clientId?: string | null; includeFiles?: boolean },
  onProgress: ProgressFn = () => {}
): Promise<BackupFile> {
  const tables: Record<string, Row[]> = {};
  const warnings: string[] = [];

  const safe = async (table: string, fn: () => Promise<Row[]>) => {
    onProgress(`Copiando ${table}...`);
    try {
      tables[table] = await fn();
    } catch (err: any) {
      if (isMissingTable(err)) return; // tabla que no existe en este proyecto
      warnings.push(`${table}: ${err?.message || err}`);
    }
  };

  let clientName: string | null = null;

  if (opts.scope === 'full') {
    for (const t of BACKUP_TABLES) await safe(t, () => fetchAll(sb, t));
  } else {
    const cid = opts.clientId;
    if (!cid) throw new Error('Selecciona un equipo para la copia.');

    await safe('clients', () => fetchAll(sb, 'clients', q => q.eq('id', cid)));
    if (!tables.clients?.length) throw new Error('No se encontró el equipo seleccionado.');
    clientName = tables.clients[0].name ?? null;

    await safe('profiles', () => fetchAll(sb, 'profiles', q => q.eq('club_id', cid)));
    await safe('rating_weights', () => fetchAll(sb, 'rating_weights', q => q.eq('club_id', cid)));
    await safe('client_club_visibility', () => fetchAll(sb, 'client_club_visibility', q => q.eq('client_id', cid)));
    await safe('players', () => fetchAll(sb, 'players', q => q.eq('owner_club_id', cid)));
    const playerIds = pluck(tables.players || [], 'id');

    for (const t of ['player_career_entries', 'player_contacts', 'reports', 'videos', 'history_logs']) {
      await safe(t, () => fetchByIds(sb, t, 'player_id', playerIds));
    }

    // Partidos del equipo + los que citen sus informes/vídeos.
    await safe('matches', async () => {
      const own = await fetchAll(sb, 'matches', q => q.eq('owner_club_id', cid));
      const ownIds = new Set(own.map(m => m.id));
      const refIds = [...pluck(tables.reports || [], 'match_id'), ...pluck(tables.videos || [], 'match_id')]
        .filter(id => !ownIds.has(id));
      return dedupeById([...own, ...await fetchByIds(sb, 'matches', 'id', refIds)]);
    });

    // Filas del catálogo compartido que referencian sus datos (para que la
    // restauración no falle por claves foráneas). Restaurarlas no pisa nada
    // que haya cambiado, salvo esas mismas filas.
    await safe('clubs', () => fetchByIds(sb, 'clubs', 'id', [
      ...pluck(tables.players || [], 'club_id'),
      ...pluck(tables.player_career_entries || [], 'club_id'),
      ...pluck(tables.client_club_visibility || [], 'club_id'),
    ]));
    await safe('teams', () => fetchByIds(sb, 'teams', 'id', pluck(tables.players || [], 'current_team_id')));
  }

  const files = opts.includeFiles === false ? undefined : await downloadFiles(sb, tables, warnings, onProgress);

  const counts: Record<string, number> = {};
  for (const [t, rows] of Object.entries(tables)) counts[t] = rows.length;
  if (files) counts.files = Object.keys(files).length;

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    created_at: new Date().toISOString(),
    scope: opts.scope,
    client_id: opts.scope === 'client' ? opts.clientId ?? null : null,
    client_name: clientName,
    counts,
    tables,
    files,
    warnings,
  };
}

export function backupFileName(b: Pick<BackupFile, 'scope' | 'client_name' | 'created_at'>): string {
  const d = new Date(b.created_at); // hora local, que es la que se ve en el ordenador
  const p2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}`;
  const who = b.scope === 'full'
    ? 'completa'
    : 'equipo-' + (b.client_name || 'sin-nombre').toLowerCase().normalize('NFD')
        .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `backup_${who}_${stamp}.json`;
}

export function parseBackup(text: string): BackupFile {
  let data: any;
  try { data = JSON.parse(text); } catch { throw new Error('El archivo no es un JSON válido.'); }
  if (data?.format !== BACKUP_FORMAT || typeof data.tables !== 'object') {
    throw new Error('El archivo no es una copia de seguridad de AS PRO SCOUT.');
  }
  if (data.version > BACKUP_VERSION) {
    throw new Error('La copia se creó con una versión más nueva de la app.');
  }
  return data as BackupFile;
}

// ── Restaurar copia ──────────────────────────────────────────────────────────
// Modo "fusionar": cada fila de la copia se inserta o se sobrescribe por su id.
// Lo borrado vuelve a aparecer y lo modificado vuelve al estado de la copia;
// lo creado después de la copia NO se borra.
//
// Usa la función `restore_backup_rows` (backup_restore_migration.sql), que
// escribe saltándose las políticas RLS y solo la puede usar el SUPERADMIN.
// Si aún no se ha creado, se restaura con los permisos normales del usuario.
export interface RestoreResult {
  restored: Record<string, number>;
  failed: { table: string; id?: string; error: string }[];
  skippedTables: string[];
  secureRestore: boolean;
}

const unknownColumn = (err: any): string | null => {
  const msg = err?.message || '';
  const m = msg.match(/Could not find the '([^']+)' column/i)
    || (err?.code === '428C9' ? msg.match(/column "([^"]+)"/i) : null);
  return m ? m[1] : null;
};
const isRlsError = (err: any) => err?.code === '42501' || /row-level security/i.test(err?.message || '');
const isMissingRpc = (err: any) => err?.code === 'PGRST202' || err?.code === '42883';

export async function restoreBackup(
  sb: SupabaseClient,
  backup: BackupFile,
  onProgress: ProgressFn = () => {}
): Promise<RestoreResult> {
  const result: RestoreResult = { restored: {}, failed: [], skippedTables: [], secureRestore: true };
  const known = BACKUP_TABLES as readonly string[];
  const order = [...known, ...Object.keys(backup.tables).filter(t => !known.includes(t))];

  const write = async (table: string, rows: Row[], ignoreDuplicates = false): Promise<{ error: any }> => {
    if (result.secureRestore && !ignoreDuplicates) {
      const { error } = await sb.rpc('restore_backup_rows', { p_table: table, p_rows: rows });
      if (!error || !isMissingRpc(error)) return { error };
      result.secureRestore = false;
    }
    return sb.from(table).upsert(rows, { ignoreDuplicates });
  };

  for (const table of order) {
    let rows = backup.tables[table];
    if (!rows?.length) continue;
    result.restored[table] = 0;
    const dropped = new Set<string>();

    for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
      onProgress(`Restaurando ${table} (${Math.min(i + UPSERT_CHUNK, rows.length)}/${rows.length})...`);
      let chunk = rows.slice(i, i + UPSERT_CHUNK);

      for (let attempt = 0; attempt < 20; attempt++) {
        const { error } = await write(table, chunk);
        if (!error) { result.restored[table] += chunk.length; break; }

        if (isMissingTable(error) && !unknownColumn(error)) {
          result.skippedTables.push(table);
          i = rows.length; break;
        }
        // Columna que ya no existe en la BD actual: se descarta y se reintenta.
        const col = unknownColumn(error);
        if (col && !dropped.has(col)) {
          dropped.add(col);
          rows = rows.map(({ [col]: _omit, ...rest }) => rest);
          chunk = rows.slice(i, i + UPSERT_CHUNK);
          continue;
        }
        // Cualquier otro error: fila a fila, para salvar todo lo posible.
        for (const row of chunk) {
          let { error: rowErr } = await write(table, [row]);
          // Sin permiso para actualizar (RLS): al menos re-crea las que falten.
          if (rowErr && isRlsError(rowErr)) ({ error: rowErr } = await write(table, [row], true));
          if (rowErr) result.failed.push({ table, id: row.id, error: rowErr.message });
          else result.restored[table] += 1;
        }
        break;
      }
    }
  }

  // Fotos, escudos y fondos: se vuelven a subir a la misma ruta, así los
  // enlaces guardados en los datos siguen funcionando.
  const files = Object.entries(backup.files || {});
  if (files.length) result.restored.files = 0;
  for (let i = 0; i < files.length; i++) {
    const [ref, f] = files[i];
    onProgress(`Restaurando fotos y escudos (${i + 1}/${files.length})...`);
    const [bucket, path] = splitRef(ref);
    const { error } = await sb.storage.from(bucket).upload(path, new Blob([fromBase64(f.data)], { type: f.type }), {
      upsert: true, contentType: f.type, cacheControl: '3600',
    });
    if (error) result.failed.push({ table: 'files', id: ref, error: error.message });
    else result.restored.files += 1;
  }
  return result;
}
