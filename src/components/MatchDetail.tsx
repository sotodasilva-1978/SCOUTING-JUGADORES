import { ArrowLeft, Users, FileText, Video as VideoIcon, Plus, ChevronRight, UserPlus, UserMinus, Link, Sparkles, Pencil, Trash2, Trophy, MapPin, ClipboardList } from 'lucide-react';
import { Match, Player, Report, Video } from '../types';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useEffect, useState } from 'react';
import { cn } from '../lib/utils';
import { TeamCrest, useClubLogos } from './TeamCrest';
import { MatchAnalyst } from './MatchAnalyst';
import type { MatchAnalysis } from '../lib/matchAnalysis';

interface MatchDetailProps {
  match: Match;
  players: Player[];
  reports: Report[];
  videos: Video[];
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  onSaveAnalysis: (analysis: MatchAnalysis) => Promise<void>;
  onAnalysisDirtyChange?: (dirty: boolean) => void;
  canPrint?: boolean;
  onAddPlayer: () => void;
  onLinkPlayer: () => void;
  onUnlinkPlayer: (playerId: string) => void;
  onCreateReport: (playerId: string, mode: 'RAPID' | 'COMPLETE') => void;
  onAddVideo: (video: Partial<Video>) => void;
  onSelectPlayer: (player: Player) => void;
}

