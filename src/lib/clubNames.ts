export const normalizeClubName = (value: string): string =>
  (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const formatClubName = (value: string): string =>
  value.trim().replace(/\s+/g, ' ').toLocaleUpperCase('es');

export function catalogClubNames(names: string[]): string[] {
  const unique = new Map<string, string>();
  for (const name of names) {
    const formatted = formatClubName(name);
    const key = normalizeClubName(formatted);
    if (key && !unique.has(key)) unique.set(key, formatted);
  }
  return [...unique.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

export function resolveCatalogClubName(value: string, names: string[]): string | null {
  const key = normalizeClubName(value);
  return names.find(name => normalizeClubName(name) === key) ?? null;
}
