export function InlineConfirmation({ message, onConfirm, onCancel, disabled }: {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3">
      <p role="status" className="text-xs leading-relaxed text-amber-200">{message}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={disabled} onClick={onConfirm}
          className="rounded-lg bg-amber-400 px-3 py-2 text-xs font-black text-slate-950 hover:bg-amber-300 disabled:opacity-50">
          Confirmar cambio
        </button>
        <button type="button" disabled={disabled} onClick={onCancel}
          className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-50">
          Cancelar
        </button>
      </div>
    </div>
  );
}
