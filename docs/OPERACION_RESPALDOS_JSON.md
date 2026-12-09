# Operación de respaldos JSON

`WEB_VERSION` (`apps/web/src/ui/web-version.js`) y `CLI_VERSION`
(`apps/cli/src/version.js`) son independientes y actualmente valen
`0.20.0-beta.3` en `main` (beta) y `0.18.0-beta.1`; la raíz estable usa `web-v0.19.1`.
El repositorio usa npm workspaces privados `apps/web`, `apps/cli` y
`packages/platform`, con Platform Architecture V2 completa. La raíz es
orquestación privada sin versión. Cada producto se identifica con sus tags
`web-v...` o `cli-v...`; el puntero de la raíz usa `web-v0.19.1`.

`document.appVersion` es metadato legado opaco: no determina compatibilidad,
backend, productor o último escritor. Se conserva saneado; ausente/inválido
queda `""`, sin rechazar un respaldo por ese campo. La compatibilidad depende
de `document.schemaVersion = 4`; la envoltura depende de `formatVersion = 1`.
El contrato sigue en 1. El envelope `backup.appVersion` describe al ejecutable
Web exportador, pasado explícitamente como `exporterVersion: WEB_VERSION`.
Puede contener un documento con versión histórica distinta. Restore conserva
el metadato del respaldo; merge conserva el del actual; mutaciones e
importaciones ordinarias no lo sellan con versiones Web/CLI.
Los registros de promociones previas de esta guía son evidencia histórica.

Este documento define el procedimiento seguro para trasladar un cronograma
entre la interfaz web y una CLI que opere sobre el contrato del calendario.
La operación es local y portable: el JSON es el artefacto de intercambio, no
una base de datos compartida.

Este runbook se complementa con el [mapa del sistema](SISTEMA.md), el [modelo
de datos y estados](MODELO_ESTADOS.md) y la [guía de build, distribución y
releases](BUILD_RELEASE.md).

Está dirigido al equipo coordinador que opera respaldos en este equipo. La
carpeta canónica indicada abajo es una convención local de SI&S; en otro equipo
debe sustituirse por una ruta protegida y sincronizada, sin asumir que la ruta
de OneDrive exista.

## Estado y alcance

La línea actual del repositorio incluye `apps/cli/bin/calendary.js`, el contrato
compartido y las pruebas de la CLI. Para operar el calendario la CLI exige
`--source cloud`: Supabase es la única autoridad y no accede directamente a
IndexedDB. Los archivos JSON sólo entran como operando (`--backup-file`,
`--payload-file`) o salida (`--csv-output`); nunca como documento actual ni
destino de mutaciones. La interfaz y la CLI usan la misma frontera de
escritura del contrato.

Una **actividad de calendario** no es una orden real creada en SIYS.net. Si se
necesita crear una orden en SIYS, debe usarse el flujo y contrato de SIYS
correspondientes, con su propia investigación y confirmación.

## Ruta canónica de respaldos

Como ejemplo, en el equipo de coordinación todos los respaldos de cronogramas
se guardan en (la ruta depende del usuario de Windows de cada equipo):

```powershell
$backupRoot = 'C:\Users\CoordServicio\OneDrive - Siys\cronogramas\Respaldo'
```

Reglas de la carpeta:

- El archivo descargado es el **origen inmutable** y nunca se sobrescribe.
- El JSON modificado se escribe en la misma carpeta con un nombre nuevo.
- El resultado restaurado se descarga nuevamente en la misma carpeta.
- Los archivos `.tmp`, incompletos o con tamaño todavía cambiante no se usan.
- La CLI no debe incrustar esta ruta en el contrato; la ruta es una convención
  operativa del equipo de coordinación. Cuando se usa la CLI, el respaldo entra por
  `--backup-file` y la modificación se persiste en el calendario cloud
  seleccionado con `--source cloud`.

Convención recomendada:

```text
YYYY-MM-DD_HH-mm-ss_respaldo-cronograma_<coordinador>.json
YYYY-MM-DD_HH-mm-ss_cli-<accion>_<cliente>-<sede>.json
YYYY-MM-DD_HH-mm-ss_verificado-<canal>_<cliente>-<sede>.json
```

Ejemplo:

```text
2026-08-03_09-28-04_respaldo-cronograma_yuliam-rivera.json
2026-08-03_09-32-10_cli-activity-create_homecenter-armenia.json
2026-08-03_09-40-00_verificado-beta_homecenter-armenia.json
```

## Canales, perfiles y versiones

El archivo local usa IndexedDB separado. Stable y beta pueden usar Supabase
cuando el HTML recibe la configuración pública, pero cada canal conserva un
calendario lógico distinto. El archivo sólo debe volver al
mismo canal y perfil del que salió, salvo que se haya autorizado un traslado
explícito.

El puntero estable `stable-version.txt` contiene `web-v0.19.1`; Web estable es
`0.19.1` y CLI sigue en
`0.18.0-beta.1`. `schemaVersion`
vigente es 4 y `formatVersion` de la envoltura de respaldo es 1. Estos datos
locales no prueban qué versión o contenido están sirviendo las URLs públicas.

