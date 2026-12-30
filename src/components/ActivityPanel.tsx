import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertCircle, RefreshCw, UserRound, LayoutDashboard, List } from 'lucide-react';
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { eachDayOfInterval, format, startOfDay, subDays } from 'date-fns';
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

const METRICS = [
  { key: 'player_created', label: 'Altas de jugadores', color: '#34d399' },
  { key: 'player_updated', label: 'Guardados de jugadores', color: '#38bdf8' },
  { key: 'report_saved', label: 'Informes', color: '#fbbf24' },
  { key: 'match_created', label: 'Partidos', color: '#fb7185' },
  { key: 'video_saved', label: 'Vídeos', color: '#a3e635' },
];

type Member = { user_id: string; full_name: string; active: boolean };

export function ActivityPanel({ clientId }: { clientId: string | null }) {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState('summary');
  const [period, setPeriod] = useState('30');
  const [members, setMembers] = useState<Member[]>([]);
  const requestId = useRef(0);

  const loadActivity = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError('');
    setRows([]);
    setMembers([]);
    if (!clientId) {
      setError('Selecciona un club para consultar su seguimiento.');
      setLoading(false);
      return;
    }
    try {
      const since = period === 'all' ? null : startOfDay(subDays(new Date(), Number(period) - 1)).toISOString();
      const collected: ActivityRow[] = [];
      for (let offset = 0; ; offset += 1000) {
        let query = supabase.from('scouting_activity')
          .select('id, actor_user_id, actor_name, event_type, entity_type, entity_label, created_at')
          .eq('client_id', clientId)
          .order('created_at', { ascending: false }).order('id')
          .range(offset, offset + 999);
        if (since) query = query.gte('created_at', since);
        const { data, error: queryError } = await query;
        if (currentRequest !== requestId.current) return;
        if (queryError) throw queryError;
        collected.push(...(data || []) as ActivityRow[]);
        if (!data || data.length < 1000) break;
      }
      const { data: profiles, error: profileError } = await supabase.from('profiles')
        .select('user_id, full_name, active').eq('club_id', clientId);
      if (currentRequest !== requestId.current) return;
      if (profileError) throw profileError;
      setMembers((profiles || []) as Member[]);
      setRows(collected);
    } catch (cause) {
      if (currentRequest !== requestId.current) return;
      setError(cause instanceof Error ? cause.message : (cause as { message?: string }).message || 'Error al cargar seguimiento');
      setRows([]);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [clientId, period]);

  useEffect(() => {
    void loadActivity();
    return () => { requestId.current++; };
  }, [loadActivity]);

  const visibleRows = filter === 'all'
    ? rows
    : rows.filter(row => row.entity_type === FILTERS.find(item => item.id === filter)?.entityType);
  const uniqueUsers = new Set(rows.map(row => row.actor_user_id)).size;
  const people = new Map<string, { id: string; name: string; active: boolean; total: number; last: string; counts: Record<string, number> }>();
  members.filter(member => member.user_id).forEach(member => people.set(member.user_id, {
    id: member.user_id, name: member.full_name, active: member.active, total: 0, last: '', counts: {},
  }));
  rows.forEach(row => {
    const person = people.get(row.actor_user_id) || {
      id: row.actor_user_id, name: row.actor_name, active: false, total: 0, last: '', counts: {},
    };
    person.total++;
    person.counts[row.event_type] = (person.counts[row.event_type] || 0) + 1;
    if (row.created_at > person.last) person.last = row.created_at;
    people.set(person.id, person);
  });
  const ranking = [...people.values()].sort((first, second) => second.total - first.total || first.name.localeCompare(second.name));
  const totals = METRICS.map(metric => ({ ...metric, count: rows.filter(row => row.event_type === metric.key).length }));
  const today = startOfDay(new Date());
  const firstDay = period === 'all'
    ? (rows.length ? startOfDay(new Date(rows[rows.length - 1].created_at)) : today)
    : subDays(today, Number(period) - 1);
  const dayCounts = new Map<string, number>();
  rows.forEach(row => {
    const day = format(new Date(row.created_at), 'yyyy-MM-dd');
    dayCounts.set(day, (dayCounts.get(day) || 0) + 1);
  });
  const daily = eachDayOfInterval({ start: firstDay > today ? today : firstDay, end: today }).map(day => ({
    day: format(day, 'dd/MM/yyyy'), total: dayCounts.get(format(day, 'yyyy-MM-dd')) || 0,
  }));
  const maxTotal = Math.max(1, ...totals.map(item => item.count));

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold text-slate-100">Seguimiento de actividad</h3>
          <p className="mt-1 text-sm text-slate-500">Actividad del club · Privado</p>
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

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex gap-1" role="tablist" aria-label="Vista de seguimiento">
          {[{ id: 'summary', label: 'Resumen', icon: LayoutDashboard }, { id: 'events', label: 'Eventing', icon: List }].map(tab => (
            <button key={tab.id} type="button" role="tab" aria-selected={view === tab.id} onClick={() => setView(tab.id)}
              className={cn('flex items-center gap-2 rounded-md px-3 py-2 text-sm font-bold', view === tab.id ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-400 hover:text-white')}>
              <tab.icon size={16} />{tab.label}
            </button>
          ))}
        </div>
        <select aria-label="Periodo de actividad" value={period} onChange={event => setPeriod(event.target.value)}
          className="max-w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200">
          <option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option>
          <option value="90">Últimos 90 días</option><option value="all">Todo el historial</option>
        </select>
      </div>

      <div className="grid grid-cols-2 gap-4 border-b border-slate-800 pb-4 sm:grid-cols-4">
        <div>
          <p className="text-xs font-bold uppercase text-slate-500">Acciones registradas</p>
          <p className="mt-1 text-2xl font-black text-slate-100">{rows.length}</p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase text-slate-500">Personas activas</p>
          <p className="mt-1 text-2xl font-black text-slate-100">{uniqueUsers}</p>
        </div>
        <div><p className="text-xs font-bold uppercase text-slate-500">Altas de jugadores</p><p className="mt-1 text-2xl font-black text-emerald-300">{totals[0].count}</p></div>
        <div><p className="text-xs font-bold uppercase text-slate-500">Sin actividad registrada</p><p className="mt-1 text-2xl font-black text-amber-300">{ranking.filter(person => person.active && !person.total).length}</p></div>
      </div>

      {view === 'events' && (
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
      )}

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
      ) : view === 'summary' ? (
        <div className="min-w-0 space-y-8">
          <section className="min-w-0 space-y-4">
            <h4 className="text-sm font-bold text-slate-200">Evolución diaria</h4>
            <div className="h-56 w-full min-w-0" role="img" aria-label={`${rows.length} acciones en ${daily.length} días`}>
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={daily} margin={{ top: 8, right: 8, bottom: 0, left: -24 }}>
                  <CartesianGrid stroke="#1e293b" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={value => value.slice(0, 5)} minTickGap={30} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: '#020617', border: '1px solid #334155', borderRadius: 6, color: '#e2e8f0' }} cursor={{ fill: '#ffffff08' }} />
                  <Bar dataKey="total" name="Acciones" fill="#38bdf8" radius={[3, 3, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
          <section className="space-y-4 border-t border-slate-800 pt-5">
            <h4 className="text-sm font-bold text-slate-200">Reparto de acciones</h4>
            {totals.map(item => <div key={item.key} className="space-y-2">
              <div className="flex justify-between gap-3 text-xs"><span className="text-slate-400">{item.label}</span><span className="font-bold text-white">{item.count}</span></div>
              <div className="h-2 overflow-hidden rounded-sm bg-slate-800"><div className="h-full" style={{ width: `${item.count / maxTotal * 100}%`, background: item.color }} /></div>
            </div>)}
          </section>
          <section className="space-y-4 border-t border-slate-800 pt-5">
            <h4 className="text-sm font-bold text-slate-200">Actividad por persona</h4>
            <div className="flex flex-wrap gap-x-4 gap-y-2">{METRICS.map(metric => <span key={metric.key} className="inline-flex items-center gap-2 text-xs text-slate-400"><span className="h-2 w-2" style={{ background: metric.color }} />{metric.label}</span>)}</div>
            {ranking.length === 0 && <p className="text-sm text-slate-500">Sin usuarios ni actividad registrada.</p>}
            {ranking.map(person => <div key={person.id} className="space-y-2 border-b border-slate-800/60 pb-4">
              <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="min-w-0 break-words font-bold text-slate-200">{person.name}</span><span className={person.total ? 'text-slate-300' : 'text-amber-300'}>{person.total ? `${person.total} acciones` : 'Sin actividad registrada'}</span></div>
              <div className="flex h-3 overflow-hidden rounded-sm bg-slate-800" role="img" aria-label={METRICS.map(metric => `${metric.label}: ${person.counts[metric.key] || 0}`).join(', ')}>
                {METRICS.map(metric => <div key={metric.key} title={`${metric.label}: ${person.counts[metric.key] || 0}`} style={{ width: `${(person.counts[metric.key] || 0) / Math.max(1, ranking[0]?.total || 0) * 100}%`, background: metric.color }} />)}
              </div>
              {person.last && <p className="text-xs text-slate-500">Última actividad: {new Date(person.last).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
            </div>)}
          </section>
        </div>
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
