import { useEffect, useState } from 'react';
import type { ImgHTMLAttributes } from 'react';
import { supabase } from '../lib/supabase';
import { parseStorageReference } from '../lib/storageRefs';

export function useStorageAsset(source?: string | null): string | undefined {
  const [resolved, setResolved] = useState<{ source: string; url: string } | null>(null);

  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    const controller = new AbortController();
    const load = async () => {
      const reference = parseStorageReference(source, import.meta.env.VITE_SUPABASE_URL);
      if (!reference) {
        if (!cancelled) setResolved({ source, url: source });
        return;
      }
      const { data, error } = await supabase.storage.from(reference.bucket).download(reference.path, {}, {
        cache: 'no-store', signal: controller.signal,
      });
      if (error || !data) throw error || new Error('No se pudo descargar la imagen.');
      if (cancelled) return;
      objectUrl = URL.createObjectURL(data);
      setResolved({ source, url: objectUrl });
    };
    load().catch(error => {
      if (!cancelled) {
        console.error('No se pudo cargar la imagen privada:', error);
        setResolved(null);
      }
    });
    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source]);

  return resolved && resolved.source === source ? resolved.url : undefined;
}

export function StorageImage({ src, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const resolved = useStorageAsset(src);
  return <img {...props} src={resolved} />;
}
