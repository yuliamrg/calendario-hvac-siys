# Criterios de diseño — SIYS Sync

## Propósito

Este documento es el contrato visual y de experiencia para hacer crecer la
MVP de SIYS Sync sin convertir cada nueva funcionalidad en una decisión de
diseño aislada. Define criterios verificables, no una colección de gustos.

La versión beta es el espacio para probar cambios de diseño. La versión
estable conserva el comportamiento y la apariencia aprobados hasta que una
propuesta beta cumpla las puertas de promoción descritas al final.

La iteración histórica `0.10.0-beta.2`, promovida a estable como `0.10.0`, valida una interacción de tema sin diálogo,
densidad de detalle en dos columnas, búsqueda de responsables y controles de
selección legibles en ambos temas. Estas reglas son ahora el contrato visual
compartido por estable y beta; los datos operativos siguen aislados por canal.

## Producto, audiencia y tarea principal

- Producto: calendario local autocontenido y, en los canales publicados,
  conectado a cloud para programar servicios HVAC SI&S.
- Público principal: coordinación de servicios y personas que consultan o
  actualizan la programación operativa.
- Tarea primaria: comprender qué actividad ocurre, cuándo, dónde, con quién y
  en qué estado; después crear, mover, filtrar, editar o respaldar la agenda.
- Contexto: consulta rápida en escritorio, tablet y teléfono, con datos locales
  y posibilidad de trabajar sin conexión.
- Contenido inmutable: significado operativo, nombres de acciones, privacidad
  local, advertencias de respaldo y reglas de fechas no laborables.

## Principios de decisión

1. Claridad operativa antes que novedad estética.
2. La fecha y la actividad son el foco; el catálogo, los filtros y la gestión
   apoyan esa tarea sin competir con ella.
3. Una señal visual no debe ser la única forma de comunicar estado, categoría,
   prioridad o error.
4. Se conserva la identidad SIYS Sync existente; no se inventan marcas,
   colores corporativos ni datos técnicos.
5. Se agrupa por tarea y significado. Las tarjetas se reservan para unidades
   independientes o accionables.
6. Se diseñan estados completos: predeterminado, foco, activo, seleccionado,
   cargando, éxito, error, deshabilitado y vacío.
7. El sistema debe funcionar con contenido real, nombres largos, varias
   tarjetas por día, datos ausentes y pantallas pequeñas.
8. Toda propuesta debe poder verificarse en navegador, teclado y tamaño real.

## Jerarquía y arquitectura de información

### Orden de prioridad

1. Mes o día consultado y actividades visibles.
2. Nueva actividad y navegación de fecha.
3. Búsqueda, filtros y estado de guardado.
4. Catálogo operativo y responsables.
5. Gestionar, compartir, configuración y ayuda.

### Reglas

- Cada pantalla tiene un foco primario reconocible en menos de tres segundos.
- La etiqueta, el valor, la unidad y el estado permanecen próximos.
- El resumen precede al detalle; la acción destructiva exige confirmación y
  ofrece recuperación cuando sea posible.
- Los nombres de botones describen la acción operativa, no el formato técnico.
- Los avisos persistentes deben ocupar el mínimo espacio compatible con su
  comprensión y no desplazar innecesariamente la agenda.

## Sistema visual

### Tokens de referencia

Los tokens viven en las variables CSS de `apps/web/src/styles.css`, incluidos los
tokens de piloto beta al final del archivo. Las nuevas reglas deben reutilizar
roles, no introducir colores literales sin justificación.

| Rol | Referencia actual | Uso |
|---|---|---|
| Primario | `#4f7d32` | marca, encabezados y navegación |
| Acción primaria | `#365b2c` | guardar, confirmar y acciones principales |
| Fondo de página | `#edf1ec` | separación exterior |
| Superficie | `#ffffff` | paneles y controles |
| Texto principal | `#1e2a21` | lectura operativa |
| Texto secundario | `#69736b` | metadatos y ayuda |
| Borde | `#dfe5df` | separación estructural |
| Advertencia | `#fff3cd` / `#6b4700` | avisos con texto oscuro |
| Error | `#f9dddd` / `#8d2b2b` | errores y estados no ejecutados |

