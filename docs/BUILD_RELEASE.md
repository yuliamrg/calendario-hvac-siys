# Build y release

Platform Architecture V2 está completa. La raíz privada no tiene versión:
orquesta scripts, npm workspaces, bin y Node >=20. Las autoridades son
`apps/web/package.json` + `WEB_VERSION` (`0.20.0-beta.5` en main; la raíz estable es `0.19.2`) y
`apps/cli/package.json` + `CLI_VERSION` (`0.18.0-beta.1`). Platform es `0.0.0`
interno. Schema 4, Contract 1, backup formatVersion 1 y Supabase no cambian.

## Manifiesto de la aplicación

El punto de entrada es `apps/web/src/app.js`. `scripts/build.mjs` mantiene un
orden dependencia-primero para los 34 módulos del navegador, tomados de
`apps/web/src` y `packages/platform/src`. Las entradas usan rutas de repositorio:

- Platform dominio: `packages/platform/src/domain/text.js`,
  `domain/responsible-ranking.js`, `domain/dates.js`, `domain/calendar-enums.js`,
  `domain/activity-order.js`, `domain/activity-filters.js`,
  `domain/import-merge.js`, `domain/backup-merge.js`, `domain/csv-export.js`,
  `domain/holidays.js`;
- Platform fachadas y transporte: `packages/platform/src/core.js`,
  `packages/platform/src/calendar-contract.js`,
  `packages/platform/src/supabase/transport.js`;
- Web importación: `apps/web/src/import/xlsx-table.js`,
  `import/workbook-table.js`, `import/programming.js`, `import/base-operativa.js`,
  `importer.js`;
- Web persistencia: `apps/web/src/persistence/indexed-document-store.js`,
  `persistence/json-preferences.js`;
- Web aplicación: `apps/web/src/application/calendar-commands.js`,
  `application/import-commands.js`;
- Web interfaz: `apps/web/src/ui/web-version.js`,
  `ui/calendar-constants.js`, `ui/presentation.js`,
  `ui/activity-presentation.js`, `ui/export-layout.js`,
  `ui/mutation-controller.js`, `ui/view-state.js`;
- Web arranque y adaptador cloud: `apps/web/src/cloud.js`, `apps/web/src/app.js`.

`ui/activity-presentation.js` precede a `ui/export-layout.js` porque el segundo
reutiliza la presentación de actividad. `importer.js` precede a `app.js` y
reexporta las fachadas de `import/`.
La validación exportada por `scripts/build.mjs` recorre los imports `import` y
`export ... from` de `apps/web/src/app.js` y sus dependencias, resuelve rutas
relativas dentro del workspace y los especificadores
`@siys-sync/platform/...`, y comprueba que cada módulo esté en el manifiesto.
Cualquier otro especificador sin resolver falla cerrado. También rechaza
duplicados y dependencias listadas después de su importador. Que un import
interno se elimine al concatenar no lo convierte en faltante: si su módulo ya
está listado y precede al importador, la relación es válida. Como las líneas de
import se eliminan en el bundle, el artefacto generado no cambia.

La prueba focalizada es `tests/build-manifest.test.mjs`. Comprueba el grafo
actual, el orden de los módulos, la exclusión de `apps/cli/` y una omisión
simulada de `apps/web/src/ui/export-layout.js`.

## Qué genera el build

El comando `npm run build` ejecuta `scripts/build.mjs` y:

1. lee `apps/web/src/index.template.html`, los estilos
   `apps/web/src/styles.css`, `apps/web/src/styles/responsive.css`,
   `apps/web/src/styles/channel-contract.css`, `apps/web/src/styles/card-scale.css`
   `apps/web/src/styles/theme-dark.css` y `apps/web/src/styles/card-colors.css`;
