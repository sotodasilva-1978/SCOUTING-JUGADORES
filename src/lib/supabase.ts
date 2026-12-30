import { createClient } from '@supabase/supabase-js';
import type { Profile } from '../types';
import { playerPhotoPath, storageReference } from './storageRefs';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

const isSupabaseConfigured = 
  supabaseUrl && 
  supabaseAnonKey && 
  supabaseUrl !== 'https://placeholder.supabase.co' && 
  supabaseAnonKey !== 'placeholder';

if (!isSupabaseConfigured) {
  console.info('Supabase URL or Anon Key is missing or placeholder. Database persistence is disabled.');
}

// Create a dummy client if not configured so the login screen can still render.
const createDummyClient = () => {
  const unavailableError = new Error('Supabase no está configurado.');
  const subscription = { unsubscribe: () => undefined };
  const auth = {
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription } }),
    signInWithPassword: async () => ({ data: { session: null }, error: unavailableError }),
    signOut: async () => ({ error: null }),
    resetPasswordForEmail: async () => ({ data: null, error: unavailableError }),
  };
  const handler: ProxyHandler<any> = {
    get: (_target, prop) => {
      if (prop === 'auth') return auth;
      // If the property is 'then', make chained database calls awaitable.
      if (prop === 'then') {
        return (resolve: any) => resolve({ data: [], error: null });
      }
      return () => new Proxy({}, handler);
    }
  };
  return new Proxy({}, handler) as any;
};

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : createDummyClient();

// ─── Player Photo Upload ────────────────────────────────────────────────────
// Comprime la imagen a JPEG ≤80 KB / 400 px y la sube al bucket player-photos,
// Devuelve una referencia estable. StorageImage descarga con la sesión y RLS.

export const uploadPlayerPhoto = async (
  playerId: string,
  file: File,
  onProgress?: (phase: 'compressing' | 'uploading' | 'done' | 'error', detail?: string) => void,
  ownerClubId?: string | null,
  existingSource?: string | null
): Promise<string | null> => {
  if (!isSupabaseConfigured) {
    console.warn('Supabase no está configurado. La foto no se puede subir.');
    onProgress?.('error', 'Supabase no configurado');
    return null;
  }
  if (!ownerClubId) {
    console.error('No se puede subir una foto sin cliente propietario.');
    onProgress?.('error', 'El jugador no tiene un cliente propietario.');
    return null;
  }
  const fileName = playerPhotoPath(playerId, ownerClubId, existingSource, supabaseUrl);

  // ── 1. Comprimir a JPEG (universalmente soportado) ───────────────────────
  onProgress?.('compressing');
  let compressed: File;
  try {
    const { default: imageCompression } = await import('browser-image-compression');
    compressed = await imageCompression(file, {
      maxSizeMB: 0.08,          // 80 KB
      maxWidthOrHeight: 400,    // 400 px — suficiente para avatar e informe
      useWebWorker: true,
      fileType: 'image/jpeg',   // JPEG: soporte universal en todos los navegadores
      initialQuality: 0.80,
    });
  } catch (compressionErr) {
    console.warn('Compresión fallida, usando original:', compressionErr);
    compressed = file;
  }

  // ── 2. Subir al bucket, en la carpeta del club ───────────────────────────
  onProgress?.('uploading');
  const { error } = await supabase.storage
    .from('player-photos')
    .upload(fileName, compressed, {
      upsert: true,
      contentType: 'image/jpeg',
      cacheControl: '0',
    });

  if (error) {
    const msg = error.message || String(error);
    console.error('Error subiendo foto a Supabase Storage:', msg);
    onProgress?.('error', msg);
    return null;
  }

  onProgress?.('done');
  return storageReference('player-photos', fileName, crypto.randomUUID());
};

// ─── Auth Helpers ────────────────────────────────────────────────────────────

export const signIn = (email: string, password: string) =>
  supabase.auth.signInWithPassword({ email, password });

export const signOut = () => supabase.auth.signOut();

export const getProfile = async (
  userId: string
): Promise<Profile | null> => {
  try {
    const { data: existing, error: fetchError } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchError) throw fetchError;
    return existing as Profile | null;
  } catch (err) {
    console.error('Error al consultar el perfil:', err);
    throw err;
  }
};
