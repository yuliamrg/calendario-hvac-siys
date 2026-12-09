# Catálogo de temas oscuros

Tres direcciones de tema oscuro salieron de la Fase 2 (base visual). Solo una
está activa; las otras dos se guardan aquí como referencia para un futuro
catálogo de temas. Nada de esta carpeta se compila ni entra en `dist/`.

| Tema | Archivo | Estado |
|---|---|---|
| G1 · Grafito + verde | [g1-grafito-verde.css](g1-grafito-verde.css) | Referencia, no compilado |
| G2 · Pino profundo | [g2-pino-profundo.css](g2-pino-profundo.css) | Referencia, no compilado |
| G3 · Barra de marca | `apps/web/src/styles.css` (tokens) y `apps/web/src/styles/theme-dark.css` (reglas) | **Activo** |

## Qué es cada tema

- **G1 · Grafito + verde.** Grafito neutro puro, sin tinte. El verde SIYS es
  solo acento: pastilla de hoy, botón primario, foco, selección y un filo bajo
  la barra superior (que es casi negra). Sobrio, el más cercano a un tema
  "genérico" oscuro.
- **G2 · Pino profundo.** Superficies con tinte verde frío (esmeralda oscuro,
  nunca oliva ni marrón). Más inmersivo y con más identidad de marca; acento
  verde claro.
- **G3 · Barra de marca (activo).** Superficies neutras como G1; la barra
  superior y los encabezados de semana usan el verde SIYS oscuro sólido con
  texto blanco, igual que en el tema claro. La marca vive en la barra.

En los tres, las tarjetas son sólidas (nómina en teal, contratista en naranja,
sin responsable en gris) con texto oscuro, y la profundidad se expresa por
luminosidad: fondo < panel < celda < superficie < control < elevado
(diálogos y menús).

## Tokens clave

| Token | G1 | G2 | G3 |
|---|---|---|---|
| `--page-bg` | `#111111` | `#061410` | `#111111` |
| `--calendar-bg` | `#151515` | `#0a1d17` | `#151515` |
| `--day-bg` | `#1b1b1b` | `#0f271f` | `#1b1b1b` |
| `--surface` | `#202020` | `#163129` | `#202020` |
| `--surface-2` | `#2e2e2e` | `#24473c` | `#2e2e2e` |
| `--elevated` | `#262626` | `#1a3a30` | `#262626` |
| `--topbar-bg` | `#171717` | `#0a221a` | `#2b5a22` |
| `--header-bg` | `#222222` | `#16362d` | `#2b5a22` |
| `--line` / `--line-strong` | `#2f2f2f` / `#444444` | `#24473c` / `#396558` | `#2f2f2f` / `#444444` |
| `--control-border` | `#8d8d8d` | `#85ada1` | `#8d8d8d` |
| `--ink` | `#f2f2f2` | `#eef6f2` | `#f2f2f2` |
| `--muted` | `#b4b4b4` | `#b2c2bd` | `#b4b4b4` |
| `--green` / `--primary-action` | `#2a6b22` | `#1f7a3a` | `#2a6b22` |
| `--green-700` / `--focus` | `#86d160` | `#7fe08c` | `#8ad664` |
| `--green-800` | `#bde89f` | `#b4f3bb` | `#bde89f` |
| `--activity-card-payroll-bg` | `#4fb6ab` | `#56c2b4` | `#4fb6ab` |
| `--activity-card-contractor-bg` | `#f08a45` | `#f59a4f` | `#f08a45` |
| `--activity-card-unassigned-bg` | `#4f5358` | `#405951` | `#4f5358` |
| `--holiday` | `#f5b94a` | `#f5b94a` | `#f5b94a` |

## Contrastes WCAG (mínimos medidos)

Medidos con la fórmula de luminancia relativa de WCAG 2.x sobre los tokens.
Umbrales: 7:1 para texto principal, tarjetas y estados; 4,5:1 para texto
secundario y acentos; 3:1 para bordes, foco y franjas.

| Par | Mínimo | G1 | G2 | G3 |
|---|---|---|---|---|
| Texto principal / página | 7 | 16,87 | 17,13 | 16,87 |
| Texto principal / superficie 2 (control) | 7 | 12,13 | 9,36 | 12,13 |
| Texto principal / diálogo (elevado) | 7 | 13,52 | 11,29 | 13,52 |
| Texto secundario / superficie 2 | 4,5 | 6,55 | 5,56 | 6,55 |
| Texto de tarjeta nómina / fondo de tarjeta | 7 | 7,40 | 7,97 | 7,40 |
| Texto de tarjeta contratista / fondo de tarjeta | 7 | 7,18 | 8,20 | 7,18 |
| Texto de tarjeta sin responsable / fondo | 7 | 7,75 | 7,59 | 7,75 |
| Franja de nómina / celda | 3 | 12,73 | 12,29 | 12,73 |
| Franja sin responsable / celda | 3 | 7,11 | 7,14 | 7,11 |
| Rótulo de festivo / celda festiva | 4,5 | 9,04 | 8,70 | 9,04 |
| Borde de control / superficie | 3 | 4,91 | 5,64 | 4,91 |
| Anillo de foco / día | 3 | 9,27 | 9,73 | 9,75 |
| Texto de botón primario / fondo | 4,5 | 6,51 | 5,38 | 6,51 |
| Pastilla "hoy" (blanco / acento) | 4,5 | 6,51 | 5,38 | 6,51 |
| Encabezado de semana (blanco / verde) | 4,5 | n/a | n/a | 8,11 |
| Estados: éxito, advertencia, error (texto / fondo) | 7 | 9,81 / 9,42 / 9,10 | 9,46 / 7,13 / 9,35 | 9,81 / 9,42 / 9,10 |

Los tres cumplen todos los umbrales; el menor margen es 0,13 (G2,
advertencia) y 0,18 (G1 y G3, texto de contratista sobre su tarjeta). Para
comparar, el tema oscuro anterior (oliva) tenía 3,55:1 en el encabezado de
semana y en la pastilla "hoy", por debajo de 4,5:1.

## Cómo aplicarlo en un catálogo futuro

Un tema oscuro es un bloque de tokens más un conjunto pequeño de reglas que los
tokens no resuelven (barra superior, encabezados, diálogos, controles).

1. Dar a cada tema un identificador, por ejemplo `data-theme-palette="g3"`,
   independiente de `data-theme="dark"` (claro/oscuro/sistema no cambia).
2. Mover cada tema a su bloque `html[data-theme="dark"][data-theme-palette="..."]`
   con sus tokens; las reglas de `theme-dark.css` que solo cambian por tokens
   pasan a leer `var(--...)`, y las específicas de G3 (barra y encabezados en
   verde sólido) quedan dentro de su bloque.
3. Persistir la elección como una preferencia visual más, junto al modo, sin
   entrar en el documento, el respaldo ni la revisión.
4. Mantener `@media print` con el reinicio a claro y validar cada tema con la
   tabla de contrastes de arriba antes de publicarlo.

Los archivos `g1-...css` y `g2-...css` son reemplazos completos del tema oscuro
(tokens y reglas); sirven como punto de partida, no como código listo.

## Pendiente futuro

- [ ] **Catálogo de temas (G1, G2…)**: selector de tema con los tres de arriba
  y, más adelante, colores configurables. Esta carpeta es la fuente; no se
  duplica en otros documentos.
