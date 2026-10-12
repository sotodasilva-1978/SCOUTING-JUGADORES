import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertCircle, RefreshCw, UserRound } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';

type ActivityRow = {
  id: string;
  actor_user_id: string;
  actor_name: string;
  event_type: string;
  entity_type: string;
  entity_label: string;
  created_at: string;
};

const FILTERS = [
  { id: 'all', label: 'Todo', entityType: '' },
  { id: 'player', label: 'Jugadores', entityType: 'jugador' },
  { id: 'report', label: 'Informes', entityType: 'informe' },
  { id: 'match', label: 'Partidos', entityType: 'partido' },
  { id: 'video', label: 'Vídeos', entityType: 'vídeo' },
];

const EVENT_LABELS: Record<string, string> = {
  player_created: 'Añadió jugador',
  player_updated: 'Guardó jugador',
  report_saved: 'Guardó informe',
  match_created: 'Creó partido',
  video_saved: 'Añadió vídeo',
};

export function ActivityPanel({ clientId }: { clientId: string | null }) {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadActivity = useCallback(async () => {
    setLoading(true);
    setError('');
    let query = supabase
      .from('scouting_activity')
      .select('id, actor_user_id, actor_name, event_type, entity_type, entity_label, created_at')
      .order('created_at', { ascending: false })
      .limit(300);
    if (clientId) query = query.eq('client_id', clientId);
    const { data, error: queryError } = await query;
    if (queryError) {
      setError(queryError.message);
      setRows([]);
    } else {
      setRows((data || []) as ActivityRow[]);
    }
    setLoading(false);
  }, [clientId]);

  useEffect(() => { void loadActivity(); }, [loadActivity]);

  const visibleRows = filter === 'all'
    ? rows
    : rows.filter(row => row.entity_type === FILTERS.find(item => item.id === filter)?.entityType);
  const uniqueUsers = new Set(rows.map(row => row.actor_user_id)).size;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-slate-100">Seguimiento de actividad</h3>
          <p className="mt-1 text-sm text-slate-500">Registro privado de quién guarda jugadores, informes, partidos y vídeos.</p>
        </div>
        <button
          type="button"
          onClick={() => void loadActivity()}
          disabled={loading}
          title="Actualizar actividad"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700 text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 border-y border-slate-800 py-4 sm:max-w-md">
        <div>
          <p className="text-xs font-bold uppercase text-slate-500">Acciones registradas</p>
          <p className="mt-1 text-2xl font-black text-slate-100">{rows.length}</p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase text-slate-500">Personas activas</p>
          <p className="mt-1 text-2xl font-black text-slate-100">{uniqueUsers}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrar actividad">
        {FILTERS.map(item => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            onClick={() => setFilter(item.id)}
            className={cn(
              'rounded-md border px-3 py-2 text-xs font-bold transition',
              filter === item.id
                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="flex items-start gap-3 border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-200">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-bold">No se pudo cargar la actividad</p>
            <p className="mt-1 text-amber-100/70">{error}. Ejecuta scouting_activity_migration.sql en Supabase y vuelve a intentarlo.</p>
          </div>
        </div>
      ) : loading ? (
        <p className="py-8 text-center text-sm text-slate-500">Cargando actividad...</p>
      ) : visibleRows.length === 0 ? (
        <div className="py-12 text-center text-slate-500">
          <Activity size={24} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">Todavía no hay actividad registrada en este filtro.</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-800/80">
          {visibleRows.map(row => (
            <div key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-emerald-300">
                <UserRound size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm text-slate-200">
                  <span className="font-bold text-white">{row.actor_name}</span>
                  <span className="text-slate-400"> · {EVENT_LABELS[row.event_type] || 'Guardó elemento'}</span>
                </p>
                <p className="truncate text-sm text-emerald-300">{row.entity_label}</p>
              </div>
              <time className="ml-13 shrink-0 text-xs text-slate-500 sm:ml-0" dateTime={row.created_at}>
                {new Date(row.created_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}
              </time>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
