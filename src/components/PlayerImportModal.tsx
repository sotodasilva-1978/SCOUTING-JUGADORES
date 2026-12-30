import { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { findOrCreateClub } from '../lib/clubs';
import { cn } from '../lib/utils';
import { getOwnClubNames, isOwnClubName } from '../lib/ownPlayers';
import {
  buildWorkbookPreview, IMPORT_FIELD_LABELS, playerDedupeKey,
  type ColumnMapping, type ImportCell, type ImportPreview,
} from '../lib/playerImport';
import type { Client, Player } from '../types';

const BATCH_SIZE = 50;

interface PlayerImportModalProps {
  client: Client;
  onClose: () => void;
  onImported?: (clientId: string, players: Player[]) => void;
}

export function PlayerImportModal({ client, onClose, onImported }: PlayerImportModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<{ sheet: string; data: ImportCell[][] }[]>([]);
  const [sheetIndex, setSheetIndex] = useState(-1);
  const [existingKeys, setExistingKeys] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState<number | null>(null);

  const ownClubNames = useMemo(() => getOwnClubNames(client), [client]);

  const preview = useMemo<{ data: ImportPreview | null; error: string }>(() => {
    const selected = sheetIndex < 0 ? sheets : sheets.slice(sheetIndex, sheetIndex + 1);
    if (!selected.length) return { data: null, error: '' };
    try {
      return { data: buildWorkbookPreview(selected, client.name, existingKeys), error: '' };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : String(err) };
    }
  }, [sheets, sheetIndex, client.name, existingKeys]);

  const importable = useMemo(
    () => (preview.data?.rows || []).filter(r => r.player && !r.duplicate),
    [preview.data],
  );
  const stats = useMemo(() => {
    const rows = preview.data?.rows || [];
    return {
      total: rows.length,
      errors: rows.filter(r => r.errors.length).length,
      duplicates: rows.filter(r => r.duplicate).length,
      warnings: rows.filter(r => r.player && !r.duplicate && r.warnings.length).length,
      external: importable.filter(r => !isOwnClubName(r.player!.club_name, ownClubNames)).length,
    };
  }, [preview.data, importable, ownClubNames]);

  const handleFile = async (file: File) => {
    setError('');
    setDone(null);
    setLoading(true);
    setFileName(file.name);
    try {
      const [{ default: readXlsxFile }, existing] = await Promise.all([
        import('read-excel-file/browser'),
        supabase.from('players').select('full_name, birth_year').eq('owner_club_id', client.id),
      ]);
      if (existing.error) throw existing.error;
      setExistingKeys(new Set((existing.data || []).map(p => playerDedupeKey(p.full_name, p.birth_year))));
      const parsed = await readXlsxFile(file);
      setSheets(parsed.map(s => ({ sheet: s.sheet, data: s.data as ImportCell[][] })));
      setSheetIndex(-1);
    } catch (err) {
      setSheets([]);
      setError('No se pudo leer el archivo: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setLoading(false);
    }
  };

  const handleImport = async () => {
    if (!importable.length) return;
    if (!window.confirm(`¿Importar ${importable.length} jugadores en "${client.name}"?`)) return;
    setImporting(true);
    setError('');
    try {
      const { data: auth } = await supabase.auth.getUser();
      const clubs = new Map<string, { id: string; name: string } | null>();
      for (const name of new Set(importable.map(r => r.player!.club_name))) {
        setProgress(`Resolviendo club ${name}…`);
        clubs.set(name, await findOrCreateClub(name));
      }

      const payload = importable.map(({ player }) => {
        const club = clubs.get(player!.club_name);
        return {
          ...player!,
          club_id: club?.id ?? null,
          club_name: club?.name ?? player!.club_name,
          owner_club_id: client.id,
          status: 'SIGNED',
          interest_level: 1,
          source: 'IMPORTACION EXCEL',
          created_by: auth.user?.id ?? null,
        };
      });

      const inserted: Player[] = [];
      for (let i = 0; i < payload.length; i += BATCH_SIZE) {
        setProgress(`Importando ${Math.min(i + BATCH_SIZE, payload.length)} de ${payload.length}…`);
        const { data, error: insertError } = await supabase
          .from('players')
          .insert(payload.slice(i, i + BATCH_SIZE))
          .select();
        if (insertError) {
          throw new Error(`${insertError.message} (se importaron ${inserted.length} antes del error)`);
        }
        inserted.push(...((data as Player[]) || []));
      }
      setDone(inserted.length);
      setSheets([]);
      onImported?.(client.id, inserted);
    } catch (err) {
      setError('Error al importar: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setImporting(false);
      setProgress('');
    }
  };

  const mappedColumns = useMemo(() => {
    const unique = new Map<string, ColumnMapping>();
    for (const sheet of preview.data?.sheets || []) {
      for (const c of sheet.columns) {
        if (c.header && !unique.has(`${c.header}|${c.field}`)) unique.set(`${c.header}|${c.field}`, c);
      }
    }
    return [...unique.values()];
  }, [preview.data]);
  const sheetErrors = (preview.data?.sheets || []).filter(s => s.error);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl">
        <div className="flex items-center justify-between gap-4 p-5 border-b border-slate-800">
          <div className="min-w-0">
            <h2 className="text-lg font-black text-slate-100 uppercase tracking-tight flex items-center gap-2">
              <FileSpreadsheet size={18} className="text-emerald-400" /> Importar jugadores
            </h2>
            <p className="text-xs text-slate-500 truncate">
              Club destino: <span className="text-slate-300 font-bold">{client.name}</span>
              {' · '}Se considerarán propios los clubes: {ownClubNames.join(', ') || '—'}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={importing} className="p-2 text-slate-500 hover:text-slate-200 disabled:opacity-50">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) void handleFile(f); e.target.value = ''; }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={loading || importing}
              className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 text-slate-200 text-xs font-black uppercase tracking-widest rounded-xl hover:bg-slate-700 disabled:opacity-50"
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              {fileName ? 'Cambiar archivo' : 'Seleccionar Excel (.xlsx)'}
            </button>
            {fileName && <span className="text-xs text-slate-400 truncate">{fileName}</span>}
            {sheets.length > 1 && (
              <select
                value={sheetIndex}
                onChange={e => setSheetIndex(Number(e.target.value))}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200"
              >
                {sheets.length > 1 && <option value={-1}>Todas las hojas ({sheets.length})</option>}
                {sheets.map((s, i) => <option key={s.sheet} value={i}>Hoja: {s.sheet}</option>)}
              </select>
            )}
          </div>

          {(error || preview.error) && (
            <p className="flex items-start gap-2 text-sm text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3">
              <AlertCircle size={16} className="shrink-0 mt-0.5" /> {error || preview.error}
            </p>
          )}
          {done !== null && (
            <p className="flex items-center gap-2 text-sm text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
              <CheckCircle size={16} /> Se importaron {done} jugadores correctamente.
            </p>
          )}

          {preview.data && (
            <>
              <div className="flex flex-wrap gap-2">
                {mappedColumns.map(c => (
                  <span
                    key={c.index}
                    className={cn(
                      'text-[10px] font-bold px-2 py-1 rounded-lg border',
                      c.field ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' : 'text-slate-500 border-slate-700 line-through',
                    )}
                    title={c.field ? `Se importa como ${IMPORT_FIELD_LABELS[c.field]}` : 'Columna ignorada'}
                  >
                    {c.header}{c.field ? ` → ${IMPORT_FIELD_LABELS[c.field]}` : ''}
                  </span>
                ))}
              </div>

              {sheetErrors.length > 0 && (
                <p className="text-xs text-amber-400">
                  Hojas omitidas: {sheetErrors.map(s => `${s.sheet} (${s.error})`).join(' · ')}
                </p>
              )}

              <p className="text-xs text-slate-400">
                {stats.total} filas · <span className="text-emerald-400 font-bold">{importable.length} a importar</span>
                {stats.duplicates > 0 && <> · <span className="text-amber-400">{stats.duplicates} repetidos (se omiten)</span></>}
                {stats.errors > 0 && <> · <span className="text-rose-400">{stats.errors} con errores (se omiten)</span></>}
                {stats.warnings > 0 && <> · <span className="text-orange-300">{stats.warnings} con avisos para revisar</span></>}
                {stats.external > 0 && <> · <span className="text-sky-400">{stats.external} con un club que no es propio</span></>}
              </p>

              <div className="overflow-x-auto border border-slate-800 rounded-2xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/60 text-[10px] uppercase tracking-widest text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Equipo / fila</th>
                      <th className="px-3 py-2">Nombre</th>
                      <th className="px-3 py-2">Categoría</th>
                      <th className="px-3 py-2">Nacimiento</th>
                      <th className="px-3 py-2">Pos.</th>
                      <th className="px-3 py-2">Club</th>
                      <th className="px-3 py-2">Teléfono</th>
                      <th className="px-3 py-2">Ciudad</th>
                      <th className="px-3 py-2">Avisos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {preview.data.rows.map(r => {
                      const p = r.player;
                      const skipped = !p || r.duplicate;
                      const own = p ? isOwnClubName(p.club_name, ownClubNames) : false;
                      return (
                        <tr key={`${r.sheet}-${r.rowNumber}`} className={cn(skipped ? 'opacity-50' : '', 'text-slate-300')}>
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{r.team || r.sheet} · {r.rowNumber}</td>
                          <td className="px-3 py-2 font-bold">{p?.full_name || '—'}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{p?.category_id || '—'}</td>
                          <td className="px-3 py-2 tabular-nums whitespace-nowrap">{p?.birth_date || p?.birth_year || '—'}</td>
                          <td className="px-3 py-2">{p?.main_position || '—'}</td>
                          <td className={cn('px-3 py-2 whitespace-nowrap', p && (own ? 'text-emerald-400' : 'text-sky-400'))}>{p?.club_name || '—'}</td>
                          <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                            {p?.contact_own || p?.contact_tutor1 || '—'}
                            {p && !p.contact_own && p.contact_tutor1 && <span className="ml-1 text-[9px] text-slate-500 uppercase">tutor</span>}
                          </td>
                          <td className="px-3 py-2">{p?.area || '—'}</td>
                          <td className="px-3 py-2">
                            {r.errors.map(e => <div key={e} className="text-rose-400">{e}</div>)}
                            {r.duplicate && (
                              <div className="text-amber-400">
                                {r.duplicateOf === 'existente' ? 'Ya existe en la base de datos' : `Repetido: ya está en ${r.duplicateOf}`}
                              </div>
                            )}
                            {r.warnings.map(w => <div key={w} className="text-orange-300">{w}</div>)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {!preview.data && !error && !preview.error && done === null && (
            <p className="text-xs text-slate-500 leading-relaxed">
              La primera fila con cabeceras se detecta sola en cada hoja y, si encima hay un título "CLUB _ EQUIPO", se usa
              para el club y el equipo. Columnas reconocidas: Nombre, Apellidos (o Nombre completo), Fecha de nacimiento / Año,
              Posición, Pie, Dorsal, Club, Nacionalidad, Ciudad, Altura, Peso, Teléfono y Tutor.
              Si una fila no indica club, se asigna "{client.name}". Los jugadores se importan con estado Fichado.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 p-5 border-t border-slate-800">
          {progress && <span className="text-xs text-slate-400 mr-auto flex items-center gap-2"><Loader2 size={12} className="animate-spin" />{progress}</span>}
          <button type="button" onClick={onClose} disabled={importing} className="px-4 py-2.5 text-xs font-black uppercase tracking-widest text-slate-400 hover:text-slate-200 disabled:opacity-50">
            {done !== null ? 'Cerrar' : 'Cancelar'}
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={!importable.length || importing}
            className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 text-slate-950 text-xs font-black uppercase tracking-widest rounded-xl hover:bg-emerald-500 disabled:opacity-40"
          >
            {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            Importar {importable.length || ''} jugadores
          </button>
        </div>
      </div>
    </div>
  );
}