| Canal | URL | Referencia de versión | Regla |
|---|---|---|---|
| Estable | `https://yuliamrg.github.io/calendario-hvac-siys/` | `stable-version.txt` → `web-v0.19.1` | Supabase/Auth si el despliegue recibe configuración |
| Beta | `https://yuliamrg.github.io/calendario-hvac-siys/beta/` | `main` → `0.20.0-beta.3`; leer encabezado y JSON | Supabase/Auth si el despliegue recibe configuración; calendario beta separado |
| Local | `dist/calendario-hvac-siys.html` | Leer la etiqueta de la interfaz | IndexedDB y sin autenticación |

Las URLs de la tabla son referencias configuradas, no evidencia de un
despliegue vigente. Antes de una operación real se comprueban la URL, el
distintivo, la versión visible y el smoke autorizado.

Antes de modificar un archivo se registran: URL, canal, perfil de Chrome,
versión visible, `appVersion` del JSON, `schemaVersion`, revisión, fecha de
exportación y hash SHA-256.

Registro histórico del ensayo del 3 de agosto de 2026: se observó una
discrepancia: el
respaldo declaraba `channel: "beta"` y `appVersion: "0.10.0"`, mientras el
código local de la CLI beta declaraba `0.11.0-beta.1`. Esto debe tratarse como
una alerta de despliegue, no como una coincidencia de versiones ni como el
estado actual. Si la versión visible, la versión del respaldo y la versión
esperada no coinciden, se detiene la operación hasta identificar cuál
publicación es la correcta.

## Flujo obligatorio

### 1. Preflight sin mutaciones

1. Confirmar el canal solicitado: estable o beta.
2. Confirmar que Chrome usa el perfil personal correcto.
3. Confirmar la URL, el distintivo del canal, la versión visible y el estado
   `Guardado`.
4. Verificar que no haya otra pestaña editando el mismo cronograma.
5. Anotar la revisión actual y no continuar si la versión es incompatible.

No se debe inferir el canal por el aspecto visual de la página: se usa la URL,
el distintivo y los metadatos del respaldo.

### 2. Descargar siempre un respaldo nuevo

Desde **Gestionar → Descargar copia del cronograma**:

1. Guardar el archivo en `$backupRoot`.
2. Esperar a que termine la descarga y exista un `.json` completo.
3. No reutilizar un respaldo antiguo sólo porque tiene un nombre parecido.
4. Calcular y conservar el hash:

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath $source
```

El respaldo nuevo es la única entrada autorizada para la modificación.

### 2b. Alternativa de solo lectura por CLI

Cuando el objetivo es conservar una copia consultable del cronograma cloud sin
modificarlo, la CLI exporta el documento actual con GET:

```powershell
node apps/cli/bin/calendary.js cloud export-backup `
  --channel beta --calendar-id <uuid> `
  --output-file "$backupRoot\YYYY-MM-DD_HH-mm-ss_respaldo-cloud_beta.json" `
  --output json
```

La operación exige canal explícito y una identidad de calendario inequívoca, no
emite el RPC de escritura y no modifica `lastBackupAt`, auditoría ni revisión. El
destino nunca se sobrescribe: un archivo existente falla con `OUTPUT_EXISTS`. El
JSON resultante conserva la envoltura de respaldo y agrega un objeto `capture`
con canal, calendario, revisiones, hash del documento, momento observado,
versión del extractor y advertencias; no contiene tokens ni sesiones.

### 3. Validar e inspeccionar el JSON

La validación mínima, incluso cuando no esté disponible la CLI, es:

```powershell
$raw = Get-Content -Raw -LiteralPath $source | ConvertFrom-Json
[PSCustomObject]@{
  Format = $raw.format
  FormatVersion = $raw.formatVersion
  AppVersion = $raw.appVersion
  Channel = $raw.channel
  Revision = $raw.revision
  ExportedAt = $raw.exportedAt
  SchemaVersion = $raw.document.schemaVersion
  Activities = @($raw.document.activities).Count
}
```

Se espera `format: calendario-hvac-siys-backup`, `formatVersion: 1`, un
`document` válido y un `schemaVersion` soportado por la aplicación.

La inspección del calendario cloud se realiza con el contrato y `--source
cloud`; los archivos JSON locales se validan con PowerShell, ya que la CLI
retiró `--input`:

```powershell
node apps/cli/bin/calendary.js calendar inspect --source cloud --channel beta `
  --calendar-id <uuid> --output json
```

Ambas inspecciones son de sólo lectura y deben conservarse junto con el
registro de la operación.

### 4. Modificar mediante el contrato

La modificación se hace con la CLI y el contrato, nunca editando el JSON a
mano. Para trabajar sobre el documento actual, la persistencia ocurre en el
calendario cloud seleccionado con `--source cloud`; el JSON del respaldo sólo
entra como operando `--backup-file` para `backup restore|merge`:

```powershell
$modified = Join-Path $backupRoot 'YYYY-MM-DD_HH-mm-ss_cli-<accion>_<cliente>-<sede>.json'

