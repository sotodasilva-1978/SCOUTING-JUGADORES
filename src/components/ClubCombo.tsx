import { ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { catalogClubNames, formatClubName, normalizeClubName, resolveCatalogClubName } from '../lib/clubNames';

interface Props {
  value: string;
  onChange: (value: string) => void;
  clubs: string[];
  placeholder?: string;
  label?: string;
}

export function ClubCombo({ value, onChange, clubs, placeholder = 'Buscar equipo...', label = 'Equipo' }: Props) {
  const names = catalogClubNames(clubs);
  const selected = resolveCatalogClubName(value, names) || value;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(selected);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (!open) setQuery(selected); }, [selected, open]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery(selected);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [selected]);

  const filtered = names.filter(name => normalizeClubName(name).includes(normalizeClubName(query)));
  const exactMatch = resolveCatalogClubName(query, names);
  const select = (name: string) => {
    onChange(name);
    setQuery(name);
    setOpen(false);
    inputRef.current?.setCustomValidity('');
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          aria-label={label}
          aria-expanded={open}
          value={query}
          required
          placeholder={placeholder}
          onFocus={() => { setQuery(''); setOpen(true); }}
          onChange={event => {
            setQuery(event.target.value);
            onChange('');
            event.target.setCustomValidity('Selecciona un equipo del catálogo o confirma que es nuevo/no listado.');
            setOpen(true);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') { setQuery(selected); setOpen(false); }
            if (event.key === 'Enter' && open) {
              event.preventDefault();
              if (exactMatch) select(exactMatch);
            }
          }}
          className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 pr-8 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-emerald-500 transition-colors"
        />
        <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
      </div>
      {open && (
        <div className="absolute z-50 top-full mt-1 left-0 right-0 bg-slate-800 border border-slate-700 rounded-xl shadow-2xl overflow-hidden max-h-48 flex flex-col">
          <div className="overflow-y-auto flex-1">
            {filtered.map(name => (
              <button key={name} type="button" onClick={() => select(name)} className="w-full text-left px-3 py-2 text-sm text-slate-200 hover:bg-slate-700 transition-colors">
                {name}
              </button>
            ))}
            {!filtered.length && <p className="px-3 py-2 text-xs text-slate-400">No hay equipos del catálogo que coincidan.</p>}
          </div>
          {query.trim() && !exactMatch && (
            <button type="button" onClick={() => select(formatClubName(query))} className="flex items-center gap-2 w-full px-3 py-2 text-sm text-emerald-400 hover:bg-slate-700 border-t border-slate-700 shrink-0">
              <Plus size={13} />
              <span>Equipo nuevo/no listado: <strong>{formatClubName(query)}</strong></span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
