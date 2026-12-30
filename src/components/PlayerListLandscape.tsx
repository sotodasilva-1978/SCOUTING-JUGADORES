import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, Search, SlidersHorizontal, User, X } from 'lucide-react';
import type { Player } from '../types';
import { cn, formatRating, getSportName, getStatusColor, getStatusLabel } from '../lib/utils';
import { getPlayerCategory, getPlayerCategoryLabel } from '../lib/playerCategory';
import type { PlayerSortConfig } from '../lib/playerListFilter';
import { StorageImage } from './StorageImage';

type ScreenOrientationWithLock = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
  unlock?: () => void;
};

const COLUMNS: { label: string; sortKey?: string; className?: string }[] = [
  { label: '#', className: 'w-8 text-right' },
  { label: 'Jugador', sortKey: 'full_name' },
  { label: 'Edad', sortKey: 'birth_year' },
  { label: 'Equipo', sortKey: 'club_name' },
  { label: 'Cat.', sortKey: 'category' },
  { label: 'Pos.', sortKey: 'main_position' },
  { label: 'Estado', sortKey: 'status' },
  { label: 'Rating', sortKey: 'global_rating', className: 'text-right' },
];

function useViewport() {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = () => setSize(read());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return size;
}

export function PlayerListLandscape({ players, title, categoryColors, searchTerm, onSearchChange, sortConfig, onSort, onSelectPlayer, onClose }: {
  players: Player[];
  title: string;
  categoryColors: Record<string, string>;
  searchTerm: string;
  onSearchChange: (value: string) => void;
  sortConfig: PlayerSortConfig;
  onSort: (key: string) => void;
  onSelectPlayer: (player: Player) => void;
  onClose: () => void;
}) {
  const { width, height } = useViewport();
  // Si el móvil sigue en vertical (iOS no permite bloquear la orientación), se gira la vista por CSS.
  const rotate = height > width;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const orientation = screen.orientation as ScreenOrientationWithLock | undefined;
    let enteredFullscreen = false;
    (async () => {
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
          enteredFullscreen = true;
        }
        await orientation?.lock?.('landscape');
      } catch {
        // Sin soporte de bloqueo: se usa la rotación CSS.
      }
    })();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
      try { orientation?.unlock?.(); } catch { /* sin soporte */ }
      if (enteredFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [onClose]);

  const frameStyle: CSSProperties = rotate
    ? { width: height, height: width, transform: 'rotate(90deg) translateY(-100%)', transformOrigin: 'top left' }
    : { width, height };

  const sortIcon = (key?: string) => {
    if (!key) return null;
    if (sortConfig?.key !== key) return <SlidersHorizontal size={9} className="opacity-30" />;
    return <ChevronLeft size={10} className={cn('text-emerald-400', sortConfig.direction === 'asc' ? 'rotate-90' : '-rotate-90')} />;
  };

  return createPortal(
    <div className="fixed inset-0 z-[210] bg-slate-950" role="dialog" aria-modal="true" aria-label="Listado de jugadores en horizontal">
      <div className="fixed left-0 top-0 flex flex-col overflow-hidden bg-slate-950" style={frameStyle}>
        <header className="flex shrink-0 items-center gap-3 border-b border-slate-800 bg-slate-900 px-3 py-2">
          <div className="min-w-0 shrink-0">
            <p className="truncate text-[11px] font-black uppercase tracking-widest text-slate-100">{title}</p>
            <p className="text-[9px] font-black uppercase tracking-widest text-emerald-400 tabular-nums">{players.length} jugadores</p>
          </div>
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input type="search" value={searchTerm} onChange={e => onSearchChange(e.target.value)} placeholder="Buscar nombre, equipo o posición…"
              className="w-full rounded-lg border border-slate-800 bg-slate-950 py-1.5 pl-8 pr-2 text-xs text-slate-200 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none" />
          </label>
          <button type="button" onClick={onClose}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-slate-950 active:scale-95">
            <X size={14} /> Salir
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          {players.length === 0 ? (
            <p className="py-10 text-center text-sm font-bold text-slate-500">No hay jugadores con los filtros seleccionados.</p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-900">
                <tr className="border-b border-slate-800">
                  {COLUMNS.map(c => (
                    <th key={c.label} className={cn('px-2 py-2 text-[9px] font-black uppercase tracking-widest', c.className,
                      sortConfig?.key === c.sortKey ? 'text-emerald-400' : 'text-slate-500')}>
                      {c.sortKey ? (
                        <button type="button" onClick={() => onSort(c.sortKey!)} className={cn('inline-flex items-center gap-1 uppercase', c.className?.includes('text-right') && 'flex-row-reverse')}>
                          {c.label}{sortIcon(c.sortKey)}
                        </button>
                      ) : c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {players.map((p, i) => (
                  <tr key={p.id} onClick={() => onSelectPlayer(p)} className="cursor-pointer active:bg-emerald-500/10">
                    <td className="px-2 py-1.5 text-right text-[10px] font-bold tabular-nums text-slate-600">{i + 1}</td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-700 bg-slate-900">
                          {p.avatar_url ? <StorageImage src={p.avatar_url} alt="" className="h-full w-full object-cover object-[center_20%]" /> : <User className="h-3.5 w-3.5 text-slate-600" />}
                        </div>
                        <span className="text-xs font-black leading-tight text-slate-100">{getSportName(p.first_name, p.last_name, p.short_name) || p.full_name}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-[10px] font-black tabular-nums text-slate-400">
                      {p.birth_year ? `${p.birth_year} · ${p.calculated_age ?? '-'}A` : 'N/R'}
                    </td>
                    <td className="px-2 py-1.5 text-[11px] font-bold leading-tight text-slate-300">{p.club_name || 'Sin equipo'}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-[9px] font-black uppercase tracking-wider"
                      style={{ color: categoryColors[getPlayerCategory(p)] || '#475569' }}>{getPlayerCategoryLabel(p)}</td>
                    <td className="px-2 py-1.5">
                      <span className="rounded-md border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[9px] font-black text-slate-300">{p.main_position || '-'}</span>
                    </td>
                    <td className="px-2 py-1.5">
                      <span className={cn('block w-fit whitespace-nowrap rounded-md px-2 py-0.5 text-[8px] font-black uppercase tracking-wider', getStatusColor(p.status))}>
                        {getStatusLabel(p.status)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      <span className="text-sm font-black italic text-emerald-400">{formatRating(p.global_rating)}</span>
                      <span className="ml-1.5 text-[9px] font-black text-blue-400/80">P {formatRating(p.potential_rating)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
