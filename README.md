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

### Gestión de partidos

En la ficha de un partido, **Editar** permite actualizar fecha, equipos, competición, sede y resultado sin perder los jugadores, informes o vídeos vinculados. El formulario solo se cierra después de guardar correctamente y conserva los datos si falla.

Los selectores de equipos de partidos y alta rápida de jugadores se actualizan al abrir el formulario y solo ofrecen clubes visibles existentes en el catálogo, en mayúsculas y sin duplicados de escritura. Buscar no selecciona ni crea un equipo: hay que elegir una opción o confirmar **Equipo nuevo/no listado**. Los nombres antiguos de partidos no se incorporan a las sugerencias. Al cambiar el club de un jugador se actualizan tanto su nombre como su identificador, conservando la ficha y sus relaciones. Los equipos no listados anotados en partidos quedan en ese encuentro; al guardar un jugador con un equipo nuevo se registra el club para su posterior revisión y asignación de escudo.

**Borrar** pide confirmación y elimina el partido, conservando jugadores, informes y vídeos; estos últimos se desvinculan antes del borrado. Si alguna operación falla, se informa del estado alcanzado y se permite reintentar. La cabecera muestra el resultado y los escudos disponibles del catálogo (también imágenes privadas), con un emblema neutro cuando no hay escudo.

Las tarjetas de la agenda también muestran los escudos junto a los equipos y el marcador central con estilo de retransmisión. Se consulta el catálogo una vez por listado y se comparan los nombres sin diferencias de mayúsculas, acentos o puntuación. Los equipos sin escudo o con una imagen no disponible mantienen un emblema neutro.

#### Analista táctico

La pestaña **Analista** de la ficha permite elegir Local o Visitante y preparar un análisis independiente por equipo:

- Fútbol 11 o Fútbol 8, con selector de sistema **base** y **recurso/variante**.
- Dos campogramas con el mismo diseño que la ficha del jugador y fichas compactas de 28/32 px, sin dorsales. Cada sistema dispone de posiciones y abreviaturas propias, con laterales/carrileros adelantados respecto a los centrales, pivotes por detrás de los interiores y extremos abiertos. La leyenda explica las siglas. Arrastrar con ratón o dedo cambia su ubicación; las flechas del teclado ajustan la posición. Doble clic/doble toque resalta en amarillo a un jugador importante (también hay un botón accesible).
- **Restablecer disposición** aplica la distribución realista al sistema actual, previa confirmación: reinicia posiciones, nombres y destacados de ese campo. Los análisis anteriores conservan su disposición hasta usar este botón; no se sobrescriben automáticamente.
- Cambiar sistema o modalidad, restablecer posiciones y copiar base a variante muestran **Confirmar cambio / Cancelar** dentro de la ficha, sin ventanas emergentes del navegador. Seleccionar una opción no modifica los datos hasta confirmar; cancelar conserva la disposición anterior.
- Ataque, defensa, ambas transiciones, balón parado a favor/en contra y observaciones. El dictado añade cada frase en una nueva línea con guion sin sustituir las notas anteriores. Requiere un navegador compatible y permiso de micrófono; siempre se puede escribir manualmente.
- **Guardar análisis** actualiza únicamente el análisis de ambos equipos en ese partido y hace una consulta independiente a Supabase para comprobar que los datos persistidos coinciden con los enviados. Solo entonces confirma el guardado; si falla la escritura, la lectura o la comparación, muestra el error y conserva el borrador. Cambiar entre equipos o pestañas mantiene el borrador; cambiar de sistema pide confirmación antes de reiniciar ese campo.
- **Infografía JPG**, con el mismo permiso de impresión, prepara una imagen de alta resolución del equipo seleccionado. Conserva todos los apartados y destacados, añade el escudo disponible como fondo tenue y difuminado, y utiliza texto oscuro sobre paneles claros. La imagen se genera localmente, sin subir el informe a un servicio de conversión. Tras ver la vista previa, **Compartir / WhatsApp** abre el menú nativo del móvil para elegir WhatsApp (requiere HTTPS y un navegador compatible con compartir archivos). Si no está disponible, **Descargar JPG** permite adjuntarlo manualmente. No envía mensajes automáticamente. Los informes con más notas crecen en altura en lugar de reducir la letra; si exceden el tamaño seguro de imagen para móvil, se informa y se pide resumir, sin recortar contenido.
- La salida del análisis es únicamente **JPG**, sin botón de impresión en papel/PDF. Conserva los nombres completos bajo los campogramas y marca **BORRADOR** cuando quedan cambios sin guardar.