Las tarjetas beta usan roles semánticos separados para nómina, contratista,
mixta y sin responsable. En modo oscuro (tema G3 · Barra de marca) las
tarjetas son sólidas y vivas (teal, naranja y gris) con texto oscuro, sobre
superficies neutras; la barra superior y los encabezados de semana usan el verde
SIYS oscuro. No se reutilizan los colores pastel del modo claro. Los temas
alternativos se conservan en [temas/](design/temas/README.md). Con zoom del
navegador, la rejilla de mes escala las tarjetas (`styles/card-scale.css`):
la letra crece y el título admite dos líneas.
Los campos del detalle usan separación por línea y espacio, no una caja de
fondo por cada dato.

Los pares principales deben mantener, como mínimo, 4.5:1 para texto normal y
3:1 para texto grande o componentes no textuales. El color se acompaña con
etiqueta, icono, patrón, posición o texto.

### Tipografía

- Familia base: Arial, Segoe UI o una familia equivalente disponible localmente.
- Texto de actividad: no bajar de 11 px para el contenido operativo en la
  variante beta; el metadato puede usar 10 px si sigue siendo legible.
- Interfaz táctil: objetivos de al menos 44 px cuando la acción sea primaria o
  de navegación.
- No comprimir texto para que quepa: primero truncar con detalle accesible,
  divulgar progresivamente o cambiar la composición.

### Retícula y espaciado

- Escritorio: panel de catálogo + calendario modular de siete columnas.
- Móvil: agenda diaria como vista primaria; el mes es un selector superpuesto.
- Escala base recomendada: 4, 8, 12, 16, 24, 32 y 48 px.
- El espacio interior comunica pertenencia; el exterior separa grupos.
- Mantener alineación de bordes, ejes, líneas base y controles equivalentes.
- El encabezado de los siete días es una zona persistente: conserva una altura
  propia y permanece visible mientras se desplaza el calendario con contenido.

### Superficies, bordes e iconos

- Usar tarjetas sólo para actividades, grupos de catálogo o unidades accionables.
- Mantener radios y elevaciones por rol; no agregar sombra, borde y fondo cuando
  una sola señal sea suficiente.
- Las acciones esenciales llevan etiqueta visible. Un icono aislado requiere
  nombre accesible y no debe depender de la forma del glifo.
- La familia iconográfica debe ser coherente en grosor, caja y tamaño óptico.

### Movimiento

El movimiento es funcional y sobrio: solo `opacity`, `transform` y colores, de
120 a 240 ms. No hay canvas, 3D, partículas, rebotes ni escalonados. Los tokens
viven en `:root` de `styles.css`:

| Token | Valor | Uso |
|---|---|---|
| `--motion-fast` | 120 ms | hover, foco, botones, salida de diálogo/aviso, menú, cambio de mes |
| `--motion-base` | 180 ms | entrada de diálogo y aviso, cajón móvil |
| `--motion-slow` | 240 ms | reservado para superficies grandes |
| `--ease-standard` | `cubic-bezier(.2, 0, 0, 1)` | entradas y movimiento |
| `--ease-exit` | `cubic-bezier(.4, 0, 1, 1)` | salidas |
| `--dist-sm` | 6 px | desplazamiento máximo de una entrada |

- Con `prefers-reduced-motion: reduce` las tres duraciones valen `0 ms` y la
  regla global de `styles/responsive.css` desactiva además toda `transition` y
  `animation`. Una regla nueva que use los tokens hereda ese interruptor.
- Los `<dialog>` (incluido el detalle de tarjeta, siempre centrado) y su
  `::backdrop` entran y salen con fundido + 6 px mediante `@starting-style` y
  `transition-behavior: allow-discrete`; sin soporte del navegador no animan.
  Un diálogo cerrado no intercepta clics durante el fundido de salida.
- No usar `transition: all`: enumerar las propiedades (color, borde, sombra).
- Foco visible unificado: `--focus-ring-width` (3 px) y `--focus-ring-offset`
  (2 px) con el color `--focus`, que cumple ≥ 3:1 en ambos temas. Ningún control
  puede quitar el contorno sin dejar un sustituto (`.search-box:focus-within`).

## Responsive

| Rango | Experiencia | Criterio de aceptación |
|---|---|---|
| hasta 899 px | agenda diaria, acciones táctiles y mes superpuesto | sin overflow horizontal; navegación anterior/hoy/siguiente operable |
| 900–1199 px | tablero completo comprimido | columnas, filtros y acciones siguen distinguibles |
| 1200 px o más | tablero completo | catálogo y calendario comparables sin pérdida de jerarquía |

