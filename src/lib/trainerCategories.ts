import type { Profile } from '../types';

export const TRAINER_CATEGORIES = [
  ['SENIOR', 'Senior'],
  ['JUVENIL', 'Juvenil'],
  ['CADETE', 'Cadete'],
  ['INFANTIL', 'Infantil'],
  ['ALEVÍN', 'Alevín'],
  ['BENJAMÍN', 'Benjamín'],
  ['PRE-BENJAMÍN', 'Pre-Benjamín'],
  ['MINIS', 'Minis'],
] as const;

export function getTrainerCategories(profile?: Pick<Profile, 'category_id' | 'category_ids'> | null): string[] {
  // An explicitly empty list revokes access; only old profiles use the legacy field.
  const categories = profile?.category_ids ?? (profile?.category_id ? [profile.category_id] : []);
  return categories.map(category => category === 'DEBUTANTE' ? 'MINIS' : category);
}