**Preparación de Supabase:** aplicar, con autorización, [`match_analysis_migration.sql`](match_analysis_migration.sql). Añade únicamente `matches.tactical_analysis` (JSONB), sin cambiar políticas ni borrar filas. Conserva los permisos y el aislamiento del partido; el análisis se incluye en las copias y restauraciones existentes de `matches`. Si falta la columna, el guardado explica cómo habilitarla en lugar de simular éxito o guardar solo en el navegador. No se aplica automáticamente.

Pruebas de modelo, distancias/roles de los 13 sistemas, migración en una base efímera y escritura/lectura con el cliente Supabase frente a respuestas HTTP controladas: `npm run test:analysis` (también incluidas en `npm test`). Estas pruebas no sustituyen una comprobación autenticada contra el proyecto real: esta requiere una sesión autorizada y permisos sobre `matches`.

En el editor de clubes, los escudos se comprimen localmente sin cargar código de un CDN externo, conservando PNG y transparencia. La compresión tiene un límite de 20 segundos; si falla, aparece el error y se puede volver a seleccionar el mismo archivo. El botón distingue la compresión de la subida.

## 🗄️ Base de datos (Supabase)

Ejecuta en el **SQL Editor** de Supabase, en este orden:

1. `supabase_schema.sql` — esquema base (solo la primera vez).
2. Los scripts históricos de permisos (`fix_rls_policies_migration.sql`, `fix_profiles_delete_policy_migration.sql` y la desactivación de RLS de `fix_schema_migration.sql`) **no son una configuración segura para producción**. No ejecutarlos para resolver errores de permisos.
3. `reset_ref_codes_migration.sql` — códigos de referencia legibles: `player00001`, `club0001`… (mantiene los UUID internos intactos).
4. *(Opcional, según historial de tu BD)* `perfil_futbolistico_migration.sql`, `club_location_migration.sql`, `club_logos_storage_migration.sql`, `storage_bucket_migration.sql`.
5. `backup_restore_migration.sql` — permite restaurar copias de seguridad completas desde la app (solo SUPERADMIN).
6. `trainer_categories_migration.sql` — varias categorías por entrenador, conservación de su categoría anterior y control del acceso por categoría. Ejecutar antes de publicar la versión con el selector múltiple.
7. [`tenant_isolation_migration.sql`](tenant_isolation_migration.sql) — **último paso obligatorio de seguridad**, después de las migraciones funcionales. Requiere autorización explícita para aplicarlo. Sustituye los permisos anteriores e impone aislamiento por cliente en las consultas y escrituras autenticadas. Conserva los enlaces externos existentes de acuerdo con la excepción explicada más abajo. No volver a ejecutar scripts históricos de permisos después.
8. [`insertion_author_permission_migration.sql`](insertion_author_permission_migration.sql) — permiso individual `can_view_insertion_author`: el SUPERADMIN puede autorizar a usuarios concretos de cualquier rol (botón **Ver alta** en cada fila de Config. → Usuarios y Roles) para ver en la ficha del jugador quién lo dio de alta, solo en su propio cliente. Aplicar con autorización después de `tenant_isolation_migration.sql` y volver a aplicarla si esta se reejecuta.

