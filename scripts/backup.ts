// ─── Copia de seguridad local de Supabase ───────────────────────────────────
// Se ejecuta en tu ordenador (no en Vercel), con la service key del .env.
// Usa el mismo formato de archivo que la app, así que una copia hecha aquí se
// puede restaurar desde Plataforma y viceversa.
//
//   npm run backup                          copia completa + fotos y escudos
//   npm run backup -- --equipo "Nombre"     copia de un equipo (nombre o id)
//   npm run restore -- <archivo.json>       muestra qué contiene la copia
//   npm run restore -- <archivo.json> --si  la restaura en Supabase
//
// Opciones: --destino <carpeta>  --conservar <n>  --sin-archivos
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { backupFileName, createBackup, parseBackup, restoreBackup, type BackupFile } from '../src/lib/backup.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(ROOT, '.env.local'), quiet: true });
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const positional = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.match(/^--(equipo|destino|conservar)$/));

const DEST = path.resolve(opt('--destino') || process.env.BACKUP_DIR || path.join(ROOT, '..', 'BACKUPS', 'supabase'));
const FILES_DIR = path.join(DEST, 'archivos');
const KEEP = Number(opt('--conservar') || 30);

const log = (msg: string) => console.log(`[${new Date().toLocaleString('es-ES')}] ${msg}`);