node apps/cli/bin/calendary.js activity create `
  --source cloud --channel beta --calendar-id <uuid> `
  --payload '<objeto JSON definido por el contrato>' `
  --output json
```

Para conservar una copia JSON del estado resultante se descarga desde la
interfaz del navegador. Antes de la escritura definitiva se ejecuta
`--dry-run` cuando la operación lo permita y se revisan `changed`, `revision`,
IDs creados, advertencias y conteos. No se usa `--yes` para ocultar una
confirmación que requiera criterio operativo.

Reglas del payload:

- Fechas en `YYYY-MM-DD`, nunca `03/08/2026` ni fechas ambiguas.
- Usar los IDs existentes de cliente, sede y responsables.
- Resolver nombres contra el catálogo; no corregir ortografía a mano ni
  adivinar coincidencias.
- Conservar `null` y campos opcionales según el contrato.
- Mantener UTF-8 para nombres con tildes y caracteres especiales.
- No agregar campos desconocidos ni eliminar partes no relacionadas del
  documento.

### 5. Restaurar en el mismo canal

En la misma sesión de Chrome:

1. Abrir **Gestionar → Recuperar una copia del cronograma**.
2. Elegir el JSON modificado.
3. Revisar nombre, canal, versión, revisión, actividades y catálogos en el
   resumen.
4. Confirmar sólo si la revisión y los conteos son los esperados.
5. Usar **Combinar otra copia** únicamente cuando se haya pedido combinar;
   **Recuperar** reemplaza el documento completo.

Una restauración no debe ejecutarse si, después de descargar el origen, el
cronograma actual cambió. En ese caso se descarga otro respaldo y se repite el
flujo desde el preflight.

La restauración y combinación también pueden hacerse con la CLI, siempre
sobre el documento cloud con `--source cloud`. El respaldo se indica con
`--backup-file`; `backup restore` sigue siendo destructivo y en modo no
interactivo requiere `--yes`, mientras que `backup merge` no pide confirmación.
`--dry-run` lee y valida sin persistir:

```powershell
node apps/cli/bin/calendary.js backup merge --source cloud --channel beta `
  --calendar-id <uuid> --backup-file $modified

node apps/cli/bin/calendary.js backup restore --source cloud --channel beta `
  --calendar-id <uuid> --backup-file $source --yes
```

`--source` sólo admite `cloud`: `backup restore --source <ruta>`, `--source
file`, `--input` y `--write` fueron retirados y fallan de forma explícita antes
de cualquier red o archivo.

La automatización con Chrome adjunto puede rechazar la carga directa con
`DOM.setFileInputFiles: Not allowed`. No se debe desactivar la seguridad ni
reintentar una mutación ambigua: se conserva el JSON, se usa la selección
normal del navegador o se solicita la carga manual y luego se verifica el
resultado.

### 6. Verificar y cerrar

Después de restaurar:

1. Confirmar visualmente la tarjeta en la fecha correcta.
2. Abrir el detalle y verificar cliente, sede, ciudad, responsables, servicio,
   estado y observaciones.
3. Descargar un respaldo final en `$backupRoot`.
4. Inspeccionar el respaldo final y verificar el ID de la actividad.
5. Guardar los tres artefactos: origen, modificado y verificado.

Si un clic, una carga o una restauración termina en timeout, el resultado se
considera **ambiguo** hasta consultar nuevamente la aplicación. No se repite
automáticamente una operación de escritura.

## Estructura JSON que debe conservarse

El respaldo versionado contiene una envoltura similar a:

```text
format
formatVersion
exportedAt
appVersion
origin
channel
revision
document
```

Dentro de `document` se conservan, entre otros:

```text
schemaVersion
appVersion
calendarMeta
catalog
activities
series
settings
holidayOverrides
importMetadata
audit
```

La CLI modifica únicamente lo necesario y entrega un documento saneado. No se
deben copiar cédulas, teléfonos, correos ni otros datos sensibles a nombres de
archivo, logs o payloads de prueba.

## Checklist de aceptación

- [ ] Canal, URL, perfil y versión fueron confirmados.
- [ ] `package.json`, `WEB_VERSION`, `package-lock.json` y
      `stable-version.txt` fueron contrastados según el canal; `dist/` no se
      usó como fuente de versión.
- [ ] Se descargó un respaldo nuevo en `$backupRoot`.
- [ ] El archivo `.json` es válido, completo y tiene hash registrado.
- [ ] `channel`, `appVersion`, `schemaVersion` y revisión fueron inspeccionados.
- [ ] Se usaron IDs de catálogo exactos.
- [ ] El archivo original no fue sobrescrito.
- [ ] La CLI (si se usó) persistió por el RPC atómico con `--source cloud` y
      devolvió una salida estructurada con la revisión cloud.
- [ ] La vista previa de restauración coincidió con lo esperado.
- [ ] La restauración se hizo en el mismo canal y perfil.
- [ ] Se verificó la tarjeta y se descargó el respaldo final.
- [ ] No hubo reintentos automáticos después de un resultado ambiguo.
