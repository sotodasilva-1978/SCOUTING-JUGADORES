import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const roles = ['ADMIN', 'COORD', 'COORD_F11', 'COORD_F8', 'PRESID', 'ENTREN', 'SCOUT', 'SCOUT_F11', 'SCOUT_F8'];
const categories = ['SENIOR', 'JUVENIL', 'CADETE', 'INFANTIL', 'ALEVÍN', 'BENJAMÍN', 'PRE-BENJAMÍN', 'MINIS'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const response = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response(405, { error: 'Método no permitido.' });

  try {
    const authorization = req.headers.get('Authorization');
    if (!authorization) return response(401, { error: 'Falta la sesión.' });
    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const { data: { user }, error: authError } = await caller.auth.getUser();
    if (authError || !user) return response(401, { error: 'Sesión inválida o caducada.' });

    const { data: actor, error: actorError } = await caller.from('profiles')
      .select('role, active, club_id').eq('user_id', user.id).single();
    if (actorError || actor?.active !== true || !['ADMIN', 'SUPERADMIN'].includes(actor.role)) {
      return response(403, { error: 'Solo un administrador activo puede crear usuarios.' });
    }

    const input = await req.json();
    if (typeof input.clubId !== 'string' || !uuid.test(input.clubId)
      || (actor.role !== 'SUPERADMIN' && actor.club_id !== input.clubId)) {
      return response(403, { error: 'Solo puedes crear usuarios de tu propio cliente.' });
    }
    if (typeof input.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())
      || typeof input.password !== 'string' || input.password.length < 8
      || typeof input.fullName !== 'string' || !input.fullName.trim()
      || typeof input.role !== 'string' || !roles.includes(input.role)
      || !Array.isArray(input.categoryIds)
      || !input.categoryIds.every((item: unknown) => typeof item === 'string' && categories.includes(item))
      || (input.role === 'ENTREN' && input.categoryIds.length === 0)
      || typeof input.canPrint !== 'boolean') {
      return response(400, { error: 'Datos de usuario inválidos. La contraseña debe tener al menos 8 caracteres.' });
    }

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    const { data: client, error: clientError } = await admin.from('clients')
      .select('id').eq('id', input.clubId).single();
    if (clientError || !client) return response(400, { error: 'El cliente no existe.' });

    // createUser rechaza cuentas existentes: nunca se apropia de otro perfil.
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: input.email.trim(), password: input.password, email_confirm: true,
      user_metadata: { full_name: input.fullName.trim() },
    });
    if (createError || !created.user) {
      return response(400, { error: createError?.message || 'No se pudo crear la cuenta.' });
    }

    const assignedCategories = input.role === 'ENTREN' ? [...new Set(input.categoryIds)] : [];
    const { error: profileError } = await admin.from('profiles').insert({
      user_id: created.user.id, email: input.email.trim(), full_name: input.fullName.trim(),
      role: input.role, club_id: input.clubId, active: true, can_print: input.canPrint,
      category_id: assignedCategories[0] || null, category_ids: assignedCategories,
    });
    if (profileError) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id);
      if (cleanupError) {
        console.error('No se pudo retirar la cuenta sin perfil:', cleanupError.message);
        return response(500, { error: `No se pudo crear el perfil: ${profileError.message}. La cuenta quedó sin acceso y requiere limpieza administrativa.` });
      }
      return response(400, { error: `No se pudo crear el perfil: ${profileError.message}` });
    }
    return response(200, { ok: true, userId: created.user.id });
  } catch (error) {
    console.error('Error creando usuario:', error instanceof Error ? error.message : 'Error desconocido');
    return response(500, { error: 'No se pudo procesar la creación del usuario.' });
  }
});