2. incluye localmente `apps/web/vendor/xlsx.full.min.js`,
   `apps/web/vendor/LICENSE.txt`,
   `apps/web/vendor/NOTICE.txt` y `apps/web/src/assets/siys-sync-icon.svg`.
   `xlsx.full.min.js` se emite **inerte** dentro de
   `<script type="text/plain" id="xlsxVendorSource">`, con `</script` escrito
   `<\/script` (el build rechaza un vendor que ya contenga `<\/script` o
   `<script`): el navegador no lo compila al arrancar y `ensureXlsx()`
   (`ui/xlsx-loader.js`) lo evalúa en un `<script>` en línea la primera vez que
   se usa Excel, sin red, Blob URL ni `eval`;
3. valida los marcadores de la plantilla, la ausencia de dependencias remotas,
   la sintaxis del bundle JavaScript y la ausencia de marcadores sin resolver;
4. escribe dos HTML autocontenidos e idénticos:
   `dist/calendario-hvac-siys.html` y `dist/index.html`.

Si faltan `SIYS_SUPABASE_URL` o `SIYS_SUPABASE_PUBLISHABLE_KEY`, el build
**falla** con un error que nombra ambas variables: así no se sobrescribe
`dist/` (el HTML certificado) con una configuración Supabase desactivada. El
workflow de Pages y CI suministran esas variables; sólo se admite la clave
publishable en el frontend, nunca una `service_role` ni una contraseña de
Postgres.

Para una compilación local sin nube hay que pedirla explícitamente con
`npm run build -- --allow-no-cloud` (o `SIYS_BUILD_ALLOW_NO_CLOUD=1`). En ese
caso el resultado se escribe en `dist-nocloud/` (ignorado por Git) y `dist/`
no se toca. Para reconstruir `dist/` localmente defina ambas variables con la
configuración pública certificada.

Los archivos de `dist/` son salidas generadas y no se editan manualmente. La
rama de release regenera ambos HTML desde las fuentes después de actualizar la
versión; el resultado local debe quedar sin diferencias después del build.
Esto no certifica el despliegue remoto, por lo que CI y los smokes autorizados
deben repetirse después de integrar.

## Web: GitHub Pages

`web-v<version>` identifica el commit productor de la release Web.
`npm run release:web:check` valida el tag, sus fuentes y los dos HTML
etiquetados. Compara el hash del HTML actual con el etiquetado cuando no se
usa `--skip-dist`; no exige que el tag apunte a HEAD, porque infraestructura
posterior puede conservar la misma release. `--tag web-v<version>` permite
indicar explícitamente el tag y `--require-stable-tag` comprueba el puntero.
Los aliases históricos anteriores a workspaces se leen en sus rutas originales.

Pages se ejecuta con push a `main`: la raíz se construye desde el tag
`web-v0.19.2` señalado por `stable-version.txt` y `/beta/` desde main `0.20.0-beta.5`.
Las copias del HTML estable a Pages se comparan byte a byte. Los tags no disparan
builds ni GitHub Releases; no hay Web GitHub Release.

## CLI: GitHub Release

`npm run build:cli-release` produce staging limpio en
`releases/calendary-cli-0.18.0-beta.1/` (ignorado por Git). Para un destino
temporal nuevo: `npm run build:cli-release -- --out <directorio>`.
El builder valida versión y dependencias, copia únicamente runtime JS de
CLI y Platform, rechaza archivos inesperados/symlinks y normaliza EOL a LF.
Genera metadata privada y README.txt; no usa dependencias nuevas.

```text
calendary-cli-0.18.0-beta.1/
  package.json
  README.txt
  bin/calendary.js
  src/...
  node_modules/@siys-sync/platform/
    package.json
    src/...
```

El usuario descarga y extrae el ZIP, instala Node.js >=20 y ejecuta
`node bin/calendary.js --version` / `node bin/calendary.js --help`.
No requiere workspace install ni clonar. No contiene Web, vendor XLSX,
migraciones, fixtures, secretos o URL/key Supabase; recibe configuración por
el modelo existente de entorno/CLI.

