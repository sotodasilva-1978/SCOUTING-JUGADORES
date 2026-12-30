import { Fragment, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, Printer, RotateCcw, X } from 'lucide-react';
import type { Client, Player } from '../types';
import { cn, formatRating, getSportName, getStatusLabel, POSITION_ORDER, sortCategories, sortPositions } from '../lib/utils';
import { getPlayerCategory, getPlayerCategoryLabel } from '../lib/playerCategory';
import { matchesOwnership, type PlayerOwnership } from '../lib/ownPlayers';
import {
  filterAndSortPlayers,
  PLAYER_SORT_OPTIONS,
  PLAYER_STATUS_OPTIONS,
  RATING_FILTER_OPTIONS,
  ratingFilterLabel,
  type PlayerListFilters,
} from '../lib/playerListFilter';
import { useClubLogos } from './TeamCrest';
import { useStorageAsset } from './StorageImage';

const APP_LOGO = '/as-pro-scout-icon-v2-192.png';
const DEFAULT_ACCENT = '#10b981';

const OWNERSHIP_LABELS: Record<PlayerOwnership, string> = { EXTERNAL: 'Externos', OWN: 'Propios', ALL: 'Todos' };

type ColumnKey = 'age' | 'club' | 'category' | 'position' | 'status' | 'rating' | 'potential';
type GroupKey = 'none' | 'category' | 'position' | 'club' | 'status';
type Orientation = 'portrait' | 'landscape';

const COLUMNS: { key: ColumnKey; label: string }[] = [
  { key: 'age', label: 'Año / Edad' },
  { key: 'club', label: 'Equipo' },
  { key: 'category', label: 'Categoría' },
  { key: 'position', label: 'Posición' },
  { key: 'status', label: 'Estado' },
  { key: 'rating', label: 'Rating' },
  { key: 'potential', label: 'Potencial' },
];

const GROUP_OPTIONS: { value: GroupKey; label: string }[] = [
  { value: 'none', label: 'Sin agrupar' },
  { value: 'category', label: 'Categoría' },
  { value: 'position', label: 'Posición' },
  { value: 'club', label: 'Equipo' },
  { value: 'status', label: 'Estado' },
];

const DEFAULT_FILTERS: PlayerListFilters = {
  ownershipFilter: 'ALL', searchTerm: '', statusFilter: 'ALL', posFilter: 'ALL',
  catFilter: 'ALL', clubFilter: 'ALL', ratingFilter: 'ALL', sortConfig: null,
  birthYearFrom: 'ALL', birthYearTo: 'ALL',
};

const STATUS_CANONICAL: Record<string, string> = {
  EN_SEGUIMIENTO: 'TRACKING', PRIORIDAD: 'PRIORITY', INTERESANTE: 'INTERESTING', MUY_INTERESANTE: 'VERY_INTERESTING',
};
const STATUS_HEX: Record<string, string> = {
  NEW: '#64748b', PENDING_VALIDATION: '#ea580c', VALIDATED: '#2563eb', TRACKING: '#0891b2', OBSERVED: '#0284c7',
  INTERESTING: '#ca8a04', VERY_INTERESTING: '#7c3aed', PRIORITY: '#059669', CONTACTED: '#db2777',
  ON_TRIAL: '#d97706', SIGNED: '#16a34a', DISCARDED: '#dc2626', NOT_AVAILABLE: '#94a3b8',
};
const HIGHLIGHT_STATUSES = new Set(['PRIORITY', 'VERY_INTERESTING', 'INTERESTING', 'SIGNED', 'ON_TRIAL']);

const CATEGORY_HEX: Record<string, string> = {
  SENIOR: '#7c3aed', JUVENIL: '#db2777', CADETE: '#0891b2', INFANTIL: '#dc2626',
  'ALEVÍN': '#d97706', ALEVIN: '#d97706', 'BENJAMÍN': '#ca8a04', BENJAMIN: '#ca8a04',
  'PRE-BENJAMÍN': '#65a30d', 'PRE-BENJAMIN': '#65a30d', MINIS: '#0d9488',
};

const canonicalStatus = (status?: string) => STATUS_CANONICAL[status || ''] || status || 'NEW';
const ratingHex = (rating?: number | null) =>
  rating == null ? '#94a3b8' : rating >= 4 ? '#059669' : rating >= 3 ? '#d97706' : '#dc2626';