En **Config. → Usuarios y Roles**, crea o edita un usuario con rol **Entrenador** y marca las categorías que puede gestionar. Solo los administradores pueden cambiar estas asignaciones. Al desmarcarlas todas en un usuario existente se retira su acceso a jugadores e informes. Asignar más categorías conserva su rol y permisos de entrenador.

> Que un script sea idempotente no significa que sea seguro. No ejecutar migraciones indiscriminadamente ni desactivar RLS para solucionar un error.

### Aislamiento entre clientes

La frontera de seguridad se impone en PostgreSQL y Storage, no en los filtros de React:

- Solo se comparte el catálogo `clubs` y sus escudos. Las columnas históricas de pagos/marca de esa tabla quedan fuera de los permisos del frontend.
- Jugadores, informes, contactos, trayectorias, vídeos, partidos, equipos, categorías, pesos, perfiles y configuración quedan asociados a un cliente. Las relaciones cruzadas se rechazan también en escrituras.
- Los entrenadores conservan además su restricción de categorías. Los perfiles inactivos o inexistentes no acceden a datos privados.
- El **SUPERADMIN activo de plataforma conserva acceso global**, para soporte y copias de seguridad. Es la única excepción deliberada entre cuentas de aplicación. La clave `service_role` también es privilegiada y nunca debe llegar al navegador.
- Crear usuarios requiere la Edge Function [`admin-create-user`](supabase/functions/admin-create-user/index.ts). No usa el alta pública para apropiarse de cuentas existentes; valida administrador activo, cliente, rol y categorías en servidor. No se recrean perfiles automáticamente al iniciar sesión.
- Las fotos y los archivos de marca se descargan con la sesión del usuario y RLS, también en listados e impresión. **Se conservan los archivos, los buckets y sus rutas actuales**; la migración no mueve, renombra ni borra objetos, ni reescribe sus referencias. Las fotos nuevas mantienen el formato histórico `<client_id>/<player_id>.jpg`; al actualizar una foto se reutiliza su ruta, incluido el formato antiguo `sin-club/<player_id>.jpg`, siempre comprobando su jugador propietario. Los escudos y fondos mantienen `club-logos` e `imagenes-ayuda`. Las referencias nuevas `storage://bucket/ruta` no llevan tokens; el fragmento opcional `#v=...` permite refrescar una imagen actualizada sin cambiar su ubicación.
- Al cerrar sesión o cambiar de cliente se vacían los datos y se descartan respuestas antiguas; las imágenes descargadas usan URLs de objeto temporales que se liberan al desmontar sus componentes.
- **Excepción expresa: enlaces externos existentes.** Se conservan los enlaces firmados anteriores y la condición pública previa de los buckets mixtos `club-logos` e `imagenes-ayuda`, para no romper las imágenes enlazadas fuera de la app. Sus listados y escrituras sí quedan restringidos por cliente, pero quien ya tenga una URL pública o firmada válida puede abrirla sin la sesión del cliente. No equivale a privacidad absoluta del archivo. El bucket `player-photos` permanece privado. No se revocan claves ni enlaces automáticamente.

**Antes de aplicar en un proyecto existente:**

1. Preparar una copia completa verificada y una ventana de mantenimiento. Confirmar el proyecto de destino sin compartir claves.
2. Comprobar en una copia de la base los propietarios de filas antiguas. La migración se detiene y revierte todo si encuentra perfiles duplicados, clientes ausentes, relaciones cruzadas, equipos sin dueño/compartidos o categorías/pesos asociados al catálogo en lugar de a `clients`. Solo infiere el dueño de un equipo si todos sus jugadores pertenecen a un único cliente. No inventa propietarios, borra datos ni aplica una política abierta como alternativa. La comprobación de relaciones es de solo lectura, sin actualizaciones ficticias de jugadores o informes. Las tablas opcionales ausentes, como `categories` e `history_logs`, no se crean. Si falta `category_ids`, se conserva la categoría histórica del entrenador; una asignación ya vacía no se repuebla.
   Las referencias históricas de un partido a jugadores ya eliminados se conservan sin reescribir el partido. Una actualización puede conservar esos identificadores inexistentes, pero no añadir otros nuevos ni vincular un jugador existente de otro cliente.