`.github/workflows/cli-release.yml` sólo responde a push de `cli-v*`.
Hace checkout exacto del tag, npm ci, `release:cli:check`, arquitectura,
pruebas completas y CLI/shared, staging y smoke. Comprime con ZIP del runner,
normaliza timestamps y calcula SHA-256. Publica ZIP + checksum con
`gh release create --verify-tag`; beta se marca prerelease y no latest.
Título: `Calendary CLI 0.18.0-beta.1`. `contents: write` sólo está en el job
que publica; no hay auth npm. npm publish queda diferido porque el canal
requerido es ZIP autónomo y no necesita un registro adicional.

`npm run release:cli:check -- --tag cli-v<version>` exige manifiesto/constante
y commit HEAD exactos. En Actions también comprueba GITHUB_REF/GITHUB_SHA.
Una release CLI no depende de dist Web ni de tags Web.

## Validación y CI

```powershell
npm ci
npm test
npm run architecture:check
npm run build
npm run build:cli-release
npm run version:check
npm run audit
npm run test:cli
npm run goal:check
git diff --check
```

`test:cli-release` construye dos paquetes temporales fuera del workspace,
compara inventario/bytes, resuelve todos los imports dentro del paquete,
ejecuta versión/ayuda y solicitud inválida con fetch bloqueado.
La CI de PR conserva validación completa, sin filtros de paths.
Actions: checkout v7, setup-node v7, configure-pages v6,
upload-pages-artifact v5 y deploy-pages v5. El runtime de producto sigue Node 20.

## Reproducibilidad Windows

El builder Web normaliza CRLF a LF al escribir la composición y antes de
codificar el SVG en base64. Esto incluye los literales del propio builder.
Con core.autocrlf=true y la misma configuración pública de CI, el mismo
contenido produce los mismos bytes tanto con LF como con CRLF. El SHA-256
también depende de la configuración pública embebida: el artefacto
`0.18.0-beta.2` fue
`ED6F3202AAFB15B8BA175E93F137F78698D867CD5FD3E20B90F3A80CB3FA90A1`; Web estable
`0.18.0` tiene el SHA-256
`001CFA87502818311B18EB68AF5E3259D556644FD68A29666F2E3A14620DE468`; la beta
`0.18.1-beta.1` fue
`51770F50DCABFC16517AF12A00B5600498979251992054D5DEDC5C4EA9AA3A8B` y Web
estable `0.18.1` tiene
`FA62BC0FE53557223C71345DA559023A6EEB46F1D70FC227D10DF8D1D327B063`; la beta
`0.19.0-beta.1` tiene
`72DAB0EAD87139E6DB4ECEDCF4A287795337E5C8576053D7456A22BC6211ACB3` bajo la
misma configuración pública de build. `0.19.0-beta.2` tiene
`CEF92AA8415A575EC57AE0834A815FA2585950F7606F9910F02FD1B7E2E238EC` y Web
estable `0.19.0` tiene
`51CDCE8742B2AFD30BB59A60BFF274EDF7621016C24FA449109DE181FF8B5417`. La beta
certificada `0.19.1-beta.1` tiene
`D2DB060977E2EB74ED0560DECDFA012202F81C73D72CFDDFBAB6FE6605E829D2` y la
promoción `0.19.1` tiene
`E3DB1EF75202C3B201A0A658B7FD172FFDFD179EC3F353529181AB4C12025B20`. El parche
estable `0.19.2` tiene
`E681ECBF35F7B47F87953BB603907D881ACB96B94DC05804EF069447AB9213D2`. La
verificación definitiva del hash corresponde a CI con esa configuración.
Sin configuración Supabase se produce intencionalmente otro HTML local.

## Migración y Human Merge Gate

Tags `v...`: historial inmutable. Los tags históricos `web-v0.17.0`,
`web-v0.18.0-beta.2`, `web-v0.18.0` y `web-v0.19.0` conservan sus commits,
resueltos mediante `git rev-parse <tag>^{commit}`. El tag certificado
`web-v0.19.2` identifica la release Web estable actual.
La release CLI `cli-v0.18.0-beta.1` ya está publicada y no se mueve. La
promoción actualiza identidad, documentación normativa y artefactos; después de
crear y verificar el tag, un PR aislado mueve el puntero estable. Su merge
dispara el despliegue automático de Pages. Web no crea GitHub Release.