También se prueban 320×640, 390×844, 844×390, 768×1024, 1024×768 y 1440×900,
además de contenido largo, zoom, teclado, tema oscuro y altura reducida.

## Accesibilidad e interacción

- Mantener `lang="es"`, títulos descriptivos, nombres accesibles y foco visible.
- Las pestañas deben exponer `role=tablist`, `role=tab`, `aria-selected`,
  `aria-controls`, `role=tabpanel` y `aria-labelledby` de forma coherente.
- El orden de teclado debe seguir el recorrido visual y conservar el foco al
  cerrar diálogos o paneles.
- No depender sólo del color para nómina, contratistas, festivos, estados o
  errores.
- Respetar `prefers-reduced-motion` y evitar transiciones que retrasen la tarea.
- Validar con inspección del árbol accesible y revisión manual; las pruebas
  automatizadas no demuestran por sí solas una buena jerarquía.

## Estados y recuperación

Cada componente nuevo debe documentar sus estados y su recuperación. Como
mínimo:

- calendario: vacío, con actividades, festivo, domingo, fuera de mes, hoy,
  selección y arrastre;
- actividad: programada, confirmada, en ejecución, terminada, no ejecutada y
  cancelada;
- operación: guardando, guardado, error, solo lectura y control recuperable;
- importación y respaldo: vista previa, advertencia, éxito, conflicto,
  cancelación y deshacer.

## Rendimiento, privacidad y distribución

- Mantener el HTML autocontenido. El modo local debe funcionar sin solicitudes
  de red; stable/beta pueden usar Auth y PostgREST cuando reciben configuración
  cloud autorizada.
- No incorporar fuentes, iconos, imágenes ni dependencias remotas sin revisar
  licencia, peso y disponibilidad offline.
- No introducir datos operativos en capturas, fixtures, documentación pública o
  artefactos de distribución.
- Las preferencias visuales pueden vivir fuera del documento operativo; no deben
  cambiar la revisión ni contaminar respaldos.

## Puertas de promoción beta → estable

Una mejora visual beta sólo se promueve si:

- alcanza al menos 85/100 en la rúbrica visual web aprobada para la entrega,
  con la matriz de evaluación adjunta al cambio, y no tiene defectos críticos;
- conserva contenido, privacidad, persistencia, exportaciones y flujo operativo;
- pasa `npm run verify` y las pruebas de navegador en Chrome y Edge;
- pasa los seis viewports responsive sin overflow ni superposición;
- mantiene contraste, foco, navegación por teclado y estados accesibles;
- se revisa en claro, oscuro, impresión y exportación PNG cuando corresponda;
- se compara explícitamente contra la versión estable y se documenta la
  decisión de promoción.

## Registro de cambios de diseño

Cada cambio relevante debe registrar:

1. problema observado y evidencia;
2. criterio aplicado;
3. alcance —beta o estable—;
4. componentes y tokens afectados;
5. pruebas ejecutadas;
6. resultado antes de promover.

### 2026-08-05 — Resumen visual para múltiples tarjetas

- Problema observado: `＋N más` comunicaba la cantidad, pero no permitía
  reconocer rápidamente la composición del día ni el tipo de las tarjetas
  adicionales.
- Criterio aplicado: divulgación progresiva, similitud visual por categoría y
  una acción única para abrir el detalle completo; la información accesible no
  depende sólo del color.
- Alcance: rama feature local; no promovido a beta ni estable.
- Componentes afectados: `day-cards`, pila `day-overflow`, miniaturas de
  servicio/estado y apertura de la agenda diaria.
- Pruebas previstas: pruebas de contrato/documentación, smoke funcional y los
  seis viewports responsive.
- Resultado esperado: más contexto visual con el mismo punto de entrada para
  revisar y ordenar todas las tarjetas del día.

### 2026-08-05 — Densidad de días y orden en agenda

- Problema observado: la pila añadía demasiada altura a las celdas y la agenda
  diaria no permitía arrastrar sus tarjetas.
- Criterio aplicado: densidad adaptativa para estados de desborde y continuidad
  de la misma interacción de orden en calendario y detalle; se preservan foco,
  lectura y alternativa por botones.
