import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { RotateCcw, Star } from 'lucide-react';
import { FootballPitch } from './FootballPitch';
import { InlineConfirmation } from './InlineConfirmation';
import { cn } from '../lib/utils';
import { clampPitchPosition, createTacticalBoard, TACTICAL_FORMATIONS, TACTICAL_POSITION_LEGEND } from '../lib/matchAnalysis';
import type { FootballFormat, TacticalBoard } from '../lib/matchAnalysis';

export function TacticalPitch({ title, board, format, disabled, onChange }: {
  title: string;
  board: TacticalBoard;
  format: FootballFormat;
  disabled: boolean;
  onChange: (board: TacticalBoard) => void;
}) {
  const pitch = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; pointer: number; startX: number; startY: number; x: number; y: number; moved: boolean } | null>(null);
  const lastTap = useRef<{ id: string; time: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ formation: string; reset: boolean } | null>(null);
  useEffect(() => { setPending(null); }, [format, board.formation, disabled]);
  const selected = board.players.find(player => player.id === selectedId);
  const updatePlayer = (id: string, changes: Partial<TacticalBoard['players'][number]>) =>
    onChange({ ...board, players: board.players.map(player => player.id === id ? { ...player, ...changes } : player) });

  const endDrag = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    if (!cancelled && !current.moved) {
      const now = Date.now();
      if (lastTap.current?.id === current.id && now - lastTap.current.time < 400) {
        const player = board.players.find(item => item.id === current.id);
        if (player) updatePlayer(player.id, { important: !player.important });
        lastTap.current = null;
      } else lastTap.current = { id: current.id, time: now };
    } else lastTap.current = null;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <section aria-label={title} className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900/60 p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-black text-sm text-white">{title}</h4>
        <label className="flex items-center gap-2 text-xs text-slate-400">
          Sistema
          <select
            aria-label={`Sistema ${title}`}
            value={pending?.formation ?? board.formation}
            disabled={disabled}
            onChange={event => {
              const formation = event.target.value;
              setPending(formation === board.formation ? null : { formation, reset: false });
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-white disabled:opacity-50"
          >
            {TACTICAL_FORMATIONS[format].map(formation => <option key={formation}>{formation}</option>)}
          </select>
        </label>
      </div>
      {pending && <InlineConfirmation
        message={`${pending.reset ? '¿Restablecer' : '¿Cambiar a'} ${pending.formation}? Se reiniciarán las posiciones, los nombres y los destacados de este campograma.`}
        disabled={disabled}
        onCancel={() => setPending(null)}
        onConfirm={() => {
          onChange(createTacticalBoard(format, pending.formation));
          setSelectedId(null);
          lastTap.current = null;
          setPending(null);
        }}
      />}
      <div ref={pitch} className="relative mx-auto w-full max-w-[380px] aspect-[68/100] overflow-hidden rounded-xl border border-emerald-400/25 select-none">
        <FootballPitch />
        {board.players.map(player => (
          <button
            key={player.id}
            type="button"
            disabled={disabled}
            aria-label={`${title}: ${player.label || 'Jugador sin nombre'}`}
            aria-pressed={player.important}
            title="Arrastra para mover. Doble clic o doble toque para destacar. Flechas para ajustar."
            style={{ left: `${player.x}%`, top: `${player.y}%`, touchAction: 'none' }}
            className={cn(
              'absolute -translate-x-1/2 -translate-y-1/2 flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full border px-0.5 text-[8px] sm:text-[9px] font-black shadow-lg cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
              player.important ? 'border-yellow-100 bg-yellow-400 text-slate-950 shadow-yellow-400/40' : 'border-white bg-rose-500 text-white shadow-rose-500/30',
              selectedId === player.id && 'ring-2 ring-sky-300 ring-offset-2 ring-offset-emerald-950'
            )}
            onClick={() => setSelectedId(player.id)}
            onPointerDown={event => {
              if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
              setSelectedId(player.id);
              drag.current = { id: player.id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, x: player.x, y: player.y, moved: false };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              const current = drag.current;
              const rect = pitch.current?.getBoundingClientRect();
              if (!current || current.pointer !== event.pointerId || current.id !== player.id || !rect?.width || !rect.height) return;
              const dx = event.clientX - current.startX;
              const dy = event.clientY - current.startY;
              if (!current.moved && Math.hypot(dx, dy) < 5) return;
              current.moved = true;
              updatePlayer(player.id, clampPitchPosition(current.x + dx / rect.width * 100, current.y + dy / rect.height * 100));
            }}
            onPointerUp={event => endDrag(event)}
            onPointerCancel={event => endDrag(event, true)}
            onLostPointerCapture={() => { drag.current = null; }}
            onKeyDown={event => {
              const delta = event.shiftKey ? 5 : 1;
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
              event.preventDefault();
              updatePlayer(player.id, clampPitchPosition(
                player.x + (event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0),
                player.y + (event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0)
              ));
            }}
          >
            <span className="max-w-full truncate">{player.label || '—'}</span>
          </button>
        ))}
      </div>
      <button type="button" disabled={disabled}
        onClick={() => setPending({ formation: board.formation, reset: true })}
        className="flex items-center gap-2 text-xs font-bold text-emerald-400 hover:text-emerald-300 disabled:opacity-50">
        <RotateCcw size={13} /> Restablecer disposición
      </button>
      <p className="text-[11px] text-slate-400">Arrastra las fichas. Doble clic/toque: jugador importante en amarillo. Sin dorsales.</p>
      <details className="text-[11px] text-slate-400">
        <summary className="cursor-pointer">Leyenda de posiciones</summary>
        <p className="mt-2 leading-relaxed">{TACTICAL_POSITION_LEGEND}</p>
      </details>
      {selected ? (
        <div className="space-y-2">
          <label className="block text-xs text-slate-400">
            Nombre o posición de la ficha seleccionada
            <input
              aria-label={`Nombre de ficha ${title}`}
              value={selected.label}
              maxLength={60}
              disabled={disabled}
              onChange={event => updatePlayer(selected.id, { label: event.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>
          <button type="button" disabled={disabled} aria-pressed={selected.important}
            onClick={() => updatePlayer(selected.id, { important: !selected.important })}
            className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold', selected.important ? 'border-yellow-400/40 text-yellow-300' : 'border-slate-700 text-slate-300')}>
            <Star size={14} /> {selected.important ? 'Quitar destacado' : 'Destacar jugador'}
          </button>
        </div>
      ) : <p className="text-xs text-slate-500">Selecciona una ficha para cambiar su nombre o posición.</p>}
    </section>
  );
}