const validHex = (value?: string | null) => (value && /^#[0-9a-f]{3,8}$/i.test(value) ? value : null);
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

function PrintCrest({ src, name, className }: { src?: string | null; name: string; className?: string }) {
  const resolved = useStorageAsset(src);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center overflow-hidden', className)}>
      {resolved && failed !== resolved
        ? <img src={resolved} alt="" className="h-full w-full object-contain" onError={() => setFailed(resolved)} />
        : <span className="text-[0.55em] font-black text-slate-400">{initials(name)}</span>}
    </span>
  );
}

function RatingPill({ value, muted = false }: { value?: number | null; muted?: boolean }) {
  const color = muted ? '#2563eb' : ratingHex(value);
  const filled = value == null ? 0 : Math.round(value);
  return (
    <span className="inline-flex items-center gap-[1.5mm]">
      <span className="inline-block min-w-[9mm] rounded-[1mm] px-[1.2mm] py-[0.4mm] text-center text-[8pt] font-black tabular-nums text-white"
        style={{ backgroundColor: color }}>
        {formatRating(value ?? undefined)}
      </span>
      <span className="inline-flex gap-[0.4mm]" aria-hidden="true">
        {[1, 2, 3, 4, 5].map(i => (
          <span key={i} className="h-[2.2mm] w-[0.9mm] rounded-[0.3mm]" style={{ backgroundColor: i <= filled ? color : '#e2e8f0' }} />
        ))}
      </span>
    </span>
  );
}

