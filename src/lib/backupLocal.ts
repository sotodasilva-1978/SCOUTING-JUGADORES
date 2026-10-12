// ─── Guardado local de copias desde el navegador ───────────────────────────
// La carpeta del ordenador se elige UNA vez y queda recordada (IndexedDB);
// todas las copias van ahí hasta que se cambie. Solo si el navegador no
// permite elegir carpeta (Firefox/Safari) se descargan como archivo.
// También gestiona la copia automática mientras la app está abierta.
import type { SupabaseClient } from '@supabase/supabase-js';
import { backupFileName, createBackup, type BackupFile } from './backup';

const DB_NAME = 'as-pro-scout-backup';
const STORE = 'handles';
const DIR_KEY = 'backup-dir';
const SETTINGS_KEY = 'aps-auto-backup';

export interface AutoBackupSettings {
  enabled: boolean;
  intervalHours: number;
  lastRun: string | null;
  lastError: string | null;
}

const DEFAULT_SETTINGS: AutoBackupSettings = { enabled: false, intervalHours: 24, lastRun: null, lastError: null };

// Elegir carpeta solo funciona en Chrome/Edge, con https o localhost, y con la
// app abierta en su propia pestaña (no dentro de VS Code ni de otra web).
const inIframe = () => { try { return window.self !== window.top; } catch { return true; } };

export const supportsFolderPicker = () =>
  typeof window !== 'undefined' && 'showDirectoryPicker' in window && window.isSecureContext && !inIframe();

export function folderPickerUnavailableReason(): string | null {
  if (typeof window === 'undefined') return null;
  if (!('showDirectoryPicker' in window)) return 'Este navegador no permite elegir carpeta (usa Chrome o Edge).';
  if (!window.isSecureContext) return 'La app está abierta con una dirección http de red: ábrela con http://localhost:3000 o con la web https.';
  if (inIframe()) return 'La app está abierta dentro de otra ventana (p. ej. la vista previa de VS Code): ábrela en una pestaña normal de Chrome o Edge.';
  return null;
}

// Si el selector falla por algo del navegador, las copias se descargan en
// lugar de perderse.
let pickerBroken = false;

// ── IndexedDB: guarda el acceso a la carpeta elegida entre sesiones ─────────
function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = fn(open.result.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    };
  });
}

// Se guarda también en memoria: pedir permiso tras un clic tiene que hacerse
// sin esperas, y leer IndexedDB es asíncrono.
let cachedDir: FileSystemDirectoryHandle | null = null;

export async function getBackupDir(): Promise<FileSystemDirectoryHandle | null> {
  if (cachedDir) return cachedDir;
  try { cachedDir = (await idb<FileSystemDirectoryHandle>('readonly', s => s.get(DIR_KEY))) ?? null; }
  catch { cachedDir = null; }
  return cachedDir;
}

// Abre el selector de carpetas. Devuelve null si el usuario cancela; lanza un
// error con el motivo si el navegador no deja elegirla.
export async function chooseBackupDir(): Promise<FileSystemDirectoryHandle | null> {
  const reason = folderPickerUnavailableReason();
  if (reason) throw new Error(reason);
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await (window as any).showDirectoryPicker({ id: 'aps-backups', mode: 'readwrite', startIn: 'documents' });
  } catch (err: any) {
    if (err?.name === 'AbortError') return null; // canceló el diálogo
    console.error('Selector de carpeta:', err);
    pickerBroken = true;
    throw new Error(`El navegador no deja elegir carpeta (${err?.name || 'error'}: ${err?.message || err}).`);
  }
  try { await idb('readwrite', s => s.put(dir, DIR_KEY)); } catch (err) { console.error('No se pudo recordar la carpeta:', err); }
  cachedDir = dir;
  pickerBroken = false;
  return dir;
}

type Permission = 'granted' | 'prompt' | 'denied';

async function queryPermission(dir: FileSystemDirectoryHandle): Promise<Permission> {
  try { return (await (dir as any).queryPermission({ mode: 'readwrite' })) as Permission; }
  catch { return 'prompt'; }
}

// Solo funciona justo después de un clic del usuario. Chrome/Edge ofrecen
// "Permitir en cada visita": eligiéndolo ya no se vuelve a preguntar.
async function requestPermission(dir: FileSystemDirectoryHandle): Promise<boolean> {
  try { return (await (dir as any).requestPermission({ mode: 'readwrite' })) === 'granted'; }
  catch { return false; }
}

