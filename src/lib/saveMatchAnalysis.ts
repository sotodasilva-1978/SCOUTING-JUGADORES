import type { SupabaseClient } from '@supabase/supabase-js';
import type { Match } from '../types';
import { readMatchAnalysis } from './matchAnalysis';
import type { MatchAnalysis } from './matchAnalysis';

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => sameJson(value, b[index]));
  }
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key =>
      Object.prototype.hasOwnProperty.call(b, key) && sameJson(Reflect.get(a, key), Reflect.get(b, key)));
  }
  return false;
}

export async function saveMatchAnalysis(client: SupabaseClient, matchId: string, analysis: MatchAnalysis): Promise<Match> {
  const validated = readMatchAnalysis(analysis);
  const { data, error } = await client.from('matches')
    .update({ tactical_analysis: validated }).eq('id', matchId).select().single();
  if (error) {
    if (error.code === 'PGRST204' || error.code === '42703') {
      throw new Error('Falta habilitar el análisis táctico en Supabase. Ejecuta el SQL de match_analysis_migration.sql y vuelve a guardar. Los cambios siguen en pantalla.');
    }
    throw new Error('No se pudo guardar el análisis: ' + error.message + '. Los cambios siguen en pantalla.');
  }
  const { data: persisted, error: readError } = await client.from('matches')
    .select('tactical_analysis').eq('id', matchId).single();
  if (readError) throw new Error('El servidor aceptó el guardado, pero no se pudo verificar su lectura: ' + readError.message + '. Conserva los cambios y reintenta.');
  if (!sameJson(persisted?.tactical_analysis, validated)) {
    throw new Error('El análisis leído de Supabase no coincide con el enviado. Puede haber una edición simultánea. Conserva tus cambios y comprueba el partido antes de reintentar.');
  }
  return data as Match;
}
