<div align="center">

# ⚽ AS PRO SCOUT · U.D. Santa Mariña

**Sistema profesional de scouting y captación de jugadores.**
Seguimiento de talento, informes de partido, comparativas y analítica — optimizado para uso en móvil, tablet y escritorio.

</div>

---

## 🧰 Stack técnico

- **React 19** + **Vite 6** + **TypeScript**
- **Tailwind CSS v4** (`@tailwindcss/vite`)
- **Supabase** (PostgreSQL + Storage) como backend
- **Recharts** (radares y gráficas) · **Motion** (animaciones) · **lucide-react** (iconos)

## 🚀 Ejecutar en local

**Requisitos:** Node.js 18+

1. Instala dependencias:
   ```bash
   npm install
   ```
2. Crea un archivo `.env` (o `.env.local`) a partir de `.env.example`:
   ```env
   VITE_SUPABASE_URL=https://TU-PROYECTO.supabase.co
   VITE_SUPABASE_ANON_KEY=tu-anon-key-publica
   ```
   Las claves están en **Supabase → Project Settings → API**.
3. Arranca la app:
   ```bash
   npm run dev
   ```

## 🗄️ Base de datos (Supabase)

Ejecuta en el **SQL Editor** de Supabase, en este orden:

1. `supabase_schema.sql` — esquema base (solo la primera vez).
2. `fix_rls_policies_migration.sql` — **políticas RLS de `matches`, `videos`, `categories`** (necesarias para guardar partidos y vídeos).
3. `reset_ref_codes_migration.sql` — códigos de referencia legibles: `player00001`, `club0001`… (mantiene los UUID internos intactos).
4. *(Opcional, según historial de tu BD)* `perfil_futbolistico_migration.sql`, `club_location_migration.sql`, `club_logos_storage_migration.sql`, `storage_bucket_migration.sql`.
5. `backup_restore_migration.sql` — permite restaurar copias de seguridad completas desde la app (solo SUPERADMIN).
6. `trainer_categories_migration.sql` — varias categorías por entrenador, conservación de su categoría anterior y control del acceso por categoría. Ejecutar antes de publicar la versión con el selector múltiple.

En **Config. → Usuarios y Roles**, crea o edita un usuario con rol **Entrenador** y marca las categorías que puede gestionar. Solo los administradores pueden cambiar estas asignaciones. Al desmarcarlas todas en un usuario existente se retira su acceso a jugadores e informes. Asignar más categorías conserva su rol y permisos de entrenador.

> Los scripts son **idempotentes**: puedes ejecutarlos varias veces sin riesgo.

## 💾 Copias de seguridad

Sin coste extra en Supabase: las copias usan la API normal y se guardan en tu ordenador.

Cada copia es un único `.json` con los datos **y las fotos, escudos y fondos** que usan.

**Desde la app** (Plataforma → Copias de seguridad, solo SUPERADMIN):
- *Copia de toda la base de datos* o *Copia del equipo* seleccionado.
- La carpeta del ordenador se elige la primera vez (Chrome/Edge) y queda fija hasta pulsar *Cambiar carpeta*. Si el navegador pregunta, elegir "Permitir en cada visita".
- *Restaurar*: elige un `.json` y se repone en Supabase (datos y archivos); después la app se recarga sola. Lo borrado vuelve y lo modificado regresa al estado de la copia; lo creado después se mantiene. Por defecto guarda antes una copia del estado actual. Requiere haber ejecutado `backup_restore_migration.sql`.
- *Copia automática*: mientras la app esté abierta en ese navegador, en la carpeta elegida.

**Desde el ordenador** (incluye fotos y escudos, funciona con la app cerrada). Necesita `VITE_SUPABASE_SERVICE_KEY` en `.env`:

| Comando | Descripción |
|---|---|
| `npm run backup` | Copia completa + archivos de Storage en `../BACKUPS/supabase` (conserva las 30 últimas) |
| `npm run backup -- --equipo "Santa"` | Copia de un equipo (nombre o id) |
| `npm run restore -- <archivo.json>` | Muestra el contenido de la copia |
| `npm run restore -- <archivo.json> --si` | La restaura en Supabase y re-sube las fotos que falten |

Copia diaria automática (tarea de Windows, se recupera si el PC estaba apagado):
```powershell
powershell -ExecutionPolicy Bypass -File scripts\programar-backup.ps1            # a las 14:00
powershell -ExecutionPolicy Bypass -File scripts\programar-backup.ps1 -Quitar    # desactivarla
```
El registro queda en `BACKUPS/supabase/backup.log`. Los archivos de las dos vías son compatibles entre sí.

> Los usuarios de acceso (email/contraseña) los gestiona Supabase Auth y no se incluyen: si se borra una cuenta, hay que volver a crearla antes de restaurar su perfil.

## ☁️ Despliegue en Vercel

1. Sube el repositorio a GitHub.
2. En Vercel, **Import Project** desde GitHub. La configuración de [`vercel.json`](vercel.json) (framework Vite, salida `dist`, rewrites SPA) se detecta automáticamente.
3. En **Settings → Environment Variables** añade:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. **Deploy**. Vercel ejecuta `vite build` y publica `dist/`.

## 📦 Scripts

| Comando | Descripción |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Build de producción |
| `npm run lint` | Comprobación de tipos (`tsc --noEmit`) |
