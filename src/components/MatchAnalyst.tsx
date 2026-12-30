import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardList, Download, ImageDown, Mic, Save, Share2, Square, X } from 'lucide-react';
import type { Match } from '../types';
import {
  appendTacticalDictation, createTeamAnalysis, GAME_PHASES, readMatchAnalysis,
} from '../lib/matchAnalysis';
import type { FootballFormat, MatchAnalysis, TeamAnalysis, TeamSide } from '../lib/matchAnalysis';
import { useTacticalDictation } from '../lib/useTacticalDictation';
import { cn } from '../lib/utils';
import { TacticalPitch } from './TacticalPitch';
import { InlineConfirmation } from './InlineConfirmation';
import { TeamCrest } from './TeamCrest';
import { AnalystPrintReport } from './AnalystPrintReport';
import { useStorageAsset } from './StorageImage';
import { analystImageName, canShareAnalystImage, createAnalystJpeg } from '../lib/analystImage';

export function MatchAnalyst({ match, visible, logoFor, onSave, onDirtyChange, canPrint = false }: {
  match: Match;
  visible: boolean;
  logoFor: (name: string) => string | undefined;
  onSave: (analysis: MatchAnalysis) => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  canPrint?: boolean;
}) {
  const [initial] = useState(() => {
    try { return { data: readMatchAnalysis(match.tactical_analysis), error: '' }; }
    catch (error) {
      console.error('No se pudo leer el análisis táctico:', error);
      return { data: null, error: error instanceof Error ? error.message : 'No se pudo leer el análisis táctico.' };
    }
  });
  const [draft, setDraft] = useState(initial.data);
  const [savedSnapshot, setSavedSnapshot] = useState(JSON.stringify(initial.data));
  const [side, setSide] = useState<TeamSide>('home');
  const [pendingFormat, setPendingFormat] = useState<FootballFormat | null>(null);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [image, setImage] = useState<{ file: File; url: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [exportError, setExportError] = useState('');
  const imageSheet = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(draft) !== savedSnapshot;
  const team = draft?.[side];
  const name = side === 'home' ? match.home_team : match.away_team;
  const imageLogo = useStorageAsset(logoFor(name));
  const { listening, speechError, toggle } = useTacticalDictation(side, visible && !saving, (phase, transcript) => {
    setSaved(false);
    setDraft(previous => previous ? {
      ...previous,
      [side]: { ...previous[side], notes: {
        ...previous[side].notes,
        [phase]: appendTacticalDictation(previous[side].notes[phase], transcript),
      } },
    } : previous);
  });

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    setPendingFormat(null);
    setConfirmCopy(false);
  }, [side, visible, saving, exporting]);
  useEffect(() => {
    return () => { if (image) URL.revokeObjectURL(image.url); };
  }, [image]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    if (!exporting || !canPrint) return;
    let cancelled = false;
    const prepare = async () => {
      const sheet = imageSheet.current;
      if (!sheet) throw new Error('No se pudo preparar la infografía JPG.');
      if (logoFor(name) && !imageLogo) throw new Error('El escudo todavía no está disponible. Espera a que se cargue y vuelve a generar el JPG.');
      const file = await createAnalystJpeg(sheet, analystImageName(name, match.date));
      if (!cancelled) {
        setImage({ file, url: URL.createObjectURL(file) });
        setExporting(false);
      }
    };
    prepare().catch(error => {
      if (cancelled) return;
      console.error('Error preparando infografía del análisis:', error);
      setExportError(error instanceof Error ? error.message : 'No se pudo generar la infografía JPG.');
      setExporting(false);
    });
    return () => { cancelled = true; };
  }, [exporting, canPrint]);

  const shareImage = async () => {
    if (!image || sharing) return;
    setExportError('');
    if (!canShareAnalystImage(image.file)) {
      setExportError('Este navegador no permite compartir archivos directamente. Descarga el JPG y adjúntalo desde WhatsApp.');
      return;
    }
    setSharing(true);
    try {
      await navigator.share({ files: [image.file], title: 'Informe táctico · AS PRO SCOUT' });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        console.error('No se pudo compartir el informe:', error);
        setExportError('No se pudo compartir el JPG. Puedes reintentar o descargarlo y adjuntarlo desde WhatsApp.');
      }
    } finally { setSharing(false); }
  };

  const updateTeam = (changes: Partial<TeamAnalysis>) => {
    setSaved(false);
    setImage(null);
    setDraft(previous => previous ? { ...previous, [side]: { ...previous[side], ...changes } } : previous);
  };

  const save = async () => {
    if (!draft || saving || listening) return;
    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      const validated = readMatchAnalysis(draft);
      await onSave(validated);
      setSavedSnapshot(JSON.stringify(validated));
      setSaved(true);
    } catch (error) {
      console.error('Error guardando análisis táctico:', error);
      setSaveError(error instanceof Error ? error.message : 'No se pudo guardar el análisis. Los cambios siguen en pantalla.');
    } finally { setSaving(false); }
  };

  if (!draft || !team) return <p role="alert" className="text-sm text-red-400">{initial.error}</p>;

  return (
    <section aria-label="Analista táctico" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-black text-white"><ClipboardList size={18} className="text-emerald-400" /> Análisis táctico rápido</h3>
          <p className="mt-1 text-xs text-slate-400">Selecciona un equipo. Cada uno conserva sus sistemas y notas.</p>
        </div>
        <div className="flex flex-wrap gap-2">
        {canPrint && <button type="button" onClick={() => { setExportError(''); setImage(null); setExporting(true); }} disabled={saving || !!listening || exporting || sharing}
          className="flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-xs font-black text-white hover:bg-emerald-600 disabled:opacity-50">
          <ImageDown size={16} /> {exporting ? 'Generando JPG…' : 'Infografía JPG'}
        </button>}
        <button type="button" onClick={save} disabled={!dirty || saving || !!listening || exporting}
          className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-black text-white hover:bg-emerald-500 disabled:opacity-50">
          <Save size={16} /> {saving ? 'Guardando…' : 'Guardar análisis'}
        </button>
        </div>
      </div>
      <div aria-live="polite">
        {saveError && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{saveError}</p>}
        {saved && !dirty && <p role="status" className="text-xs font-bold text-emerald-400">Análisis guardado y lectura verificada en Supabase.</p>}
        {exportError && <p role="alert" className="text-sm text-red-300">{exportError}</p>}
        {dirty && <p className="text-xs text-amber-400">Cambios sin guardar. Guarda antes de salir de la ficha.</p>}
      </div>
      {canPrint && image && <section aria-label="Infografía JPG para compartir" className="space-y-3 rounded-2xl border border-emerald-500/30 bg-slate-900 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-black text-white">Infografía lista para compartir</h4>
            <p className="mt-1 break-all text-xs text-slate-400">{image.file.name}</p>
          </div>
          <button type="button" aria-label="Cerrar vista previa del JPG" onClick={() => setImage(null)} disabled={sharing}
            className="rounded-lg p-2 text-slate-300 hover:bg-slate-800"><X size={18} /></button>
        </div>
        <img src={image.url} alt={`Infografía táctica: ${image.file.name}`} className="mx-auto max-h-96 max-w-full rounded-lg bg-white object-contain" />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={shareImage} disabled={sharing || !canShareAnalystImage(image.file)}
            className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-black text-white disabled:opacity-50">
            <Share2 size={16} /> {sharing ? 'Compartiendo…' : 'Compartir / WhatsApp'}
          </button>
          <a href={image.url} download={image.file.name}
            className="flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-3 text-xs font-black text-white">
            <Download size={16} /> Descargar JPG
          </a>
        </div>
        <p className="text-xs text-slate-400">{canShareAnalystImage(image.file)
          ? 'Pulsa Compartir y elige WhatsApp en el menú del móvil. Se envía la imagen, no un enlace al partido.'
          : 'Descarga la imagen y adjúntala desde WhatsApp. Este navegador no admite compartir archivos directamente.'}</p>
      </section>}
      <div className="grid grid-cols-2 gap-3">
        {(['home', 'away'] as const).map(teamSide => {
          const teamName = teamSide === 'home' ? match.home_team : match.away_team;
          return (
            <button key={teamSide} type="button" disabled={saving || exporting || sharing} aria-pressed={side === teamSide} onClick={() => { setImage(null); setExportError(''); setSide(teamSide); }}
              className={cn('flex min-w-0 flex-col sm:flex-row items-center gap-3 rounded-2xl border p-3 text-center sm:text-left transition-colors', side === teamSide ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-slate-800 bg-slate-900/60')}>
              <TeamCrest name={teamName} logo={logoFor(teamName)} compact />
              <span className="min-w-0">
                <span className="block text-[10px] font-black uppercase tracking-widest text-slate-500">{teamSide === 'home' ? 'Local' : 'Visitante'}</span>
                <span className="block break-words text-xs sm:text-sm font-black text-white">{teamName}</span>
              </span>
            </button>
          );
        })}
      </div>
      <label className="flex flex-wrap items-center gap-3 text-sm font-bold text-slate-300">
        Modalidad de {name}
        <select aria-label="Modalidad del análisis" value={pendingFormat ?? team.format} disabled={saving || exporting}
          onChange={event => {
            const format: FootballFormat = event.target.value === 'F8' ? 'F8' : 'F11';
            setPendingFormat(format === team.format ? null : format);
            setConfirmCopy(false);
          }}
          className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-sm text-white">
          <option value="F11">Fútbol 11</option>
          <option value="F8">Fútbol 8</option>
        </select>
      </label>
      {pendingFormat && <InlineConfirmation
        message={`¿Cambiar a fútbol ${pendingFormat === 'F8' ? '8' : '11'}? Se reiniciarán los dos campogramas de ${name}. Se conservarán las notas.`}
        disabled={saving || exporting}
        onCancel={() => setPendingFormat(null)}
        onConfirm={() => {
          updateTeam({ ...createTeamAnalysis(pendingFormat), notes: team.notes });
          setPendingFormat(null);
        }}
      />}
      <div key={`${side}-${visible}`} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TacticalPitch title="Sistema base" board={team.base} format={team.format} disabled={saving || exporting} onChange={base => updateTeam({ base })} />
        <TacticalPitch title="Recurso / variante" board={team.variant} format={team.format} disabled={saving || exporting} onChange={variant => updateTeam({ variant })} />
      </div>
      <button type="button" disabled={saving || exporting}
        onClick={() => {
          setConfirmCopy(true);
          setPendingFormat(null);
        }}
        className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-slate-800">
        Copiar base a variante
      </button>
      {confirmCopy && <InlineConfirmation
        message="¿Copiar el sistema base a la variante? Se sustituirán el sistema, las posiciones, los nombres y los destacados de la variante."
        disabled={saving || exporting}
        onCancel={() => setConfirmCopy(false)}
        onConfirm={() => {
          updateTeam({ variant: { ...team.base, players: team.base.players.map(player => ({ ...player })) } });
          setConfirmCopy(false);
        }}
      />}
      <div className="space-y-2">
        <p className="text-xs text-slate-400">Dicta cada detalle como una frase; se añadirá en una línea nueva con guion. Detén el micrófono antes de guardar. Al cambiar de equipo o pestaña, el dictado se detiene.</p>
        {speechError && <p role="alert" className="text-sm text-amber-400">{speechError}</p>}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {GAME_PHASES.map(phase => (
          <div key={phase.id} className={cn('rounded-2xl border border-slate-800 bg-slate-900/50 p-4 space-y-3', phase.id === 'observations' && 'md:col-span-2')}>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={`tactics-${match.id}-${phase.id}`} className="text-xs font-black text-slate-200">{phase.label}</label>
              <button type="button" disabled={saving || exporting || (!!listening && listening !== phase.id)} onClick={() => toggle(phase.id)}
                aria-label={`${listening === phase.id ? 'Detener dictado' : 'Dictar'}: ${phase.label}`} aria-pressed={listening === phase.id}
                className={cn('shrink-0 rounded-lg p-2 transition-colors disabled:opacity-40', listening === phase.id ? 'bg-rose-500 text-white animate-pulse' : 'bg-slate-800 text-slate-300 hover:bg-slate-700')}>
                {listening === phase.id ? <Square size={15} /> : <Mic size={15} />}
              </button>
            </div>
            <textarea id={`tactics-${match.id}-${phase.id}`} value={team.notes[phase.id]} disabled={saving || exporting}
              onChange={event => updateTeam({ notes: { ...team.notes, [phase.id]: event.target.value } })}
              rows={phase.id === 'observations' ? 5 : 4}
              placeholder="- Añade un detalle táctico por línea…"
              className="w-full resize-y rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm leading-relaxed text-slate-100 outline-none focus:border-emerald-500 disabled:opacity-50" />
          </div>
        ))}
      </div>
      {canPrint && exporting && createPortal(
        <div ref={imageSheet} className="analyst-print-sheet is-preparing" aria-label="Informe táctico para exportar a JPG">
          {imageLogo && <div className="analyst-print-watermark" aria-hidden="true"><img src={imageLogo} alt="" /></div>}
          <div className="analyst-print-content">
            <AnalystPrintReport match={match} side={side} team={team} logo={imageLogo} dirty={dirty} />
          </div>
        </div>, document.body
      )}
    </section>
  );
}
