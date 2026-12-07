# Plan de refactor de `apps/web/src/app.js`

Estado: COMPLETADO (Fase 1 del plan de mejora, aprobada el 2026-12-06).

## Resultados

- `apps/web/src/app.js`: 4.878 → 1.171 líneas, ahora raíz de composición.
- Extraídos `ui/dom-refs.js`, `ui/app-state.js`, `ui/dialogs.js` y 18 módulos
  `features/*.js` con el patrón `createXxx(ctx)`; capa `web/features` en la
  guardia de arquitectura.
- PR #71 (preparación), #72 (módulos periféricos), #73 (núcleo del calendario) y
  PR 4 (cierre: eliminación de imports sin uso y de código muerto en `app.js`,
  documentación en [ARQUITECTURA](ARQUITECTURA.md#estructura-de-appswebsrc)).
- Sin cambios de comportamiento: los 26 artefactos de `tests/ui_flows_browser.py`
  (CSV, PNG, xlsx, JSON) son idénticos al HTML previo al refactor; Web conserva
  `0.19.1`.

## Objetivo

Reducir `app.js` (~4.900 líneas, ~200 funciones, estado global de módulo) a una
raíz de composición de ~400 líneas, repartiendo responsabilidades en módulos
`ui/` y `features/`. **Sin cambios de comportamiento visibles.** Según
[VERSIONAMIENTO](VERSIONAMIENTO.md), un refactor interno conserva la versión:
Web sigue en `0.19.1`.

## Restricciones

- `scripts/build.mjs` empaqueta en un único scope a partir del manifiesto
  ordenado `applicationModulePaths`: todo módulo nuevo se registra en orden
  dependency-first; no se admiten nombres de nivel superior duplicados entre
  módulos, alias `import {a as b}`, `import *`, `default` ni `import.meta`.
- `scripts/architecture-check.mjs` rechaza capas desconocidas: la carpeta
  `apps/web/src/features/` se declara como frontera `web/features` (puede usar
  platform, cloud, persistence, application y ui; nadie la importa salvo la
  composición).
- Los tests que inspeccionan `app.js` como texto y la auditoría de APIs de red
  leen todos los módulos web, no sólo `app.js`.
- Cada paso que cambia el bundle regenera `dist/` con la configuración cloud
  certificada y actualiza el SHA-256 fijado en `tests/build-eol.test.mjs`.
- `tests/browser_save_durability.py` parchea el HTML por texto: `writeStoredDocument`,
  `clearStoredDocuments`, `scheduleSave`, `appendAudit` y `saveQueue`
  permanecen en `app.js`.

## Secuencia

| PR | Alcance |
| --- | --- |
| 1. Preparación (hecho) | Build protegido contra `dist/` sin Supabase; tests/auditoría sobre todos los módulos web; frontera `web/features`; `ui/dom-refs.js`; `ui/app-state.js`; `ui/dialogs.js` |
| 2. Periféricos (hecho) | `features/`: tema y preferencias, sesión y cronogramas cloud, bloqueo de edición, filtros, exportaciones, importación, respaldo y restauración |
| 3. Núcleo (hecho) | festivos, catálogo, Pendiente, selección y operaciones masivas, vista de calendario y agenda móvil, drag & drop, acciones de fecha, cajón y diálogo de actividad |
| 4. Cierre (hecho) | Limpieza de imports y código muerto; `app.js` como composición; `ARQUITECTURA.md` y CHANGELOG |

Cada paso es un commit verificado con `npm test`, `architecture:check`, `audit`,
`version:check`, `test:cli`, build certificado y las pruebas de navegador
(`browser_save_durability`, `quarantine_browser_smoke`, `responsive_smoke`,
`filter_option_search_browser`, `ui_flows_browser`). Cada PR exige el check `verify` en verde y,
al integrarse, se publica sólo en beta (`/beta/`) para validación de uso real.
Stable no cambia.
