import { cn } from '../lib/utils';
import { TRAINER_CATEGORIES } from '../lib/trainerCategories';

export function TrainerCategorySelector({ value, onChange, disabled = false }: {
  value: string[];
  onChange: (categories: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Categorías que gestiona</legend>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {TRAINER_CATEGORIES.map(([id, label]) => (
          <label key={id} className={cn(
            'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm cursor-pointer transition-colors',
            value.includes(id) ? 'bg-amber-500/10 border-amber-500/40 text-amber-300' : 'bg-slate-800 border-slate-700 text-slate-300',
            disabled && 'opacity-50 cursor-wait',
          )}>
            <input type="checkbox" checked={value.includes(id)}
              onChange={event => onChange(event.target.checked ? [...value, id] : value.filter(category => category !== id))}
              className="h-4 w-4 accent-amber-500 shrink-0" />
            {label}
          </label>
        ))}
      </div>
      <p className="text-xs text-slate-400">
        {value.length ? 'Solo verá jugadores e informes de las categorías marcadas, con permisos de entrenador.' : 'Sin categorías marcadas, no verá jugadores ni informes.'}
      </p>
    </fieldset>
  );
}
