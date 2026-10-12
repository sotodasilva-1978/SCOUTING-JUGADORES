import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { DatabaseBackup, FolderOpen, Download, Upload, Loader2, CheckCircle, AlertCircle, Clock, Users as UsersIcon, X, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';
import { createBackup, parseBackup, restoreBackup, type BackupFile } from '../lib/backup';
import {
  chooseBackupDir, folderPickerUnavailableReason, getAutoSettings, getBackupDir, prepareBackupDir, saveBackup, setAutoSettings,
  supportsFolderPicker, type AutoBackupSettings,
} from '../lib/backupLocal';
import type { Client } from '../types';

const INTERVALS = [
  { hours: 6, label: 'Cada 6 horas' },
  { hours: 12, label: 'Cada 12 horas' },
  { hours: 24, label: 'Cada día' },
  { hours: 24 * 7, label: 'Cada semana' },
];

const TABLE_LABEL: Record<string, string> = {
  clients: 'Equipos', clubs: 'Clubes (catálogo)', teams: 'Equipos rivales', categories: 'Categorías',
  rating_weights: 'Pesos de valoración', profiles: 'Usuarios', players: 'Jugadores', matches: 'Partidos',
  player_career_entries: 'Trayectorias', player_contacts: 'Contactos', reports: 'Informes', videos: 'Vídeos',
  history_logs: 'Historial de cambios', client_club_visibility: 'Visibilidad de clubes', files: 'Fotos y escudos',
};

const fmtDate = (iso: string | null) => iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : '—';

type Area = 'folder' | 'backup' | 'restore' | 'auto';

const btn = "flex items-center justify-center gap-2 py-3 px-4 rounded-xl font-black text-xs uppercase tracking-widest transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed";

export function BackupPanel() {
  const [clients, setClients] = useState<Client[]>([]);
  const [clientId, setClientId] = useState('');
  const [dirName, setDirName] = useState<string | null>(null);
  const [auto, setAuto] = useState<AutoBackupSettings>(getAutoSettings());
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  // Sección donde se pulsó: el mensaje se muestra justo debajo de ese botón.
  const [area, setArea] = useState<Area>('backup');
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [safetyCopy, setSafetyCopy] = useState(true);
  const [reloadIn, setReloadIn] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    supabase.from('clients').select('id, name').order('name', { ascending: true })
      .then(({ data }) => setClients((data as Client[]) || []));
    getBackupDir().then(d => setDirName(d?.name ?? null));
  }, []);

  // Tras restaurar, la app se recarga sola para mostrar los datos restaurados.
  useEffect(() => {
    if (reloadIn === null) return;
    if (reloadIn <= 0) { window.location.reload(); return; }
    const t = setTimeout(() => setReloadIn(reloadIn - 1), 1000);
    return () => clearTimeout(t);
  }, [reloadIn]);

  const run = async (where: Area, fn: () => Promise<string>) => {
    setArea(where);
    setBusy(true);
    setResult(null);
    try {
      await prepareBackupDir();
      getBackupDir().then(d => setDirName(d?.name ?? null));
      setResult({ ok: true, msg: await fn() });
    } catch (err: any) {
      console.error('Copia de seguridad:', err);
      setResult({ ok: false, msg: err?.message || String(err) });
    } finally {
      setBusy(false);
      setStep('');
    }
  };

  const summary = (b: BackupFile) =>
    Object.entries(b.counts).filter(([, n]) => n > 0).map(([t, n]) => `${TABLE_LABEL[t] || t}: ${n}`).join(' · ');

  const doBackup = (scope: 'full' | 'client') => run('backup', async () => {
    const backup = await createBackup(supabase, { scope, clientId }, setStep);
    setStep('Guardando archivo...');
    const where = await saveBackup(backup);
    if (scope === 'full') setAuto(setAutoSettings({ lastRun: backup.created_at, lastError: null }));
    const warn = backup.warnings.length ? `\n\nAvisos:\n${backup.warnings.join('\n')}` : '';
    return `Copia guardada en ${where}\n${summary(backup)}${warn}`;
  });

  const pickDir = async () => {
    setArea('folder');
    setResult(null);
    try {
      const d = await chooseBackupDir();
      if (d) {
        setDirName(d.name);
        setResult({ ok: true, msg: `Carpeta elegida: "${d.name}". Todas las copias se guardarán ahí.` });
      }
    } catch (err: any) {
      setResult({ ok: false, msg: err?.message || String(err) });
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setArea('restore');
    setResult(null);
    try {
      setPending(parseBackup(await file.text()));
    } catch (err: any) {
      setResult({ ok: false, msg: err?.message || String(err) });
    }
  };

  const doRestore = () => {
    const b = pending;
    if (!b) return;
    const what = b.scope === 'full' ? 'TODA la base de datos' : `el equipo "${b.client_name}"`;
    if (!window.confirm(`Vas a restaurar ${what} al estado del ${fmtDate(b.created_at)}.\n\nLos registros de la copia sobrescribirán a los actuales. ¿Continuar?`)) return;
    run('restore', async () => {
      let safetyMsg = '';
      if (safetyCopy) {
        setStep('Guardando copia del estado actual...');
        const current = await createBackup(supabase, { scope: b.scope, clientId: b.client_id }, setStep);
        safetyMsg = `Copia previa del estado actual: ${await saveBackup(current)}\n\n`;
      }
      const r = await restoreBackup(supabase, b, setStep);
      setPending(null);
      const restored = Object.entries(r.restored).map(([t, n]) => `${TABLE_LABEL[t] || t}: ${n}`).join(' · ');
      const skipped = r.skippedTables.length ? `\nTablas que no existen en Supabase: ${r.skippedTables.join(', ')}` : '';
      const failed = r.failed.length
        ? `\n\n${r.failed.length} registros no se pudieron restaurar:\n` +
          r.failed.slice(0, 8).map(f => `· ${TABLE_LABEL[f.table] || f.table} ${f.id ?? ''}: ${f.error}`).join('\n') +
          (r.failed.length > 8 ? `\n… y ${r.failed.length - 8} más (ver consola).` : '')
        : '';
      if (r.failed.length) console.warn('Registros no restaurados:', r.failed);
      const partial = r.secureRestore ? '' :
        '\n\nAviso: falta ejecutar backup_restore_migration.sql en Supabase. Se ha restaurado con permisos normales y algunas tablas pueden no haber vuelto del todo.';
      // Si hubo fallos se deja el mensaje en pantalla; si no, se recarga la app.
      if (!r.failed.length && r.secureRestore) setReloadIn(5);
      const reload = r.failed.length || !r.secureRestore ? '\n\nRecarga la página para ver los datos restaurados.' : '';
      return `${safetyMsg}Restauración terminada en Supabase.\n${restored}${skipped}${failed}${partial}${reload}`;
    });
  };

  const updateAuto = (patch: Partial<AutoBackupSettings>) => setAuto(setAutoSettings(patch));

  // Al activar la copia automática se asegura la carpeta (la primera vez la pide).
  const toggleAuto = async (enabled: boolean) => {
    setArea('auto');
    setResult(null);
    if (enabled) {
      try {
        await prepareBackupDir();
        getBackupDir().then(d => setDirName(d?.name ?? null));
      } catch (err: any) {
        setResult({ ok: false, msg: err?.message || String(err) });
        return;
      }
    }
    updateAuto({ enabled, lastError: null });
  };

  const statusBox = (where: Area) => (busy || result) && area === where && (
          <div className={cn(
            "flex items-start gap-2 p-4 rounded-xl text-xs font-medium whitespace-pre-line break-words",
            busy ? "bg-slate-800/60 text-slate-300"
              : result?.ok ? "bg-emerald-500/10 border border-emerald-500/20 text-emerald-400"
              : "bg-rose-500/10 border border-rose-500/20 text-rose-400"
          )}>
            {busy ? <Loader2 size={16} className="shrink-0 mt-0.5 animate-spin" />
              : result?.ok ? <CheckCircle size={16} className="shrink-0 mt-0.5" /> : <AlertCircle size={16} className="shrink-0 mt-0.5" />}
            <span className="min-w-0 flex-1">{busy ? (step || 'Trabajando...') : result?.msg}</span>
          </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-sky-500/10 flex items-center justify-center">
          <DatabaseBackup className="text-sky-400" size={20} />
        </div>
        <div>
          <h1 className="text-xl font-black text-white italic uppercase tracking-tight">Copias de seguridad</h1>
          <p className="text-xs text-slate-500">Guarda los datos en tu ordenador y repónlos en la app y en Supabase cuando quieras.</p>
        </div>
      </div>

      <div className="bg-slate-900/40 border border-slate-800/80 rounded-3xl p-6 space-y-6">
        {/* Carpeta destino */}
        <section className="space-y-2">
          <p className="text-xs font-black text-slate-500 uppercase tracking-widest">Carpeta de destino</p>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1 flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-300 min-w-0">
              <FolderOpen size={16} className="text-slate-500 shrink-0" />
              <span className={cn("truncate", !dirName && "text-slate-500")}>
                {!supportsFolderPicker() ? 'Carpeta de Descargas del navegador' : dirName ?? 'Sin elegir: se te pedirá al hacer la primera copia'}
              </span>
            </div>
            {supportsFolderPicker() && (
              <button type="button" disabled={busy} onClick={pickDir} className={cn(btn, "bg-slate-800 text-slate-200 hover:bg-slate-700")}>
                <FolderOpen size={14} /> {dirName ? 'Cambiar carpeta' : 'Elegir carpeta'}
              </button>
            )}
          </div>
          {supportsFolderPicker() && (
            <p className="text-[11px] text-slate-500">
              Se elige una sola vez y todas las copias irán ahí hasta que la cambies. Mejor una subcarpeta (p. ej. SCOUTING CLUB\BACKUPS):
              si Chrome dice que la carpeta "contiene archivos del sistema", entra y elige una carpeta dentro de ella. Si el navegador pregunta, elige
              <span className="text-slate-300 font-bold"> "Permitir en cada visita"</span> para que no vuelva a preguntar.
            </p>
          )}
          {!supportsFolderPicker() && (
            <p className="text-[11px] text-amber-400">{folderPickerUnavailableReason()} Mientras tanto, las copias irán a Descargas.</p>
          )}
          {statusBox('folder')}
        </section>

        {/* Crear copias */}
        <section className="space-y-3">
          <p className="text-xs font-black text-slate-500 uppercase tracking-widest">Hacer copia ahora</p>
          <button type="button" disabled={busy} onClick={() => doBackup('full')}
            className={cn(btn, "w-full bg-sky-500 text-slate-950 hover:bg-sky-400")}>
            <Download size={14} /> Copia de toda la base de datos
          </button>
          <div className="flex flex-col sm:flex-row gap-3">
            <select value={clientId} onChange={e => setClientId(e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-slate-200 text-sm outline-none focus:border-sky-500/60">
              <option value="">Selecciona un equipo…</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button type="button" disabled={busy || !clientId} onClick={() => doBackup('client')}
              className={cn(btn, "bg-slate-800 text-slate-200 hover:bg-slate-700")}>
              <UsersIcon size={14} /> Copia del equipo
            </button>
          </div>
          {statusBox('backup')}
        </section>

        {/* Restaurar */}
        <section className="space-y-3">
          <p className="text-xs font-black text-slate-500 uppercase tracking-widest">Restaurar una copia</p>
          {!pending ? (
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
              className={cn(btn, "w-full border-2 border-dashed border-slate-800 text-slate-400 hover:border-amber-500/50 hover:text-amber-300")}>
              <Upload size={14} /> Seleccionar archivo de copia (.json)
            </button>
          ) : (
            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-amber-300">
                    {pending.scope === 'full' ? 'Copia completa' : `Copia del equipo "${pending.client_name}"`}
                  </p>
                  <p className="text-[11px] text-slate-400">Creada el {fmtDate(pending.created_at)}</p>
                  <p className="text-[11px] text-slate-500 mt-1">{summary(pending)}</p>
                </div>
                <button type="button" onClick={() => setPending(null)} className="p-1 text-slate-500 hover:text-slate-200"><X size={16} /></button>
              </div>
              <p className="text-[11px] text-slate-400">
                Se repone en Supabase y en la app (datos, fotos y escudos). Lo borrado se recupera y lo modificado vuelve a como estaba en la copia; lo creado después de la copia se mantiene.
              </p>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input type="checkbox" checked={safetyCopy} onChange={e => setSafetyCopy(e.target.checked)} className="accent-amber-500" />
                Guardar antes una copia del estado actual (recomendado)
              </label>
              <button type="button" disabled={busy} onClick={doRestore}
                className={cn(btn, "w-full bg-amber-500 text-slate-950 hover:bg-amber-400")}>
                <Upload size={14} /> Restaurar en la app y en Supabase
              </button>
            </div>
          )}
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={onFile} />
          {statusBox('restore')}
        </section>

        {/* Automática */}
        <section className="space-y-3">
          <p className="text-xs font-black text-slate-500 uppercase tracking-widest">Copia automática</p>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
              <input type="checkbox" checked={auto.enabled} onChange={e => toggleAuto(e.target.checked)} className="accent-sky-500 w-4 h-4" />
              Copia completa automática
            </label>
            <select value={auto.intervalHours} onChange={e => updateAuto({ intervalHours: Number(e.target.value) })} disabled={!auto.enabled}
              className="sm:ml-auto bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 text-xs outline-none disabled:opacity-50">
              {INTERVALS.map(i => <option key={i.hours} value={i.hours}>{i.label}</option>)}
            </select>
          </div>
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock size={12} /> Última copia completa: {fmtDate(auto.lastRun)}
            {auto.lastError && <span className="text-rose-400"> · Último error: {auto.lastError}</span>}
          </p>
          <p className="text-[11px] text-slate-500">
            Se hace sola, en tu carpeta, mientras tengas la app abierta en este ordenador y navegador. Para que se haga aunque la app esté cerrada,
            está programada además la tarea de Windows <span className="text-slate-300 font-bold">"AS PRO SCOUT - Copia de seguridad"</span> (ver README).
          </p>
          {statusBox('auto')}
        </section>

        {reloadIn !== null && (
          <div className="flex items-center gap-3 p-4 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-300 text-xs font-bold">
            <RefreshCw size={16} className="shrink-0 animate-spin" />
            <span className="flex-1">Recargando la app con los datos restaurados en {reloadIn} s…</span>
            <button type="button" onClick={() => window.location.reload()} className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 uppercase tracking-widest text-[10px] font-black">Ahora</button>
          </div>
        )}
      </div>
    </div>
  );
}
