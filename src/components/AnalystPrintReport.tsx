import { FootballPitch } from './FootballPitch';
import type { Match } from '../types';
import { GAME_PHASES, TACTICAL_POSITION_LEGEND } from '../lib/matchAnalysis';
import type { TacticalBoard, TeamAnalysis, TeamSide } from '../lib/matchAnalysis';
import './analystPrint.css';

function PrintPitch({ title, board }: { title: string; board: TacticalBoard }) {
  const namedPlayers = board.players.filter(player => player.label.length > 4);
  return (
    <section className="analyst-print-board">
      <h3>{title} <strong>{board.formation}</strong></h3>
      <div className="analyst-print-pitch">
        <FootballPitch />
        {board.players.map(player => (
          <div key={player.id} className={`analyst-print-token${player.important ? ' is-important' : ''}`}
            style={{ left: `${player.x}%`, top: `${player.y}%` }}>
            {player.label.length > 4 ? '●' : player.label || '—'}
          </div>
        ))}
      </div>
      {namedPlayers.length > 0 && <p className="analyst-print-names">
        {namedPlayers.map(player => `${player.important ? '★ ' : ''}${player.label}`).join(' · ')}
      </p>}
    </section>
  );
}

export function AnalystPrintReport({ match, side, team, logo, dirty }: {
  match: Match;
  side: TeamSide;
  team: TeamAnalysis;
  logo?: string;
  dirty: boolean;
}) {
  const name = side === 'home' ? match.home_team : match.away_team;
  return (
    <>
      <header className="analyst-print-header">
        <div className="analyst-print-brand">AS<br />PRO SCOUT</div>
        <div className="analyst-print-heading">
          <p>INFORME TÁCTICO · {team.format === 'F11' ? 'FÚTBOL 11' : 'FÚTBOL 8'} · {side === 'home' ? 'LOCAL' : 'VISITANTE'}</p>
          <h1>{name}</h1>
          <span>{match.competition} · {new Date(match.date).toLocaleDateString('es-ES', { timeZone: 'UTC' })}</span>
        </div>
        {logo && <img className="analyst-print-logo" src={logo} alt={`Escudo de ${name}`} />}
      </header>
      <div className="analyst-print-match">
        <span>{match.home_team} <b>{match.score || 'VS'}</b> {match.away_team}</span>
        {match.venue && <span>{match.venue}</span>}
      </div>
      {dirty && <p className="analyst-print-draft">BORRADOR · Cambios pendientes de guardar en Supabase</p>}
      <div className="analyst-print-boards">
        <PrintPitch title="Sistema base" board={team.base} />
        <PrintPitch title="Recurso / variante" board={team.variant} />
      </div>
      <p className="analyst-print-key">● Amarillo: jugador importante · {TACTICAL_POSITION_LEGEND}</p>
      <div className="analyst-print-notes">
        {GAME_PHASES.map((phase, index) => (
          <section key={phase.id} className={`analyst-print-note${phase.id === 'observations' ? ' observations' : ''}`}>
            <h3><span>{String(index + 1).padStart(2, '0')}</span> {phase.label}</h3>
            <p>{team.notes[phase.id].trim() || 'Sin anotaciones.'}</p>
          </section>
        ))}
      </div>
      <footer className="analyst-print-footer"><span>AS PRO SCOUT · Uso interno del cuerpo técnico</span><span>Equipo analizado: {name} · 1 / 1</span></footer>
    </>
  );
}
