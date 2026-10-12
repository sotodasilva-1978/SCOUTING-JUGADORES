import { createClient } from '@supabase/supabase-js';
import type { Profile } from '../types';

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
// en una carpeta propia por club (bucket privado — enlace firmado, no público).
// Devuelve un enlace firmado de larga duración o null en caso de error.
const SIGNED_URL_EXPIRY_SECONDS = 60 * 60 * 24 * 365 * 10; // 10 años

export const uploadPlayerPhoto = async (
  playerId: string,
  file: File,
  onProgress?: (phase: 'compressing' | 'uploading' | 'done' | 'error', detail?: string) => void,
  ownerClubId?: string | null
): Promise<string | null> => {
  if (!isSupabaseConfigured) {
    console.warn('Supabase no está configurado. La foto no se puede subir.');
    onProgress?.('error', 'Supabase no configurado');
    return null;
  }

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
  const folder = ownerClubId || 'sin-club';
  const fileName = `${folder}/${playerId}.jpg`;

  const { error } = await supabase.storage
    .from('player-photos')
    .upload(fileName, compressed, {
      upsert: true,
      contentType: 'image/jpeg',
      cacheControl: '3600',
    });

  if (error) {
    const msg = error.message || String(error);
    console.error('Error subiendo foto a Supabase Storage:', msg);
    onProgress?.('error', msg);
    return null;
  }

  // ── 3. Obtener enlace firmado (el bucket es privado) ─────────────────────
  const { data, error: signError } = await supabase.storage
    .from('player-photos')
    .createSignedUrl(fileName, SIGNED_URL_EXPIRY_SECONDS);

  if (signError || !data) {
    const msg = signError?.message || 'No se pudo generar el enlace de la foto';
    console.error('Error generando enlace firmado:', msg);
    onProgress?.('error', msg);
    return null;
  }

  // Cache-buster para forzar recarga del avatar tras actualizar
  const signedUrl = `${data.signedUrl}&t=${Date.now()}`;
  onProgress?.('done');
  return signedUrl;
};

// ─── Auth Helpers ────────────────────────────────────────────────────────────

export const signIn = (email: string, password: string) =>
  supabase.auth.signInWithPassword({ email, password });

export const signOut = () => supabase.auth.signOut();

export const getOrCreateProfile = async (
  userId: string,
  email: string
): Promise<Profile | null> => {
  try {
    const { data: existing, error: fetchError } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (existing) return existing as Profile;
    if (fetchError && fetchError.code !== 'PGRST116') {
      console.warn('Advertencia consultando perfil:', fetchError.message);
    }

    const { data: created, error: insertError } = await supabase
      .from('profiles')
      .insert([{
        user_id: userId,
        full_name: email.split('@')[0],
        email,
        role: 'SCOUT',
        active: true,
      }])
      .select()
      .maybeSingle();

    if (insertError) {
      console.error('Error al crear perfil por defecto:', insertError.message);
    }

    return created as Profile | null;
  } catch (err) {
    console.error('Error inesperado en getOrCreateProfile:', err);
    return null;
  }
};