export function PlayerListPrintPreview({ players, ownClubNames, initialFilters, client, onClose }: {
  players: Player[];
  ownClubNames: string[];
  initialFilters: PlayerListFilters;
  client?: Client | null;
  onClose: () => void;
}) {
  const [filters, setFilters] = useState<PlayerListFilters>(initialFilters);
  const [title, setTitle] = useState('Listado de jugadores observados');
  const [groupBy, setGroupBy] = useState<GroupKey>('none');
  const [orientation, setOrientation] = useState<Orientation>('portrait');
  const [showFilters, setShowFilters] = useState(false);
  const [columns, setColumns] = useState<Record<ColumnKey, boolean>>({
    age: true, club: true, category: true, position: true, status: true, rating: true, potential: false,
  });
  const { logoFor } = useClubLogos();

  const clubName = client?.name || 'AS Pro Scout';
  const accent = validHex(client?.primary_color) || DEFAULT_ACCENT;
  const accent2 = validHex(client?.secondary_color);

  const set = <K extends keyof PlayerListFilters>(key: K, value: PlayerListFilters[K]) =>
    setFilters(prev => ({ ...prev, [key]: value }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      document.body.classList.remove('printing-player-list');
    };
  }, [onClose]);

  const ownershipPlayers = useMemo(
    () => players.filter(p => p && matchesOwnership(p, filters.ownershipFilter, ownClubNames)),
    [players, filters.ownershipFilter, ownClubNames],
  );
  const positions = useMemo(() => sortPositions(['ALL', ...new Set(ownershipPlayers.map(p => p.main_position).filter(Boolean))]), [ownershipPlayers]);
  const categories = useMemo(() => sortCategories(['ALL', ...new Set(ownershipPlayers.map(p => getPlayerCategory(p)))]), [ownershipPlayers]);
  const clubs = useMemo(() => ['ALL', ...[...new Set(ownershipPlayers.map(p => p.club_name).filter(Boolean) as string[])].sort()], [ownershipPlayers]);
  const birthYears = useMemo(
    () => [...new Set(ownershipPlayers.map(p => Number(p.birth_year)).filter(Boolean))].sort((a, b) => b - a).map(String),
    [ownershipPlayers],
  );
  const currentYear = new Date().getFullYear();
  const yearLabel = (y: string) => `${y} (${currentYear - Number(y)} años)`;
  const yearFrom = filters.birthYearFrom ?? 'ALL';
  const yearTo = filters.birthYearTo ?? 'ALL';

  const rows = useMemo(() => filterAndSortPlayers(players, filters, ownClubNames), [players, filters, ownClubNames]);

  const groups = useMemo(() => {
    if (groupBy === 'none') return [{ key: '', rows }];
    const valueOf = (p: Player) => {
      if (groupBy === 'category') return getPlayerCategory(p);
      if (groupBy === 'position') return p.main_position || 'Sin posición';
      if (groupBy === 'club') return p.club_name || 'Sin equipo';
      return canonicalStatus(p.status);
    };
    const map = new Map<string, Player[]>();
    for (const p of rows) {
      const key = valueOf(p);
      map.set(key, [...(map.get(key) || []), p]);
    }
    let keys = [...map.keys()];
    if (groupBy === 'category') keys = sortCategories(keys);
    else if (groupBy === 'position') keys.sort((a, b) => (POSITION_ORDER[a] || 99) - (POSITION_ORDER[b] || 99));
    else if (groupBy === 'status') keys.sort((a, b) => {
      const ia = PLAYER_STATUS_OPTIONS.indexOf(a), ib = PLAYER_STATUS_OPTIONS.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    else keys.sort((a, b) => a.localeCompare(b, 'es'));
    return keys.map(key => ({ key, rows: map.get(key)! }));
  }, [rows, groupBy]);

  const stats = useMemo(() => {
    const rated = rows.filter(p => typeof p.global_rating === 'number' && p.global_rating > 0);
    const avg = rated.length ? rated.reduce((s, p) => s + (p.global_rating || 0), 0) / rated.length : null;
    return {
      avg,
      highlighted: rows.filter(p => HIGHLIGHT_STATUSES.has(canonicalStatus(p.status))).length,
      teams: new Set(rows.map(p => p.club_name).filter(Boolean)).size,
    };
  }, [rows]);

  const activeFilters = [
    filters.ownershipFilter !== 'ALL' && `Tipo: ${OWNERSHIP_LABELS[filters.ownershipFilter]}`,
    filters.searchTerm && `Búsqueda: "${filters.searchTerm}"`,
    filters.clubFilter !== 'ALL' && `Equipo: ${filters.clubFilter}`,
    filters.catFilter !== 'ALL' && `Categoría: ${filters.catFilter}`,
    (yearFrom !== 'ALL' || yearTo !== 'ALL') && (
      yearFrom !== 'ALL' && yearTo !== 'ALL'
        ? (yearFrom === yearTo ? `Año: ${yearFrom}` : `Años: ${Math.min(+yearFrom, +yearTo)}–${Math.max(+yearFrom, +yearTo)}`)
        : yearFrom !== 'ALL' ? `Nacidos desde ${yearFrom}` : `Nacidos hasta ${yearTo}`
    ),
    filters.posFilter !== 'ALL' && `Posición: ${filters.posFilter}`,
    filters.statusFilter !== 'ALL' && `Estado: ${getStatusLabel(filters.statusFilter)}`,
    filters.ratingFilter !== 'ALL' && `Rating: ${ratingFilterLabel(filters.ratingFilter)}`,
  ].filter(Boolean) as string[];

  const sortValue = filters.sortConfig ? `${filters.sortConfig.key}:${filters.sortConfig.direction}` : '';
  const sortLabel = PLAYER_SORT_OPTIONS.find(o => o.value === sortValue)?.label;

  const handlePrint = () => {
    const pageStyle = document.createElement('style');
    pageStyle.textContent = `@page { size: A4 ${orientation}; margin: 10mm 10mm 8mm; }`;
    document.head.appendChild(pageStyle);
    document.body.classList.add('printing-player-list');
    window.print();
    document.body.classList.remove('printing-player-list');
    pageStyle.remove();
  };

  const selectClass = 'w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs font-bold text-slate-200 focus:outline-none focus:border-emerald-500';
  const labelClass = 'flex flex-col gap-1 min-w-0';
  const captionClass = 'text-[9px] font-black text-slate-500 uppercase tracking-widest';
  const visibleColumns = COLUMNS.filter(c => columns[c.key]);
  const today = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
  const colCount = visibleColumns.length + 2;
  const th = 'px-[1.8mm] py-[2mm] text-left text-[6.5pt] font-black uppercase tracking-[0.14em] text-emerald-50';
  const td = 'px-[1.8mm] py-[1.6mm] align-middle';

  let rowNumber = 0;

  return createPortal(
    <div className="player-list-print fixed inset-0 z-[200] overflow-auto bg-slate-950/95" role="dialog" aria-modal="true" aria-label="Vista previa de impresión del listado">
      <div className="plp-toolbar sticky top-0 z-10 max-h-[70vh] overflow-y-auto md:max-h-none md:overflow-visible border-b border-slate-800 bg-slate-900 px-4 py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-black text-slate-100 uppercase tracking-widest flex items-center gap-2">
            <Printer size={16} className="text-emerald-500" /> Vista previa de impresión
            <span className="text-emerald-400 tabular-nums">· {rows.length} jugadores</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setShowFilters(prev => !prev)} aria-expanded={showFilters}
              className="md:hidden flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 text-emerald-400 hover:text-emerald-300 text-[10px] font-black uppercase tracking-widest">
              {showFilters ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {showFilters ? 'Ocultar filtros' : 'Mostrar filtros'}
            </button>
            <button type="button" onClick={() => setFilters(DEFAULT_FILTERS)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 text-slate-300 hover:text-white text-[10px] font-black uppercase tracking-widest">
              <RotateCcw size={14} /> Limpiar filtros
            </button>
            <button type="button" onClick={handlePrint} disabled={rows.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-slate-950 hover:bg-emerald-500 disabled:opacity-40 text-[10px] font-black uppercase tracking-widest">
              <Printer size={14} /> Imprimir / PDF
            </button>
            <button type="button" onClick={onClose} aria-label="Cerrar vista previa"
              className="p-2 rounded-lg border border-slate-700 text-slate-400 hover:text-white">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* En móvil los filtros se pliegan para poder ver la hoja; en portátil siempre visibles. */}
        <div className={cn('space-y-3', !showFilters && 'hidden md:block')}>
        <div className="grid grid-cols-2 md:grid-cols-5 xl:grid-cols-9 gap-2">
          <label className={labelClass}>
            <span className={captionClass}>Tipo</span>
            <select value={filters.ownershipFilter} className={selectClass}
              onChange={e => setFilters(prev => ({ ...prev, ownershipFilter: e.target.value as PlayerOwnership, clubFilter: 'ALL' }))}>
              {(Object.keys(OWNERSHIP_LABELS) as PlayerOwnership[]).map(o => <option key={o} value={o}>{OWNERSHIP_LABELS[o]}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            <span className={captionClass}>Buscar</span>
            <input value={filters.searchTerm} onChange={e => set('searchTerm', e.target.value)} placeholder="Nombre, equipo…" className={selectClass} />
          </label>
          {([
            { label: 'Equipo', key: 'clubFilter', options: clubs, render: (o: string) => o },
            { label: 'Categoría', key: 'catFilter', options: categories, render: (o: string) => o.toUpperCase() },
            { label: 'Posición', key: 'posFilter', options: positions, render: (o: string) => o.toUpperCase() },
            { label: 'Estado', key: 'statusFilter', options: PLAYER_STATUS_OPTIONS, render: getStatusLabel },
            { label: 'Rating', key: 'ratingFilter', options: RATING_FILTER_OPTIONS, render: ratingFilterLabel },
          ] as const).map(f => (
            <label key={f.key} className={labelClass}>
              <span className={captionClass}>{f.label}</span>
              <select value={filters[f.key]} onChange={e => set(f.key, e.target.value)}
                className={cn(selectClass, filters[f.key] !== 'ALL' && 'border-emerald-500/60 text-emerald-400')}>
                {f.options.map(o => <option key={o} value={o}>{o === 'ALL' ? 'Todos' : f.render(o)}</option>)}
              </select>
            </label>
          ))}
          {([
            { label: 'Nacidos desde', key: 'birthYearFrom', value: yearFrom },
            { label: 'Nacidos hasta', key: 'birthYearTo', value: yearTo },
          ] as const).map(f => (
            <label key={f.key} className={labelClass}>
              <span className={captionClass}>{f.label}</span>
              <select value={f.value} onChange={e => set(f.key, e.target.value)}
                className={cn(selectClass, f.value !== 'ALL' && 'border-emerald-500/60 text-emerald-400')}>
                <option value="ALL">Todos</option>
                {birthYears.map(y => <option key={y} value={y}>{yearLabel(y)}</option>)}
              </select>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-[2fr_1fr_1fr_1fr] gap-2">
          <label className={cn(labelClass, 'col-span-2 md:col-span-1')}>
            <span className={captionClass}>Título del documento</span>
            <input value={title} onChange={e => setTitle(e.target.value)} className={selectClass} />
          </label>
          <label className={labelClass}>
            <span className={captionClass}>Ordenar</span>
            <select value={sortValue} className={selectClass}
              onChange={e => {
                const [key, direction] = e.target.value.split(':');
                set('sortConfig', key ? { key, direction: direction as 'asc' | 'desc' } : null);
              }}>
              {PLAYER_SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            <span className={captionClass}>Agrupar por</span>
            <select value={groupBy} onChange={e => setGroupBy(e.target.value as GroupKey)}
              className={cn(selectClass, groupBy !== 'none' && 'border-emerald-500/60 text-emerald-400')}>
              {GROUP_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            <span className={captionClass}>Orientación</span>
            <select value={orientation} onChange={e => setOrientation(e.target.value as Orientation)} className={selectClass}>
              <option value="portrait">Vertical (A4)</option>
              <option value="landscape">Horizontal (A4)</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className={captionClass}>Columnas:</span>
          {COLUMNS.map(c => (
            <label key={c.key} className={cn(
              'flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-bold cursor-pointer select-none',
              columns[c.key] ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10' : 'border-slate-700 text-slate-500',
            )}>
              <input type="checkbox" className="accent-emerald-500" checked={columns[c.key]}
                onChange={() => setColumns(prev => ({ ...prev, [c.key]: !prev[c.key] }))} />
              {c.label}
            </label>
          ))}
        </div>
        </div>
      </div>

      <article className={cn(
        'plp-sheet mx-auto my-6 max-w-[calc(100%-24px)] bg-white p-[10mm] text-slate-900 shadow-2xl',
        orientation === 'landscape' ? 'w-[297mm]' : 'w-[210mm]',
      )} style={{ fontFamily: "'Aptos', 'Segoe UI', system-ui, sans-serif" }}>
        <header className="overflow-hidden rounded-[3mm] bg-[#047857] text-white">
          <div className="flex items-center justify-between gap-[6mm] px-[6mm] py-[5mm]"
            style={{ backgroundImage: 'radial-gradient(circle at 100% 0%, rgba(255,255,255,0.18) 0%, transparent 50%), linear-gradient(120deg, #065f46 0%, #059669 65%, #10b981 100%)' }}>
            <div className="flex min-w-0 items-center gap-[4mm]">
              <PrintCrest src={client?.logo_url} name={clubName}
                className="h-[19mm] w-[19mm] rounded-[2.5mm] bg-white p-[1.6mm] text-[20pt] shadow-lg" />
              <div className="min-w-0">
                <p className="text-[7pt] font-black uppercase tracking-[0.25em] text-emerald-100">Departamento de scouting</p>
                <p className="truncate text-[17pt] font-black uppercase leading-tight tracking-tight">{clubName}</p>
                {client?.current_season && <p className="text-[8pt] font-semibold text-emerald-100/80">Temporada {client.current_season}</p>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-[3mm]">
              <div className="text-right">
                <p className="text-[6pt] font-bold uppercase tracking-[0.2em] text-emerald-100/80">Informe generado con</p>
                <p className="text-[9pt] font-black uppercase tracking-wider">AS Pro Scout</p>
              </div>
              <img src={APP_LOGO} alt="AS Pro Scout" className="h-[17mm] w-[17mm] rounded-[2.5mm] object-cover ring-2 ring-white/40 shadow-lg" />
            </div>
          </div>
          <div className="flex h-[1.4mm]">
            <span className="flex-[3]" style={{ backgroundColor: accent }} />
            {accent2 && <span className="flex-1" style={{ backgroundColor: accent2 }} />}
          </div>
        </header>

        <section className="mt-[5mm] flex items-end justify-between gap-[6mm]">
          <div className="min-w-0">
            <p className="text-[7pt] font-black uppercase tracking-[0.22em] text-slate-400">Informe de scouting</p>
            <h1 className="text-[20pt] font-black uppercase leading-[1.05] tracking-tight text-slate-900">{title || 'Listado de jugadores'}</h1>
          </div>
          <dl className="shrink-0 text-right text-[7.5pt] leading-relaxed">
            <div className="flex justify-end gap-[2mm]"><dt className="font-bold uppercase tracking-wider text-slate-400">Fecha</dt><dd className="font-black text-slate-800">{today}</dd></div>
            {sortLabel && filters.sortConfig && (
              <div className="flex justify-end gap-[2mm]"><dt className="font-bold uppercase tracking-wider text-slate-400">Orden</dt><dd className="font-black text-slate-800">{sortLabel}</dd></div>
            )}
            {groupBy !== 'none' && (
              <div className="flex justify-end gap-[2mm]"><dt className="font-bold uppercase tracking-wider text-slate-400">Agrupado</dt><dd className="font-black text-slate-800">{GROUP_OPTIONS.find(o => o.value === groupBy)?.label}</dd></div>
            )}
          </dl>
        </section>

        <section className="plp-kpis mt-[4mm] grid grid-cols-4 gap-[3mm]">
          {[
            { label: 'Jugadores', value: String(rows.length) },
            { label: 'Rating medio', value: stats.avg == null ? 'N/R' : stats.avg.toFixed(2) },
            { label: 'Destacados', value: String(stats.highlighted), hint: 'Prioridad · interesantes · prueba' },
            { label: 'Equipos', value: String(stats.teams) },
          ].map(k => (
            <div key={k.label} className="rounded-[2mm] border border-slate-200 bg-slate-50 px-[3.5mm] py-[2.5mm]" style={{ borderTop: `0.8mm solid ${accent}` }}>
              <p className="text-[6.5pt] font-black uppercase tracking-[0.18em] text-slate-500">{k.label}</p>
              <p className="text-[17pt] font-black leading-tight tabular-nums text-slate-900">{k.value}</p>
              {k.hint && <p className="text-[5.5pt] font-semibold uppercase tracking-wider text-slate-400">{k.hint}</p>}
            </div>
          ))}
        </section>

        <div className="mt-[3.5mm] mb-[3mm] flex flex-wrap items-center gap-[1.5mm] text-[7pt]">
          <span className="font-black uppercase tracking-[0.18em] text-slate-500">Filtros aplicados</span>
          {activeFilters.length
            ? activeFilters.map(f => <span key={f} className="rounded-full border border-slate-200 bg-slate-100 px-[2.5mm] py-[0.5mm] font-bold text-slate-700">{f}</span>)
            : <span className="font-semibold text-slate-400">Ninguno · listado completo</span>}
        </div>

        {rows.length === 0 ? (
          <p className="rounded-[2mm] border border-dashed border-slate-300 py-12 text-center text-sm font-bold text-slate-500">No hay jugadores con los filtros seleccionados.</p>
        ) : (
          <table className="plp-table w-full border-collapse text-[8pt]">
            <thead>
              <tr className="bg-[#065f46]">
                <th className={cn(th, 'w-[8mm] rounded-l-[1.5mm] text-right')}>#</th>
                <th className={th}>Jugador</th>
                {visibleColumns.map((c, i) => (
                  <th key={c.key} className={cn(th, i === visibleColumns.length - 1 && 'rounded-r-[1.5mm]')}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(group => (
                <Fragment key={group.key || 'all'}>
                  {groupBy !== 'none' && (
                    <tr className="plp-group">
                      <td colSpan={colCount} className="pt-[3mm] pb-[1mm]">
                        <div className="flex items-center justify-between rounded-[1.2mm] px-[2.5mm] py-[1.2mm]"
                          style={{ backgroundColor: `${accent}1a`, borderLeft: `1.2mm solid ${accent}` }}>
                          <span className="text-[8pt] font-black uppercase tracking-[0.15em] text-slate-800">
                            {groupBy === 'status' ? getStatusLabel(group.key) : group.key}
                          </span>
                          <span className="text-[7pt] font-black tabular-nums text-slate-500">{group.rows.length} {group.rows.length === 1 ? 'jugador' : 'jugadores'}</span>
                        </div>
                      </td>
                    </tr>
                  )}
                  {group.rows.map(p => {
                    rowNumber += 1;
                    const sportName = getSportName(p.first_name, p.last_name, p.short_name) || p.full_name;
                    const status = canonicalStatus(p.status);
                    const category = getPlayerCategory(p);
                    return (
                      <tr key={p.id} className="border-b border-slate-200 even:bg-slate-50/80">
                        <td className={cn(td, 'text-right text-[7pt] font-bold tabular-nums text-slate-400')}>{rowNumber}</td>
                        <td className={td}>
                          <p className="text-[8.5pt] font-black uppercase leading-tight text-slate-900">{sportName}</p>
                          {p.full_name && p.full_name.toUpperCase() !== sportName.toUpperCase() && (
                            <p className="text-[6.5pt] leading-tight text-slate-500">{p.full_name}</p>
                          )}
                        </td>
                        {columns.age && (
                          <td className={cn(td, 'whitespace-nowrap')}>
                            {p.birth_year ? <>
                              <span className="font-black tabular-nums">{p.birth_year}</span>
                              <span className="ml-[1mm] text-[7pt] text-slate-500">{p.calculated_age ?? currentYear - Number(p.birth_year)} años</span>
                            </> : <span className="text-slate-400">N/R</span>}
                          </td>
                        )}
                        {columns.club && (
                          <td className={td}>
                            <span className="flex items-center gap-[1.8mm]">
                              <PrintCrest src={p.club_name ? logoFor(p.club_name) : null} name={p.club_name || '?'}
                                className="h-[6mm] w-[6mm] rounded-[1mm] border border-slate-200 bg-white p-[0.4mm] text-[9pt]" />
                              <span className="font-semibold uppercase leading-tight text-slate-800">{p.club_name || 'Sin equipo'}</span>
                            </span>
                          </td>
                        )}
                        {columns.category && (
                          <td className={cn(td, 'whitespace-nowrap')}>
                            <span className="inline-flex items-center gap-[1.2mm] text-[7pt] font-black uppercase tracking-wider"
                              style={{ color: CATEGORY_HEX[category] || '#475569' }}>
                              <span className="h-[2mm] w-[2mm] rounded-full" style={{ backgroundColor: CATEGORY_HEX[category] || '#94a3b8' }} />
                              {getPlayerCategoryLabel(p)}
                            </span>
                          </td>
                        )}
                        {columns.position && (
                          <td className={td}>
                            {p.main_position
                              ? <span className="inline-block min-w-[9mm] rounded-[1mm] border border-slate-300 bg-white px-[1.2mm] py-[0.3mm] text-center text-[7pt] font-black text-slate-700">{p.main_position}</span>
                              : <span className="text-slate-400">-</span>}
                          </td>
                        )}
                        {columns.status && (
                          <td className={cn(td, 'whitespace-nowrap')}>
                            <span className="inline-block rounded-full px-[2.2mm] py-[0.5mm] text-[6.5pt] font-black uppercase tracking-wider text-white"
                              style={{ backgroundColor: STATUS_HEX[status] || '#64748b' }}>
                              {getStatusLabel(status)}
                            </span>
                          </td>
                        )}
                        {columns.rating && <td className={cn(td, 'whitespace-nowrap')}><RatingPill value={p.global_rating} /></td>}
                        {columns.potential && <td className={cn(td, 'whitespace-nowrap')}><RatingPill value={p.potential_rating} muted /></td>}
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
            <tfoot className="plp-footer-space"><tr><td colSpan={colCount} /></tr></tfoot>
          </table>
        )}

        <footer className="plp-footer mt-[5mm] flex items-center justify-between gap-[4mm] border-t border-slate-200 pt-[2mm] text-[6.5pt] font-bold uppercase tracking-[0.16em] text-slate-400">
          <span className="flex items-center gap-[2mm]">
            <span className="h-[2mm] w-[2mm] rounded-full" style={{ backgroundColor: accent }} />
            {clubName} · Documento confidencial · Uso interno
          </span>
          <span className="flex items-center gap-[1.5mm]">
            <img src={APP_LOGO} alt="" className="h-[4mm] w-[4mm] rounded-[0.8mm] object-cover" />
            AS Pro Scout · {today}
          </span>
        </footer>
      </article>
    </div>,
    document.body,
  );
}