- Alcance: rama feature local; no promovido a beta ni estable.
- Componentes afectados: tooltip de tarjeta, `day-detail-grid`, `day-reorder-hint`,
  `day-cell.has-overflow` y `day-overflow`.
- Pruebas previstas: reordenamiento funcional en agenda, tooltip con/sin
  observaciones y seis viewports responsive sin overflow.
- Resultado esperado: días más compactos sin perder señales y orden editable
  desde cualquier representación del día.

La beta es un canal de aprendizaje, no una excepción para saltarse accesibilidad,
privacidad o pruebas de regresión.

### 2026-08-19 — Legibilidad de tarjetas y exportación diaria local

- Problema observado: el icono de Programada tenía poco peso visual, las tarjetas
  reducían su contenido en días densos y las imágenes de pendientes mostraban
  iniciales en lugar de nombres completos.
- Criterio aplicado: mantener una métrica tipográfica estable, permitir el reflujo
  del contenido sin recortes y reutilizar un único renderizador para exportaciones
  de pendientes y de día.
- Alcance: implementación local; no promovida a beta ni estable.
- Componentes afectados: `activity-card`, marcador de estado Programada, agenda
  diaria, detalle del día y exportación PNG de lista.
- Pruebas ejecutadas: `npm run build`, smoke responsive en seis viewports y
  descarga local de PNG de día y Pendiente con nombres completos.
- Resultado esperado: reconocer el estado rápidamente, leer el contenido sin
  depender de un zoom concreto y compartir una fecha operativa sin rehacer filtros.

### 2026-08-19 — Tarjeta-resumen fija para contenido largo

- Problema observado: permitir que cliente, sede y responsables envolvieran el
  texto hizo que una tarjeta pasara de 128 a 140 px en una misma celda y que un
  día alcanzara 450 px de alto con datos largos.
- Criterio aplicado: separar resumen de detalle; mantener dos filas fijas,
  truncar sólo la representación visual con elipsis y conservar el contenido
  completo en el detalle y `aria-label`; la tooltip visual queda reservada a las
  observaciones.
- Alcance: implementación local; no promovida a beta ni estable.
- Componentes afectados: `buildActivityCard`, resumen compacto de responsables,
  `activity-card`, agenda móvil y tarjetas del detalle diario.
- Pruebas ejecutadas: 129 pruebas de contrato, build autocontenido, viewport
  desktop de 1440 px y viewport móvil de 390 px con cliente/sede largos y
  hasta cuatro responsables; no hubo overflow ni crecimiento variable.
- Resultado esperado: todas las tarjetas conservan la misma altura; el cliente
  y los responsables se reconocen arriba, la sede abajo y el detalle completo
  se consulta al abrir la tarjeta.

### 2026-08-19 — Alineación de indicadores de tarjeta

- Problema observado: la flecha de reprogramación ocupaba una tercera línea en
  la columna de acciones, el checkbox se alineaba arriba y el icono de En
  ejecución no conservaba la composición visual anterior.
- Criterio aplicado: reservar cajas de tamaño constante, centrar controles
  reemplazados y mantener la flecha junto al código de servicio, fuera de la
  columna de acciones.
- Alcance: implementación local; no promovida a beta ni estable.
- Componentes afectados: `rescheduled-indicator`, `activity-select`,
  `status-icon-in_progress` y `card-flags`.
- Pruebas ejecutadas: tarjetas Programada, Confirmada y En ejecución, con y sin
  reprogramación; todas conservaron 48 px, sin overflow ni superposición.
- Resultado esperado: reconocer estado, reprogramación y selección sin que un
  indicador altere la jerarquía ni desdibuje el contenido.

### 2026-08-19 — Acceso directo a la imagen de un día

- Problema observado: la agenda completa sólo era accesible desde el apilado de
  días con más de tres tarjetas, por lo que la descarga diaria no era descubrible
  para cualquier otra fecha.
- Criterio aplicado: integrar la acción en **Compartir** y pedir únicamente la
  fecha; conservar la acción contextual de la agenda como atajo adicional.
- Ajuste visual: representar En ejecución con un triángulo CSS de caja constante
  para evitar las variaciones de alineación del glifo de reproducción.
- Alcance: implementación local; no promovida a beta ni estable.
- Resultado esperado: descargar cualquier día desde un recorrido único y reconocer
  el estado En ejecución sin que el icono cambie de tamaño o línea base.
