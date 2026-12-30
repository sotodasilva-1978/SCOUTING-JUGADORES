import { useEffect, useMemo, useState } from 'react';
import { Shield } from 'lucide-react';
import { normalizeClubName } from '../lib/clubNames';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';
import { useStorageAsset } from './StorageImage';

export function useClubLogos() {
  const [clubs, setClubs] = useState<{ name: string; logo_url: string | null }[]>([]);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data, error } = await supabase.from('clubs').select('name, logo_url');
      if (error) throw error;
      if (!cancelled) setClubs(data || []);
    };
    load().catch(error => {
      if (cancelled) return;
      console.error('No se pudieron cargar los escudos:', error);
      setLogoError(true);
    });
    return () => { cancelled = true; };
  }, []);

  const logos = useMemo(() => {
    const result = new Map<string, string>();
    for (const club of clubs) {
      if (club.logo_url) result.set(normalizeClubName(club.name), club.logo_url);
    }
    return result;
  }, [clubs]);

  return { logoFor: (name: string) => logos.get(normalizeClubName(name)), logoError };
}

export function TeamCrest({ name, logo, compact = false }: {
  name: string;
  logo?: string | null;
  compact?: boolean;
}) {
  const resolved = useStorageAsset(logo);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  return (
    <div className={cn(
      'relative flex shrink-0 items-center justify-center border border-white/10 bg-white/5 shadow-lg',
      compact ? 'h-11 w-11 sm:h-14 sm:w-14 rounded-xl p-1.5 sm:p-2' : 'h-14 w-14 sm:h-20 sm:w-20 rounded-2xl p-2'
    )}>
      <Shield className={cn('text-slate-500', compact ? 'h-6 w-6 sm:h-8 sm:w-8' : 'h-8 w-8 sm:h-11 sm:w-11', resolved && loadedUrl === resolved && failedUrl !== resolved && 'invisible')} aria-hidden="true" />
      {resolved && failedUrl !== resolved && (
        <img
          src={resolved}
          alt={`Escudo de ${name}`}
          className={cn('absolute object-contain drop-shadow-lg', compact ? 'inset-1.5 h-[calc(100%-0.75rem)] w-[calc(100%-0.75rem)] sm:inset-2 sm:h-[calc(100%-1rem)] sm:w-[calc(100%-1rem)]' : 'inset-2 h-[calc(100%-1rem)] w-[calc(100%-1rem)]')}
          onLoad={() => setLoadedUrl(resolved)}
          onError={() => { console.warn(`No se pudo mostrar el escudo de ${name}`); setFailedUrl(resolved); }}
        />
      )}
    </div>
  );
}
