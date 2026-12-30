import type React from 'react';
import { X, Calendar, Trophy, MapPin, Tag } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useState } from 'react';
import type { Match } from '../types';
import { ClubCombo } from './ClubCombo';
import { formatClubName, resolveCatalogClubName } from '../lib/clubNames';

export type MatchFormData = Pick<Match, 'date' | 'home_team' | 'away_team' | 'competition' | 'venue' | 'score'>;

interface NewMatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: MatchFormData) => Promise<void>;
  clubs?: string[];
  match?: Match;
}

export function NewMatchModal({ isOpen, onClose, onSave, clubs = [], match }: NewMatchModalProps) {
  const today = new Date().toISOString().split('T')[0];

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [formData, setFormData] = useState({
    date: match?.date.slice(0, 10) || today,
    home_team: match?.home_team || '',
    away_team: match?.away_team || '',
    category: '',
    competition: match?.competition || '',
    venue: match?.venue || '',
    score: match?.score || '',
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!formData.home_team.trim() || !formData.away_team.trim() || !formData.competition.trim()) {
      setError('Completa los equipos y la competición.');
      return;
    }
    setIsSaving(true);
    setError('');
    try {
      await onSave({
        date: match && formData.date === match.date.slice(0, 10) ? match.date : new Date(formData.date).toISOString(),
        home_team: resolveCatalogClubName(formData.home_team, clubs) || formatClubName(formData.home_team),
        away_team: resolveCatalogClubName(formData.away_team, clubs) || formatClubName(formData.away_team),
        competition: formData.competition.trim(),
        venue: formData.venue.trim(),
        score: formData.score.trim(),
      });
      onClose();
    } catch (error) {
      console.error('Error guardando partido:', error);
      setError(error instanceof Error ? error.message : 'No se pudo guardar el partido. Inténtalo de nuevo.');
    } finally {
      setIsSaving(false);
    }
  };
  const close = () => { if (!isSaving) onClose(); };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={close}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="match-form-title"
            className="relative bg-slate-900 border border-slate-700 rounded-3xl p-6 w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="bg-emerald-900/30 p-2.5 rounded-xl border border-emerald-700/40">
                  <Trophy size={20} className="text-emerald-400" />
                </div>
                <div>
                  <h2 id="match-form-title" className="text-xl font-black text-slate-100">{match ? 'Editar Partido' : 'Nuevo Partido'}</h2>
                  <p className="text-xs text-slate-500 font-medium">{match ? 'Actualiza los datos del encuentro' : 'Registra un encuentro observado'}</p>
                </div>
              </div>
              <button
                onClick={close}
                disabled={isSaving}
                aria-label="Cerrar formulario"
                className="text-slate-500 hover:text-slate-300 bg-slate-800 hover:bg-slate-700 p-2 rounded-xl transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <fieldset disabled={isSaving} className="space-y-4 disabled:opacity-60">
              {/* Fecha */}
              <div>
                <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Fecha
                </label>
                <div className="relative">
                  <Calendar size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="date"
                    name="date"
                    value={formData.date}
                    onChange={handleChange}
                    required
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              {/* Equipos */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-1.5">
                    Equipo Local
                  </label>
                  <ClubCombo
                    label="Equipo local"
                    value={formData.home_team}
                    onChange={val => setFormData(prev => ({ ...prev, home_team: val }))}
                    clubs={clubs}
                    placeholder="Buscar equipo…"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-1.5">
                    Equipo Visitante
                  </label>
                  <ClubCombo
                    label="Equipo visitante"
                    value={formData.away_team}
                    onChange={val => setFormData(prev => ({ ...prev, away_team: val }))}
                    clubs={clubs}
                    placeholder="Buscar equipo…"
                  />
                </div>
              </div>

              {/* Categoria */}
              {!match && <div>
                <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Categoria
                </label>
                <div className="relative">
                  <Tag size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                  <select
                    name="category"
                    value={formData.category}
                    onChange={handleChange}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 transition-colors appearance-none"
                  >
                    <option value="">Selecciona categoría</option>
                    <option value="Prebenjamin">Prebenjamín</option>
                    <option value="Benjamin">Benjamín</option>
                    <option value="Alevin">Alevín</option>
                    <option value="Infantil">Infantil</option>
                    <option value="Cadete">Cadete</option>
                    <option value="Juvenil">Juvenil</option>
                    <option value="Sub-23">Sub-23</option>
                    <option value="Senior">Sénior</option>
                    <option value="Femenino">Femenino</option>
                    <option value="Futsal">Fútsal</option>
                    <option value="Otro">Otro</option>
                  </select>
                </div>
              </div>}

              {/* Resultado */}
              <div>
                <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Resultado <span className="text-slate-600 font-normal">(opcional)</span>
                </label>
                <input
                  type="text"
                  name="score"
                  value={formData.score}
                  onChange={handleChange}
                  placeholder="Ej: 2-1"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              {/* Competicion */}
              <div>
                <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Competicion
                </label>
                <input
                  type="text"
                  name="competition"
                  value={formData.competition}
                  onChange={handleChange}
                  required
                  placeholder="Ej: Preferente Futsal Juvenil, 1ª Futgal Vigo..."
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              {/* Estadio */}
              <div>
                <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-1.5">
                  Estadio / Campo <span className="text-slate-600 font-normal">(opcional)</span>
                </label>
                <div className="relative">
                  <MapPin size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    name="venue"
                    value={formData.venue}
                    onChange={handleChange}
                    placeholder="Ej: Campo Municipal Norte"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              {/* Botones */}
              {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={close}
                  className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 py-3 rounded-xl font-bold text-sm transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-3 rounded-xl font-black text-sm transition-all active:scale-95 shadow-lg shadow-emerald-900/30"
                >
                  {isSaving ? 'Guardando…' : match ? 'Guardar Cambios' : 'Guardar Partido'}
                </button>
              </div>
              </fieldset>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