// Llamar nada más pulsar un botón (antes de cualquier espera larga): la
// primera vez pide la carpeta; las siguientes, como mucho confirma el permiso.
export async function prepareBackupDir(): Promise<void> {
  if (!supportsFolderPicker() || pickerBroken) return; // se descargará
  let dir = cachedDir ?? (await getBackupDir());
  if (!dir) {
    try { dir = await chooseBackupDir(); }
    catch { return; } // el navegador no deja: se descargará y se explicará
  }
  if (!dir) throw new Error('No has elegido carpeta. Pulsa "Elegir carpeta" (mejor una subcarpeta, p. ej. SCOUTING CLUB\\BACKUPS).');
  if ((await queryPermission(dir)) === 'granted') return;
  if (!(await requestPermission(dir))) {
    throw new Error(`El navegador no ha dado permiso para escribir en la carpeta "${dir.name}".`);
  }
}

function downloadJson(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Devuelve dónde quedó guardada la copia, para mostrarlo en pantalla.
// `allowDownload`: en copias manuales, si la carpeta falla se descarga el
// archivo para no perder la copia (en las automáticas no, para no llenar Descargas).
export async function saveBackup(backup: BackupFile, allowDownload = true): Promise<string> {
  const name = backupFileName(backup);
  const text = JSON.stringify(backup);
  let problem = folderPickerUnavailableReason();
  const dir = problem ? null : await getBackupDir();
  if (!problem && !dir) problem = 'no hay carpeta elegida';
  if (dir) {
    try {
      if ((await queryPermission(dir)) !== 'granted') throw new Error(`sin permiso para la carpeta "${dir.name}"`);
      const file = await dir.getFileHandle(name, { create: true });
      const w = await (file as any).createWritable();
      await w.write(text);
      await w.close();
      return `${dir.name}\\${name}`;
    } catch (err: any) {
      console.error('No se pudo escribir en la carpeta:', err);
      problem = err?.message || String(err);
    }
  }
  if (!allowDownload) throw new Error(problem || 'No se pudo guardar la copia.');
  downloadJson(text, name);
  return `Descargas\\${name}\n(No se guardó en la carpeta: ${problem})`;
}

// ── Copia automática ────────────────────────────────────────────────────────
export function getAutoSettings(): AutoBackupSettings {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; }
  catch { return DEFAULT_SETTINGS; }
}

export function setAutoSettings(patch: Partial<AutoBackupSettings>): AutoBackupSettings {
  const next = { ...getAutoSettings(), ...patch };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* almacenamiento bloqueado */ }
  return next;
}

export const isAutoBackupDue = (s = getAutoSettings()) =>
  s.enabled && (!s.lastRun || Date.now() - new Date(s.lastRun).getTime() >= s.intervalHours * 3600_000);

let running = false;
let waitingForClick = false;

async function autoBackup(sb: SupabaseClient) {
  running = true;
  try {
    const backup = await createBackup(sb, { scope: 'full' });
    await saveBackup(backup, !supportsFolderPicker());
    setAutoSettings({ lastRun: backup.created_at, lastError: null });
  } catch (err: any) {
    setAutoSettings({ lastError: err?.message || String(err) });
  } finally {
    running = false;
  }
}

// Copia completa si toca. Se llama al abrir la app (solo SUPERADMIN) y cada cierto tiempo.
export async function runAutoBackupIfDue(sb: SupabaseClient): Promise<void> {
  if (running || waitingForClick || !isAutoBackupDue()) return;
  if (!supportsFolderPicker()) return autoBackup(sb); // irá a Descargas

  const dir = await getBackupDir();
  if (!dir) {
    setAutoSettings({ lastError: 'Elige la carpeta de las copias en Plataforma → Copias de seguridad.' });
    return;
  }
  if ((await queryPermission(dir)) === 'granted') return autoBackup(sb);

  // Tras reiniciar el navegador puede tener que confirmar el permiso: se
  // aprovecha el primer clic en la app para pedirlo y hacer la copia.
  waitingForClick = true;
  window.addEventListener('pointerdown', () => {
    requestPermission(dir).then(ok => {
      waitingForClick = false;
      if (ok) autoBackup(sb);
      else setAutoSettings({ lastError: `Sin permiso para la carpeta "${dir.name}".` });
    });
  }, { once: true, capture: true });
}
