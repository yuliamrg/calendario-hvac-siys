# Plan de Refuerzo Arquitectónico

> Estado: completado e integrado en `main` (histórico). La capa `application`
> y sus guardas (`scripts/architecture-check.mjs`, `tests/architecture.test.mjs`)
> llegaron en los commits de agosto de 2026 (`54b914c`, `284d950`, `e680ac2`,
> `fc15445`) y ya forman parte de las releases publicadas. Este
> documento conserva el razonamiento y los criterios de aceptación; no es una
> instrucción para crear nuevamente la capa `application`.

## Resumen

Este plan refuerza las fronteras de importación entre las capas del sistema Calendary,
convierte las recomendaciones de la auditoría en guardas automatizadas y documenta
un camino de verificación incremental sin reescribir el código existente ni cambiar
la base de datos.

Los cambios se basan en tres pilares:
1. **Guardas automatizadas** en `scripts/architecture-check.mjs` con una nueva capa `application`.
2. **Tests de arquitectura** en `tests/architecture.test.mjs` que validan fronteras sintéticas y reales.
3. **Documentación de fases** P0/P1/P2 con criterios de aceptación verificables.

---

## Fases del Plan

### P0 — Refuerzo de fronteras automatizadas

**Objetivo:** Tener guards que fallen al detectar cruces de capa no permitidos.

| Tarea | Hecho | Comando de verificación |
|------|-------|------------------------|
| Añadir capa `application` a `ARCHITECTURE_RULES` | ✅ | `npm run architecture:check` |
| Añadir clasificación `classifyModule` para `application/` | ✅ | — |
| Test de dependencia sintética prohibida | ✅ | `node --test tests/architecture.test.mjs` |
| Grafo real pasa sin violaciones | ✅ | `npm run architecture:check` |

**Criterios de aceptación:**
- `npm run architecture:check` reporta `Guardia de arquitectura OK` o lista únicamente violaciones esperadas.
- Una importación `application/... -> ui/...|persistence/...|cli/...|cloud/...|composition/...` se marca como `forbidden-import`.
- Una importación `application/... -> core.js|calendar-contract.js|domain/...` está permitida.

**Riesgos controlados:**
- Si algún módulo existente bajo `src/application/` ya cruza una frontera, el check fallará y deberá reubicarse. No se tocará el código ajeno; el reporte guía la corrección.

---

### P1 — Aplicación de límites de imports

**Objetivo:** Consolidar la regla de que la capa `application` no depende de UI, persistence, cloud, cli ni composition.

**Responsabilidad por capa (resumen):**

| Capa | Puede importar | No puede importar |
|------|----------------|-------------------|
| `application` | `core`, `contract`, `domain` | `ui`, `persistence`, `cli`, `cloud`, `composition` |
| `core` | `domain` | `ui`, `persistence`, `cli`, `cloud`, `composition` |
| `domain` | funciones puras y librerías permitidas | `ui`, `persistence`, `cli`, `cloud`, `composition` |
| `ui` | `application`, `domain` y módulos UI | `persistence`, `cli`, `cloud`, `composition` |
| `cli` | `core`, `contract`, `domain`, `import` | `ui`, `persistence`, `cloud`, `composition` |
| `composition` (`app.js`) | todas las fachadas/adaptadores necesarios | — |

**Estrategia de integración incremental:**
1. Ejecutar `npm run architecture:check` sobre el código actual: debe pasar; el
   grafo ya contiene los módulos `src/application/` implementados.
2. Si se crea un módulo nuevo bajo `src/application/`, asegurar que sus imports sean solo a `core`, `contract` o `domain`.
3. Después de cada módulo añadido, ejecutar `npm run architecture:check` como gate de CI.
4. Documentar en `docs/ARQUITECTURA.md` la nueva capa si es necesario, enlazando desde el mapa de capas.

**Criterios de aceptación:**
- Zero `forbidden-import` violations for the `application` layer in the real graph.
- `npm run architecture:check` no introduce regressions en capas existentes.
- Cada módulo nuevo bajo `application/` incluye prueba directa que valida su frontera.

**Riesgos:**
- Introducción accidental de una dependencia de UI o persistence en un módulo application. El check de arquitectura fallará al instante, facilitando la corrección.
- Confusión con la capa `import` existente. La regla es: `import` ya está documentado en `ARCHITECTURE_RULES`; `application` es una capa nueva y distinta para código de aplicación específico.

---

### P2 — Cierre verificable

**Objetivo:** Garantizar que el grafo de dependencias sea estable y el plan sea viviente.

**Estrategia de integración:**
1. `npm run architecture:check` se ejecuta en cada PR como gate automático.
2. `npm test` debe seguir pasando todas las pruebas del repositorio; el número puede crecer y no es un criterio fijo.
3. `npm run verify` (`test`, `architecture:check`, `build`, `version:check` y `audit`) debe completarse sin errores.
4. El diff de cualquier PR que añada código bajo `src/application/` debe ser revisado para confirmar que no hay imports prohibidos.

**Criterios de aceptación:**
- `npm run architecture:check` → `Guardia de arquitectura OK`.
- `npm test` → todas las pruebas aprobadas, sin fijar un número histórico.
- `npm run verify` → éxito total.
- No se ha reescrito `src/app.js`, `src/core.js`, `src/calendar-contract.js`, `src/cloud.js`, `src/ui/`, `src/persistence/`, `src/import/` ni `package.json`.

**Riesgos documentados:**
- Si en el futuro se decide una reescritura importante, las guardas automatizadas preservarán la invariante de que ninguna capa depende de una por debajo suya, salvo las excepciones documentadas (core ↔ ui/persistence/cli/cloud composición, aplicación ↔ core/contract/dominio).

---

## Compromisos y límites

- **No se realizará una reescritura amplia del código fuente:** El plan permite refactors incrementales y acotados en `src/app.js` y `src/ui/` cuando reduzcan responsabilidades y mantengan compatibilidad. No se cambiarán contratos de datos ni se harán migraciones por este plan.
- **No se cambiará la base de datos:** El plan respeta el contrato de persistencia y cloud existente. No hay migraciones ni cambios de esquema.
- **Guards basadas en rutas de importación:** La detección usa el parser de imports locales del grafo (`staticImportPattern`/`dynamicImportPattern`), no strings ni comentarios. Esto lo hace robusto y no frágil.
- **Una nueva capa, no un nuevo validador:** Se reutiliza la función `classifyModule` y la tabla `ARCHITECTURE_RULES` existentes; no se duplica el parser del grafo.

---

## Integración con la documentación existente

El archivo `docs/ARQUITECTURA.md` ya incorpora la capa `application`, el
manifiesto actual y sus métricas verificadas. Si cambia el grafo, debe
actualizarse el mapa y ejecutar la guardia; no se debe dejar este plan como
fuente de cifras actuales.

## Comandos de verificación

```bash
npm run architecture:check    # guarda de fronteras
npm test                      # todas las pruebas del corte actual
npm run verify                # tests + architecture + build + version + audit
```