function client(): SupabaseClient {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    throw new Error('Falta VITE_SUPABASE_URL o la service key (SUPABASE_SERVICE_KEY) en el .env');
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// ── Archivos de Storage (fotos, escudos…) ───────────────────────────────────
// Se guardan en una carpeta espejo común (`archivos/<bucket>/…`), de forma
// incremental: solo se descarga lo nuevo o lo que ha cambiado de tamaño, y
// nunca se borra nada de la copia aunque se borre en Supabase.
async function listFiles(sb: SupabaseClient, bucket: string, prefix = ''): Promise<{ path: string; size: number }[]> {
  const out: { path: string; size: number }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const item of data || []) {
      const p = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) out.push(...await listFiles(sb, bucket, p)); // carpeta
      else if (item.name !== '.emptyFolderPlaceholder') out.push({ path: p, size: item.metadata?.size ?? -1 });
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function backupStorage(sb: SupabaseClient, onlyPrefix?: { bucket: string; prefix: string }) {
  const { data: buckets, error } = await sb.storage.listBuckets();
  if (error) throw error;
  fs.mkdirSync(FILES_DIR, { recursive: true });
  fs.writeFileSync(path.join(FILES_DIR, '_buckets.json'), JSON.stringify(buckets.map(b => ({ id: b.id, public: b.public })), null, 2));

  let downloaded = 0, total = 0;
  for (const b of buckets) {
    if (onlyPrefix && b.id !== onlyPrefix.bucket) continue;
    const files = await listFiles(sb, b.id, onlyPrefix?.prefix ?? '');
    total += files.length;
    for (const f of files) {
      const local = path.join(FILES_DIR, b.id, ...f.path.split('/'));
      if (fs.existsSync(local) && fs.statSync(local).size === f.size) continue;
      const { data, error: dlErr } = await sb.storage.from(b.id).download(f.path);
      if (dlErr || !data) { log(`  ⚠ No se pudo descargar ${b.id}/${f.path}: ${dlErr?.message}`); continue; }
      fs.mkdirSync(path.dirname(local), { recursive: true });
      fs.writeFileSync(local, Buffer.from(await data.arrayBuffer()));
      downloaded++;
    }
  }
  log(`Archivos: ${total} en Supabase, ${downloaded} nuevos o cambiados descargados.`);
}

// Sube los archivos de la copia que falten en Supabase (no pisa los existentes).
async function restoreStorage(sb: SupabaseClient, onlyPrefix?: { bucket: string; prefix: string }) {
  if (!fs.existsSync(FILES_DIR)) return;
  const bucketsFile = path.join(FILES_DIR, '_buckets.json');
  const saved: { id: string; public: boolean }[] = fs.existsSync(bucketsFile) ? JSON.parse(fs.readFileSync(bucketsFile, 'utf8')) : [];
  const { data: existing } = await sb.storage.listBuckets();
  let uploaded = 0;

  for (const b of saved) {
    if (onlyPrefix && b.id !== onlyPrefix.bucket) continue;
    if (!existing?.some(e => e.id === b.id)) await sb.storage.createBucket(b.id, { public: b.public });
    const base = path.join(FILES_DIR, b.id, ...(onlyPrefix?.prefix ? [onlyPrefix.prefix] : []));
    if (!fs.existsSync(base)) continue;
    const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
      .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
    for (const file of walk(base)) {
      const remote = path.relative(path.join(FILES_DIR, b.id), file).split(path.sep).join('/');
      const ext = path.extname(file).toLowerCase();
      const contentType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : undefined;
      const { error } = await sb.storage.from(b.id).upload(remote, fs.readFileSync(file), { upsert: false, contentType });
      if (!error) uploaded++;
      else if (!/exists|duplicate/i.test(error.message)) log(`  ⚠ ${b.id}/${remote}: ${error.message}`);
    }
  }
  log(`Archivos: ${uploaded} restaurados en Supabase.`);
}

// Borra las copias más antiguas del mismo tipo, dejando las `KEEP` últimas.
function prune(prefix: string) {
  const old = fs.readdirSync(DEST).filter(f => f.startsWith(prefix) && f.endsWith('.json')).sort().reverse().slice(KEEP);
  old.forEach(f => fs.unlinkSync(path.join(DEST, f)));
  if (old.length) log(`Eliminadas ${old.length} copias antiguas (se conservan las ${KEEP} últimas).`);
}

async function findClientId(sb: SupabaseClient, query: string): Promise<string> {
  const { data } = await sb.from('clients').select('id, name');
  const q = query.toLowerCase();
  const match = (data || []).filter(c => c.id === query || c.name.toLowerCase() === q);
  const loose = match.length ? match : (data || []).filter(c => c.name.toLowerCase().includes(q));
  if (loose.length !== 1) {
    const list = (loose.length ? loose : data || []).map(c => `  · ${c.name}  (${c.id})`).join('\n');
    throw new Error(`${loose.length ? `"${query}" coincide con varios equipos` : `No hay ningún equipo "${query}"`}. Equipos:\n${list}`);
  }
  return loose[0].id;
}

async function doBackup() {
  const sb = client();
  fs.mkdirSync(DEST, { recursive: true });
  const equipo = opt('--equipo');
  const clientId = equipo ? await findClientId(sb, equipo) : null;

  const backup = await createBackup(sb, { scope: clientId ? 'client' : 'full', clientId });
  log(clientId ? `Copia del equipo "${backup.client_name}"` : 'Copia completa de la base de datos');
  const file = path.join(DEST, backupFileName(backup));
  fs.writeFileSync(file, JSON.stringify(backup));
  log(`Guardada: ${file}`);
  log(Object.entries(backup.counts).map(([t, n]) => `${t}=${n}`).join(' '));
  backup.warnings.forEach(w => log(`  ⚠ ${w}`));

  if (!flag('--sin-archivos')) {
    await backupStorage(sb, clientId ? { bucket: 'player-photos', prefix: clientId } : undefined);
  }
  prune(clientId ? path.basename(file).replace(/_\d{4}-.*$/, '_') : 'backup_completa_');
}

async function doRestore() {
  const file = positional[0];
  if (!file || !fs.existsSync(file)) throw new Error('Indica el archivo de copia: npm run restore -- <archivo.json>');
  const backup: BackupFile = parseBackup(fs.readFileSync(file, 'utf8'));
  log(`${backup.scope === 'full' ? 'Copia completa' : `Copia del equipo "${backup.client_name}"`} del ${new Date(backup.created_at).toLocaleString('es-ES')}`);
  log(Object.entries(backup.counts).map(([t, n]) => `${t}=${n}`).join(' '));
  if (!flag('--si')) {
    console.log('\nPara restaurarla en Supabase repite el comando añadiendo --si');
    return;
  }
  const sb = client();
  const r = await restoreBackup(sb, backup, log);
  log(`Restaurado: ${Object.entries(r.restored).map(([t, n]) => `${t}=${n}`).join(' ')}`);
  r.skippedTables.forEach(t => log(`  ⚠ Tabla inexistente en Supabase: ${t}`));
  r.failed.forEach(f => log(`  ✗ ${f.table} ${f.id ?? ''}: ${f.error}`));
  if (!flag('--sin-archivos')) {
    await restoreStorage(sb, backup.scope === 'client' && backup.client_id ? { bucket: 'player-photos', prefix: backup.client_id } : undefined);
  }
}

(flag('--restaurar') || process.env.npm_lifecycle_event === 'restore' ? doRestore() : doBackup())
  .catch(err => { log(`ERROR: ${err?.message || err}`); process.exitCode = 1; });