3. Revisar especialmente `teams.owner_club_id`, `profiles.club_id`, `categories.club_id` y `rating_weights.club_id`. Un equipo históricamente compartido necesita copias separadas por cliente y actualizar los vínculos de sus jugadores antes de aplicar. Los equipos sin jugadores requieren asignación expresa. Los campos `club_id` de perfiles, categorías y pesos referencian `clients`; `players.club_id` sigue referenciando el catálogo.
4. Con autorización, aplicar la versión actual de `backup_restore_migration.sql` y las migraciones funcionales necesarias, terminando con `tenant_isolation_migration.sql`. Requiere un operador con permisos suficientes para crear políticas en Storage; si Supabase rechaza la operación por propiedad de tablas, detenerse y resolverlo con un operador autorizado, no cambiar propietarios para eludirlo.
5. Desplegar `admin-create-user` y actualizar `admin-reset-password` en Supabase. La migración retira el trigger histórico `on_auth_user_created`: la función administrativa crea explícitamente el perfil validado y con cliente. Revisar que no haya otro trigger equivalente. Se recomienda desactivar el registro público en Auth: las altas administrativas no lo necesitan.
6. **Conservar los enlaces existentes.** No revocar enlaces firmados ni privatizar automáticamente los buckets de marca que ya eran públicos. Esta excepción, elegida para conservar su uso externo, no permite prometer privacidad absoluta de esos enlaces. Si en el futuro se exige revocarlos sin cambiar rutas, [Supabase documenta](https://supabase.com/docs/guides/storage/serving/downloads#signing-urls) que se necesita soporte: Storage usa una clave interna distinta de Auth, por lo que rotar las claves de Auth no los invalida. Cualquier cambio de esa excepción requiere nueva autorización.

   La herramienta [`rotate-private-assets.ts`](scripts/rotate-private-assets.ts) conserva su nombre anterior, pero ahora **solo permite inventario de lectura**:
   ```powershell
   npx tsx scripts\rotate-private-assets.ts --preview
   ```
   Necesita `SUPABASE_SERVICE_KEY` local, **sin prefijo `VITE_`**. No cambia referencias ni sube, mueve o elimina archivos. `--apply` se rechaza antes de contactar con Supabase. Informa de referencias firmadas y buckets públicos; no sustituye las pruebas de RLS ni revoca enlaces. Las marcas históricas se autorizan por la referencia del cliente, no por su nombre actual: renombrar un cliente no corta el acceso a su escudo. Las referencias compartidas entre clientes o con el catálogo requieren revisión expresa; nunca se reasignan a ciegas.
7. Publicar el frontend compatible de forma coordinada: el anterior usa imágenes públicas/enlaces antiguos y no podrá crear perfiles directamente. Las subidas autorizadas conservan sus rutas. No publicar solo el frontend antes de disponer de la función administrativa y comprobar los permisos necesarios. Para evitar interrupciones, ensayar la transición y acordar una ventana de intervención; no prometer una activación sin impacto mientras falten estas comprobaciones.
8. Ejecutar [`verify-tenant-isolation.sql`](scripts/verify-tenant-isolation.sql): consulta solo metadatos y señala tablas adicionales que requieran revisión. Revisar también vistas expuestas, RPC `SECURITY DEFINER`, permisos heredados, buckets adicionales e historial de migraciones real.
9. Verificar en un entorno de pruebas equivalente a producción, con dos clientes independientes: consultas REST **sin filtros**, lectura por UUID ajeno, inserción, actualización, borrado, relaciones y Storage (listar, descargar con sesión, firmar, sobrescribir, mover y borrar). Probar también anónimo, perfil inactivo, entrenador y SUPERADMIN. A debe acceder a lo suyo y no a B, y viceversa; ambos ven el mismo catálogo. Comprobar que las URLs externas anteriores siguen funcionando conforme a la excepción, sin confundirlo con acceso autenticado entre clientes. No se puede retirar una copia que alguien ya haya descargado.

**Pruebas locales:** `npm run test:isolation` ejecuta la migración real dos veces sobre PostgreSQL embebido (PGlite), con clientes y usuarios ficticios, y pruebas del manejador de altas con Auth simulado. Comprueba la separación en ambos sentidos, la conservación de datos y objetos, las rutas históricas, las categorías anteriores y la ausencia de tablas opcionales. Durante la migración de prueba se prohíben escrituras sobre jugadores, informes y objetos existentes para detectar limpiezas o actualizaciones accidentales. No contacta con Supabase. Para el esquema histórico, el fixture sustituye únicamente la extensión de UUID por `gen_random_uuid()`.

Estas pruebas no certifican la configuración efectiva de producción ni el servicio HTTP de Supabase Storage. No afirmar aislamiento verificado en producción hasta completar los pasos anteriores y las pruebas con cuentas de ensayo.

**Intervención de producción del 17/10/2026:** migración y retorno de permisos ensayados en transacciones revertidas antes de aplicar; actualización de `admin-create-user` y `admin-reset-password`; frontend publicado en el dominio de producción. Tras aplicar, se superaron 188 aserciones SQL con los 10 perfiles de cliente activos y 122 comprobaciones HTTP con 7 sesiones (administradores de ambos clientes y entrenadores). Para el cliente sin cuentas propias se creó una cuenta administrativa temporal, retirada al finalizar. Las pruebas SQL de escritura se revirtieron; las pruebas HTTP comprobaron lecturas, UUID ajenos, RPC elevada, altas cruzadas y acceso autenticado a imágenes.

La comparación anterior/posterior confirmó la conservación de las 14 tablas públicas en sus columnas originales, los usuarios Auth durante la migración, los metadatos y rutas de los 77 objetos Storage. Se volvieron a descargar y verificar por SHA-256 los 77 archivos y se comprobaron los 18 enlaces firmados de fotos anteriores. No se revocaron enlaces externos ni se cambiaron contraseñas de usuarios existentes. Estas comprobaciones acreditan el estado observado, no una garantía sobre futuras migraciones, nuevas tablas o enlaces externos compartidos.

## 💾 Copias de seguridad

Sin coste extra en Supabase: las copias usan la API normal y se guardan en tu ordenador.

Cada copia es un único `.json` con los datos **y las fotos, escudos y fondos** que usan.

**Desde la app** (Plataforma → Copias de seguridad, solo SUPERADMIN):
- *Copia de toda la base de datos* o *Copia del equipo* seleccionado.
- La carpeta del ordenador se elige la primera vez (Chrome/Edge) y queda fija hasta pulsar *Cambiar carpeta*. Si el navegador pregunta, elegir "Permitir en cada visita".
- *Restaurar*: elige un `.json` y se repone en Supabase (datos y archivos); después la app se recarga sola. Lo borrado vuelve y lo modificado regresa al estado de la copia; lo creado después se mantiene. Por defecto guarda antes una copia del estado actual. Requiere haber ejecutado `backup_restore_migration.sql`.
- *Copia automática*: mientras la app esté abierta en ese navegador, en la carpeta elegida.

**Desde el ordenador** (incluye fotos y escudos, funciona con la app cerrada). Necesita `SUPABASE_SERVICE_KEY` en `.env` local, sin prefijo `VITE_`. Nunca publicar esta clave:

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
| `npm run test:isolation` | Pruebas locales de aislamiento SQL, Storage y altas administrativas |