export function MatchDetail({ 
  match, 
  players, 
  reports, 
  videos, 
  onBack, 
  onEdit,
  onDelete,
  onSaveAnalysis,
  onAnalysisDirtyChange,
  canPrint = false,
  onAddPlayer, 
  onLinkPlayer,
  onUnlinkPlayer,
  onCreateReport, 
  onAddVideo,
  onSelectPlayer 
}: MatchDetailProps) {
  const [activeTab, setActiveTab] = useState('jugadores');
  const { logoFor, logoError } = useClubLogos();
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [analysisDirty, setAnalysisDirty] = useState(false);
  useEffect(() => {
    onAnalysisDirtyChange?.(analysisDirty);
    return () => onAnalysisDirtyChange?.(false);
  }, [analysisDirty, onAnalysisDirtyChange]);

  const handleDelete = async () => {
    if (isDeleting || !window.confirm(
      `¿Borrar el partido ${match.home_team} - ${match.away_team}?\n\nLos jugadores, informes y vídeos se conservarán. Los informes y vídeos dejarán de estar vinculados a este partido.\n\nEsta acción no se puede deshacer.`
    )) return;
    setIsDeleting(true);
    setDeleteError('');
    try {
      await onDelete();
    } catch (error) {
      console.error('Error borrando partido:', error);
      setDeleteError(error instanceof Error ? error.message : 'No se pudo borrar el partido. Inténtalo de nuevo.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button 
          onClick={() => {
            if (!analysisDirty || window.confirm('Hay cambios sin guardar en Analista. ¿Salir y descartarlos?')) {
              onAnalysisDirtyChange?.(false);
              onBack();
            }
          }}
          disabled={isDeleting}
          className="flex items-center gap-2 p-3 bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 hover:text-white transition-all shrink-0 disabled:opacity-50"
        >
          <ArrowLeft size={20} />
          <span className="text-xs font-bold">Volver</span>
        </button>
        <div className="flex items-center gap-2">
          <button onClick={onEdit} disabled={isDeleting} className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 sm:px-4 py-3 text-xs font-black text-slate-200 hover:bg-slate-700 transition-colors disabled:opacity-50">
            <Pencil size={16} /> Editar
          </button>
          <button onClick={handleDelete} disabled={isDeleting} className="flex items-center gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 sm:px-4 py-3 text-xs font-black text-red-400 hover:bg-red-500/20 transition-colors disabled:opacity-50">
            <Trash2 size={16} /> {isDeleting ? 'Borrando…' : 'Borrar'}
          </button>
        </div>
      </div>
      {deleteError && <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-400">{deleteError}</p>}

      <section aria-label="Marcador del partido" className="overflow-hidden rounded-3xl border border-slate-700/60 bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 shadow-2xl">
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b border-white/5 bg-black/20 px-4 py-3 text-center">
          <span className="flex items-center gap-2 text-[10px] sm:text-xs font-black uppercase tracking-widest text-emerald-400">
            <Trophy size={14} className="shrink-0" /> {match.competition}
          </span>
          <span className="text-[10px] sm:text-xs font-bold text-slate-400">
            {format(new Date(match.date), "PPP", { locale: es })}
          </span>
        </div>
        <h1 className="sr-only">{match.home_team} {match.score || 'contra'} {match.away_team}</h1>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-5 px-3 sm:px-8 py-7 sm:py-10">
          <div className="flex min-w-0 flex-col sm:flex-row items-center justify-end gap-3 sm:gap-4 text-center sm:text-right">
            <div className="min-w-0 order-2 sm:order-1">
              <p className="mb-1 text-[9px] sm:text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Local</p>
              <p className="text-sm sm:text-xl lg:text-2xl font-black uppercase leading-tight text-white break-words">{match.home_team}</p>
            </div>
            <div className="order-1 sm:order-2"><TeamCrest name={match.home_team} logo={logoFor(match.home_team)} /></div>
          </div>
          <div className="min-w-[72px] sm:min-w-[120px] rounded-2xl border border-emerald-400/20 bg-slate-950/80 px-3 sm:px-6 py-4 sm:py-5 text-center shadow-lg shadow-emerald-950/30">
            <p className="text-2xl sm:text-4xl lg:text-5xl font-black tabular-nums tracking-tight text-emerald-400">{match.score || 'VS'}</p>
            <p className="mt-2 text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-slate-500">{match.score ? 'Resultado' : 'Sin resultado'}</p>
          </div>
          <div className="flex min-w-0 flex-col sm:flex-row items-center justify-start gap-3 sm:gap-4 text-center sm:text-left">
            <TeamCrest name={match.away_team} logo={logoFor(match.away_team)} />
            <div className="min-w-0">
              <p className="mb-1 text-[9px] sm:text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Visitante</p>
              <p className="text-sm sm:text-xl lg:text-2xl font-black uppercase leading-tight text-white break-words">{match.away_team}</p>
            </div>
          </div>
        </div>
        {match.venue && <p className="flex items-center justify-center gap-2 border-t border-white/5 px-4 py-3 text-xs text-slate-400"><MapPin size={14} className="shrink-0" />{match.venue}</p>}
      </section>
      {logoError && <p role="status" className="text-xs text-amber-400">No se pudieron cargar los escudos de los clubes.</p>}

      {/* Stats Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-slate-900/50 border border-slate-800 p-4 rounded-2xl">
          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Observados</p>
          <p className="text-2xl font-black text-emerald-500">{players.length}</p>
        </div>
        <div className="bg-slate-900/50 border border-slate-800 p-4 rounded-2xl">
          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Informes</p>
          <p className="text-2xl font-black text-blue-500">{reports.length}</p>
        </div>
        <div className="bg-slate-900/50 border border-slate-800 p-4 rounded-2xl">
          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Vídeos</p>
          <p className="text-2xl font-black text-purple-500">{videos.length}</p>
        </div>
        <div className="bg-slate-900/50 border border-slate-800 p-4 rounded-2xl">
          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Sede</p>
          <p className="text-sm font-bold text-slate-100 truncate">{match.venue || 'No especificada'}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 bg-slate-900/50 p-1 rounded-2xl w-fit max-w-full border border-slate-800">
        {[
          { id: 'jugadores', label: 'Jugadores', icon: Users },
          { id: 'informes', label: 'Informes', icon: FileText },
          { id: 'multimedia', label: 'Multimedia', icon: VideoIcon },
          { id: 'analista', label: 'Analista', icon: ClipboardList }
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all",
              activeTab === tab.id 
                ? "bg-slate-800 text-emerald-500 shadow-inner" 
                : "text-slate-500 hover:text-slate-300"
            )}
          >
            <tab.icon size={16} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="min-h-[400px]">
        <div hidden={activeTab !== 'analista'}>
          <MatchAnalyst key={match.id} match={match} visible={activeTab === 'analista'} logoFor={logoFor}
            onSave={onSaveAnalysis} onDirtyChange={setAnalysisDirty} canPrint={canPrint} />
        </div>
        {activeTab === 'jugadores' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="font-black text-slate-100 flex items-center gap-2">
                <Users size={18} className="text-emerald-500" />
                Jugadores Observados
              </h3>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={onLinkPlayer}
                  title="Vincular jugadores de la base de datos"
                  className="flex items-center gap-1.5 text-xs font-black text-emerald-500 hover:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 rounded-xl transition-all border border-emerald-500/20"
                >
                  <Link size={13} />
                  De la BD
                </button>
                <button
                  onClick={onAddPlayer}
                  title="Añadir jugador visto en el partido"
                  className="flex items-center gap-1.5 text-xs font-black text-amber-400 hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 rounded-xl transition-all border border-amber-500/20"
                >
                  <Sparkles size={13} />
                  Nuevo visto
                </button>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {players.map(player => (
                <div 
                  key={player.id}
                  onClick={() => onSelectPlayer(player)}
                  className="group bg-slate-900/50 border border-slate-800 rounded-3xl p-5 hover:border-emerald-500/30 transition-all cursor-pointer flex items-center gap-4"
                >
                  <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center font-black text-emerald-500 text-lg">
                    {player.full_name[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-slate-100 truncate group-hover:text-emerald-500 transition-colors">{player.full_name}</h4>
                    <p className="text-xs text-slate-500">{player.main_position} • {player.club_name}</p>
                  </div>
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      onCreateReport(player.id, 'RAPID');
                    }}
                    className="p-2 text-slate-400 hover:text-emerald-500 bg-slate-950 border border-slate-800 rounded-xl transition-all"
                    title="Crear informe"
                  >
                    <FileText size={18} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onUnlinkPlayer(player.id);
                    }}
                    className="p-2 text-slate-600 hover:text-red-500 bg-slate-950 border border-slate-800 rounded-xl transition-all"
                    title="Desvincular jugador"
                  >
                    <UserMinus size={18} />
                  </button>
                  <ChevronRight size={20} className="text-slate-700 group-hover:text-emerald-500 group-hover:translate-x-1 transition-all" />
                </div>
              ))}
              {players.length === 0 && (
                <div className="col-span-full py-12 text-center bg-slate-900/30 border-2 border-dashed border-slate-800 rounded-3xl">
                  <UserPlus size={48} className="mx-auto text-slate-800 mb-4" />
                  <p className="text-slate-500 font-bold">No hay jugadores vinculados a este partido</p>
                  <button onClick={onLinkPlayer} className="mt-4 text-emerald-500 font-black text-xs hover:underline">Vincular primer jugador</button>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'informes' && (
          <div className="space-y-6">
             <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="font-black text-slate-100 flex items-center gap-2">
                <FileText size={18} className="text-blue-500" />
                Informes del Encuentro
              </h3>
              <button 
                onClick={() => onCreateReport('', 'RAPID')}
                className="flex items-center gap-2 text-xs font-black text-blue-500 hover:text-blue-400 transition-colors"
              >
                <Plus size={16} />
                Nuevo Informe
              </button>
            </div>
            <div className="space-y-4">
              {reports.map(report => (
                <div key={report.id} className="bg-slate-900/50 border border-slate-800 rounded-3xl p-5 flex items-center gap-4 sm:gap-6">
                   <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center font-black text-blue-500 text-xl shrink-0">
                      {report.match_rating}
                   </div>
                   <div className="flex-1 min-w-0">
                      <p className="font-bold text-slate-100 truncate">{players.find(p => p.id === report.player_id)?.full_name || 'Jugador'}</p>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-1">{report.recommendation} • {report.technical_comment}</p>
                   </div>
                   <div className="text-right shrink-0">
                      <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-1">Fecha</p>
                      <p className="text-xs font-bold text-slate-400 font-mono">{format(new Date(report.report_date), "dd/MM/yyyy")}</p>
                   </div>
                </div>
              ))}
              {reports.length === 0 && (
                <div className="py-12 text-center bg-slate-900/30 border-2 border-dashed border-slate-800 rounded-3xl">
                  <FileText size={48} className="mx-auto text-slate-800 mb-4" />
                  <p className="text-slate-500 font-bold">No se han redactado informes aún</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'multimedia' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="font-black text-slate-100 flex items-center gap-2">
                <VideoIcon size={18} className="text-purple-500" />
                Colección de Vídeos
              </h3>
              <button 
                onClick={() => onAddVideo({ url: 'https://youtube.com', title: 'Nuevo Vídeo' })}
                className="flex items-center gap-2 text-xs font-black text-purple-500 hover:text-purple-400 transition-colors"
              >
                <Plus size={16} />
                Vincular Vídeo
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {videos.map(video => (
                <div key={video.id} className="bg-slate-900/50 border border-slate-800 rounded-3xl overflow-hidden group">
                  <div className="aspect-video bg-slate-950 flex items-center justify-center relative">
                    <VideoIcon size={32} className="text-slate-800 group-hover:text-purple-500/30 transition-colors" />
                    <button className="absolute inset-0 flex items-center justify-center bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-all">
                       <span className="bg-white/10 backdrop-blur-md px-4 py-2 rounded-xl text-xs font-black border border-white/20">Reproducir</span>
                    </button>
                  </div>
                  <div className="p-4">
                    <h4 className="font-bold text-slate-200 line-clamp-1">{video.title}</h4>
                    <p className="text-[10px] text-slate-500 mt-2 font-black uppercase tracking-widest">{video.platform}</p>
                  </div>
                </div>
              ))}
              {videos.length === 0 && (
                <div className="col-span-full py-12 text-center bg-slate-900/30 border-2 border-dashed border-slate-800 rounded-3xl">
                  <VideoIcon size={48} className="mx-auto text-slate-800 mb-4" />
                  <p className="text-slate-500 font-bold">Sin multimedia asociada</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
