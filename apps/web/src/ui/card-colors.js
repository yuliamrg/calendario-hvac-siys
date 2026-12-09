import {
  ACTIVITY_STATUSES,
  RESPONSIBLE_TYPES,
  SERVICE_TYPES
} from "@siys-sync/platform/domain/calendar-enums.js";

// Colores de tarjeta configurables: lógica pura (sin DOM salvo `applyCardColor`,
// que sólo escribe atributos `data-*`). Cada usuario elige qué categoría
// representa el color y qué color tiene cada valor; es una preferencia por
// navegador (`uiPreferences.cardColors`) y no toca el documento.
//
// Los hexadecimales de CARD_COLOR_SWATCHES se espejan en
// `styles/card-colors.css` (tokens `--swatch-<id>-*`); tests/card-colors.test.mjs
// comprueba que ambos coinciden y calcula todos los contrastes.

export const CARD_COLOR_DEFAULT_CATEGORY = "responsibleType";

export const CARD_COLOR_CATEGORIES = Object.freeze([
  Object.freeze({
    key: "responsibleType",
    label: "Tipo de responsable",
    hint: "Nómina, contratista o equipo mixto (la combinación de colores de siempre)."
  }),
  Object.freeze({
    key: "serviceType",
    label: "Tipo de servicio",
    hint: "Preventivo, correctivo, emergencia, diagnóstico, garantía o administrativo."
  }),
  Object.freeze({
    key: "status",
    label: "Estado",
    hint: "Programada, confirmada, en ejecución, terminada y demás estados."
  }),
  Object.freeze({
    key: "responsible",
    label: "Responsable",
    hint: "Cada persona tiene su color; con varios responsables la tarjeta se parte en dos."
  }),
  Object.freeze({
    key: "client",
    label: "Cliente",
    hint: "Cada cliente tiene su color."
  })
]);

// Gris reservado: "sin responsable" (o sin cliente). No es seleccionable.
export const CARD_COLOR_RESERVED_LABELS = Object.freeze({
  responsibleType: "Sin responsable",
  serviceType: "",
  status: "",
  responsible: "Sin responsable",
  client: "Sin cliente"
});

const swatch = (id, name, light, dark, exportLight, exportDark) => Object.freeze({
  id,
  name,
  light: Object.freeze(light),
  dark: Object.freeze(dark),
  export: Object.freeze({ light: Object.freeze(exportLight), dark: Object.freeze(exportDark) })
});

// Gama curada, ordenada por distinción (también para deuteranopía y
// protanopía). Verde azulado y naranja son los colores históricos de nómina y
// contratista. Cada variante define relleno (bg), texto (ink) y franja (accent);
// `export` son los colores del PNG (relleno tenue y franja).
export const CARD_COLOR_SWATCHES = Object.freeze([
  swatch("teal", "Verde azulado",
    { bg: "#9bc1bc", ink: "#17302d", accent: "#477d77" },
    { bg: "#4fb6ab", ink: "#031a17", accent: "#9cece3" },
    { bg: "#e6f1ef", accent: "#58a29a" }, { bg: "#1d3a37", accent: "#4fb6ab" }),
  swatch("orange", "Naranja",
    { bg: "#f5aa77", ink: "#4b270e", accent: "#a4480c" },
    { bg: "#f08a45", ink: "#2a1002", accent: "#ffbf8c" },
    { bg: "#fff0e4", accent: "#ed7d31" }, { bg: "#3d2a1c", accent: "#f08a45" }),
  swatch("blue", "Azul",
    { bg: "#75aef5", ink: "#0c1f35", accent: "#2474cf" },
    { bg: "#5fa1f3", ink: "#010e23", accent: "#a8ceff" },
    { bg: "#e1edfd", accent: "#2474cf" }, { bg: "#1c2f46", accent: "#5fa1f3" }),
  swatch("sky", "Celeste",
    { bg: "#a6e2fb", ink: "#0a3341", accent: "#0581a3" },
    { bg: "#70ccee", ink: "#002430", accent: "#7dd9fc" },
    { bg: "#ebf9fe", accent: "#0581a3" }, { bg: "#0a3341", accent: "#70ccee" }),
  swatch("coral", "Coral",
    { bg: "#f08e8b", ink: "#321313", accent: "#c04448" },
    { bg: "#ef7e7c", ink: "#220606", accent: "#ffb4b1" },
    { bg: "#fce6e5", accent: "#c04448" }, { bg: "#442322", accent: "#ef7e7c" }),
  swatch("magenta", "Magenta",
    { bg: "#d997d2", ink: "#2f182d", accent: "#a64ba0" },
    { bg: "#d285cb", ink: "#1d081c", accent: "#f0b3ea" },
    { bg: "#f7e8f5", accent: "#a64ba0" }, { bg: "#3c243a", accent: "#d285cb" }),
  swatch("rose", "Rosa",
    { bg: "#fec5da", ink: "#41232f", accent: "#b84379" },
    { bg: "#eda6c1", ink: "#311420", accent: "#feb0ce" },
    { bg: "#fff2f7", accent: "#b84379" }, { bg: "#41232f", accent: "#eda6c1" }),
  swatch("turquoise", "Turquesa",
    { bg: "#56d3da", ink: "#023538", accent: "#01858a" },
    { bg: "#24c1c9", ink: "#002527", accent: "#72dee4" },
    { bg: "#daf5f7", accent: "#01858a" }, { bg: "#023538", accent: "#24c1c9" }),
  swatch("violet", "Violeta",
    { bg: "#b9a2ee", ink: "#251c36", accent: "#815ac4" },
    { bg: "#af92eb", ink: "#170e27", accent: "#d1befe" },
    { bg: "#f0ebfb", accent: "#815ac4" }, { bg: "#312844", accent: "#af92eb" }),
  swatch("lilac", "Lila",
    { bg: "#dadbfc", ink: "#2b2a46", accent: "#6e62cd" },
    { bg: "#c5c5f7", ink: "#1d1b36", accent: "#c4c4ff" },
    { bg: "#f7f7fe", accent: "#6e62cd" }, { bg: "#2b2a46", accent: "#c5c5f7" })
]);

// Tinta única de las tarjetas partidas en dos colores (el texto cruza ambas
// mitades): cumple 7:1 sobre todos los rellenos de la gama en ambos temas.
export const CARD_COLOR_SPLIT_INK = "#0d0b0a";

const swatchById = new Map(CARD_COLOR_SWATCHES.map((item) => [item.id, item]));

export const cardColorSwatchById = (id) => swatchById.get(id) ?? null;
export const isCardColorSwatchId = (id) => typeof id === "string" && swatchById.has(id);

// Asignación predeterminada. Tipo de responsable: los colores de siempre.
// Servicio y estado: mapa fijo pensado (cada par es distinguible también con
// daltonismo). Responsable y cliente: asignación persistida sin choques (ver
// assignCardColors); cardColorHash sólo es el respaldo de un valor aún sin asignar.
export const CARD_COLOR_DEFAULT_ASSIGNMENTS = Object.freeze({
  responsibleType: Object.freeze({ payroll: "teal", contractor: "orange" }),
  serviceType: Object.freeze({
    preventive: "blue",
    corrective: "orange",
    emergency: "coral",
    diagnostic: "teal",
    warranty: "magenta",
    administrative: "lilac"
  }),
  status: Object.freeze({
    scheduled: "sky",
    confirmed: "blue",
    in_progress: "orange",
    completed: "teal",
    not_executed: "coral",
    cancelled: "rose",
    to_schedule: "magenta"
  })
});

const HASHED_CATEGORIES = new Set(["responsible", "client"]);
const RESPONSIBLE_TYPE_ORDER = Object.freeze(["payroll", "contractor"]);
const MAX_KEY_LENGTH = 160;
const MAX_OVERRIDES_PER_CATEGORY = 1000;

// FNV-1a de 32 bits: estable entre sesiones, equipos y navegadores.
export function cardColorHash(text) {
  let hash = 0x811c9dc5;
  const value = String(text);
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export const isCardColorCategory = (key) => CARD_COLOR_CATEGORIES.some((item) => item.key === key);

export function cardColorCategory(key) {
  return CARD_COLOR_CATEGORIES.find((item) => item.key === key) ?? CARD_COLOR_CATEGORIES[0];
}

// --- Preferencias -----------------------------------------------------------

export function defaultCardColorPreferences() {
  return { category: CARD_COLOR_DEFAULT_CATEGORY, overrides: {}, assignments: {} };
}

function cleanColorMap(entries) {
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) return null;
  const clean = {};
  let count = 0;
  for (const [key, id] of Object.entries(entries)) {
    if (count >= MAX_OVERRIDES_PER_CATEGORY) break;
    if (!key || key.length > MAX_KEY_LENGTH || !isCardColorSwatchId(id)) continue;
    clean[key] = id;
    count += 1;
  }
  return count ? clean : null;
}

export function normalizeCardColorPreferences(raw) {
  const result = defaultCardColorPreferences();
  if (!raw || typeof raw !== "object") return result;
  if (isCardColorCategory(raw.category)) result.category = raw.category;
  const source = raw.overrides && typeof raw.overrides === "object" ? raw.overrides : {};
  const assigned = raw.assignments && typeof raw.assignments === "object" ? raw.assignments : {};
  for (const category of CARD_COLOR_CATEGORIES) {
    const overrides = cleanColorMap(source[category.key]);
    if (overrides) result.overrides[category.key] = overrides;
    const assignments = HASHED_CATEGORIES.has(category.key) ? cleanColorMap(assigned[category.key]) : null;
    if (assignments) result.assignments[category.key] = assignments;
  }
  return result;
}

export function cardColorPreferencesAreDefault(preferences) {
  const prefs = normalizeCardColorPreferences(preferences);
  return prefs.category === CARD_COLOR_DEFAULT_CATEGORY
    && !Object.keys(prefs.overrides).length
    && !Object.keys(prefs.assignments).length;
}

// Colores de tipo de responsable sin cambios: la tarjeta conserva las variantes
// `payroll`/`contractor`/`mixed`/`unassigned` de siempre.
export function cardColorUsesLegacyLook(preferences) {
  const prefs = normalizeCardColorPreferences(preferences);
  return prefs.category === CARD_COLOR_DEFAULT_CATEGORY && !prefs.overrides[CARD_COLOR_DEFAULT_CATEGORY];
}

export function defaultCardColorSwatchId(category, key, preferences = null) {
  if (HASHED_CATEGORIES.has(category)) {
    const assigned = preferences ? normalizeCardColorPreferences(preferences).assignments[category]?.[key] : null;
    return assigned ?? CARD_COLOR_SWATCHES[cardColorHash(key) % CARD_COLOR_SWATCHES.length].id;
  }
  return CARD_COLOR_DEFAULT_ASSIGNMENTS[category]?.[key] ?? null;
}

// Prioridad: elección manual, asignación persistida y, sin ninguna, el hash.
export function cardColorSwatchIdFor(preferences, category, key) {
  const prefs = normalizeCardColorPreferences(preferences);
  return prefs.overrides[category]?.[key] ?? defaultCardColorSwatchId(category, String(key), prefs);
}

// ¿Hay valores de la categoría sin color asignado ni elegido?
export function cardColorNeedsAssignment(preferences, category, values) {
  if (!HASHED_CATEGORIES.has(category)) return false;
  const prefs = normalizeCardColorPreferences(preferences);
  return values.some((value) => !prefs.assignments[category]?.[value.key] && !prefs.overrides[category]?.[value.key]);
}

// Asignación persistida sin choques (Responsable y Cliente). Cada valor sin color
// recibe el color de la gama menos usado entre los valores vigentes del modo
// (asignaciones y elecciones manuales); en empate, el primero de la gama. Los
// pendientes se procesan por nombre (localeCompare "es") y luego por id, así que
// el mismo catálogo da siempre el mismo resultado. Agregar un valor no cambia los
// ya asignados. Devuelve las mismas preferencias si no hay nada que asignar.
export function assignCardColors(preferences, category, values) {
  const prefs = normalizeCardColorPreferences(preferences);
  if (!HASHED_CATEGORIES.has(category) || !cardColorNeedsAssignment(prefs, category, values)) return prefs;
  const present = new Set(values.map((value) => value.key));
  const assigned = { ...(prefs.assignments[category] ?? {}) };
  const overrides = prefs.overrides[category] ?? {};
  const counts = new Map(CARD_COLOR_SWATCHES.map((item) => [item.id, 0]));
  for (const key of present) {
    const id = overrides[key] ?? assigned[key];
    if (id) counts.set(id, counts.get(id) + 1);
  }
  const pending = values
    .filter((value) => !assigned[value.key] && !overrides[value.key])
    .sort((left, right) => textCompare(left.label, right.label) || (left.key < right.key ? -1 : 1));
  for (const value of pending) {
    const best = CARD_COLOR_SWATCHES.reduce((pick, item) => (counts.get(item.id) < counts.get(pick.id) ? item : pick));
    assigned[value.key] = best.id;
    counts.set(best.id, counts.get(best.id) + 1);
  }
  return { ...prefs, assignments: { ...prefs.assignments, [category]: assigned } };
}

export function withCardColorCategory(preferences, category) {
  const prefs = normalizeCardColorPreferences(preferences);
  return { ...prefs, category: isCardColorCategory(category) ? category : prefs.category };
}

// Un override igual al color predeterminado se elimina: así elegir el color
// original de un valor vuelve exactamente al estado inicial.
export function withCardColorOverride(preferences, category, key, swatchId) {
  const prefs = normalizeCardColorPreferences(preferences);
  if (!isCardColorCategory(category) || !key || !isCardColorSwatchId(swatchId)) return prefs;
  const overrides = { ...prefs.overrides };
  const current = { ...(overrides[category] ?? {}) };
  // Con colores asignados, elegir el asignado elimina el override; sin asignación se
  // conserva (si no, el valor podría recibir otro color después).
  const hashed = HASHED_CATEGORIES.has(category);
  const baseline = hashed ? prefs.assignments[category]?.[key] : defaultCardColorSwatchId(category, String(key));
  if (swatchId === baseline) delete current[key];
  else current[key] = swatchId;
  if (Object.keys(current).length) overrides[category] = current;
  else delete overrides[category];
  return { ...prefs, overrides };
}

// --- Valores de cada categoría ---------------------------------------------

const textCompare = (left, right) => left.localeCompare(right, "es", { sensitivity: "base" });

export function cardColorValues(category, { responsibles = [], clients = [] } = {}) {
  if (category === "responsibleType") {
    return RESPONSIBLE_TYPE_ORDER.map((key) => ({ key, label: RESPONSIBLE_TYPES[key], detail: "" }));
  }
  if (category === "serviceType") {
    return Object.entries(SERVICE_TYPES).map(([key, label]) => ({ key, label, detail: "" }));
  }
  if (category === "status") {
    return Object.entries(ACTIVITY_STATUSES).map(([key, label]) => ({ key, label, detail: "" }));
  }
  if (category === "responsible") {
    return responsibles
      .filter((item) => item?.id !== undefined && item?.id !== null && item?.name)
      .map((item) => ({
        key: String(item.id),
        label: String(item.name),
        detail: RESPONSIBLE_TYPES[item.responsibleType] ?? ""
      }))
      .sort((left, right) => textCompare(left.label, right.label));
  }
  if (category === "client") {
    return clients
      .filter((item) => item?.id !== undefined && item?.id !== null && item?.name)
      .map((item) => ({ key: String(item.id), label: String(item.name), detail: "" }))
      .sort((left, right) => textCompare(left.label, right.label));
  }
  return [];
}

// --- Resolución del color de una actividad ---------------------------------

const unassignedColor = (category, keys = []) => Object.freeze({
  category,
  variant: "unassigned",
  keys: Object.freeze(keys),
  swatches: Object.freeze([])
});

const swatchColor = (category, keys, preferences) => {
  const first = keys.slice(0, 2);
  return Object.freeze({
    category,
    variant: null,
    keys: Object.freeze(first),
    swatches: Object.freeze(first.map((key) => cardColorSwatchIdFor(preferences, category, key)))
  });
};

// `responsibles` es la presentación de responsables (activityResponsiblePresentation).
// Devuelve { variant, swatches, keys }:
//  - variant (payroll/contractor/mixed/unassigned/unknown) conserva la apariencia
//    histórica: ocurre en el modo predeterminado sin cambios y para "sin valor".
//  - swatches (0 a 2 ids de la gama): con dos, la tarjeta se parte en diagonal.
export function resolveCardColor(activity, responsibles, preferences) {
  const prefs = normalizeCardColorPreferences(preferences);
  const { category } = prefs;
  const entries = Array.isArray(responsibles?.entries) ? responsibles.entries : [];

  if (category === "responsibleType") {
    if (!entries.length) return unassignedColor(category);
    const present = new Set(entries.map((entry) => entry.responsibleType));
    const keys = RESPONSIBLE_TYPE_ORDER.filter((key) => present.has(key));
    const customized = keys.some((key) => prefs.overrides.responsibleType?.[key]);
    if (!keys.length || !customized) {
      return Object.freeze({
        category,
        variant: responsibles.visualVariant,
        keys: Object.freeze(keys),
        swatches: Object.freeze([])
      });
    }
    return swatchColor(category, keys, prefs);
  }

  if (category === "serviceType" || category === "status") {
    const key = category === "serviceType" ? activity?.serviceType : activity?.status;
    return CARD_COLOR_DEFAULT_ASSIGNMENTS[category][key]
      ? swatchColor(category, [key], prefs)
      : unassignedColor(category);
  }

  if (category === "responsible") {
    const keys = [...new Set(entries.map((entry) => String(entry.id)))];
    return keys.length ? swatchColor(category, keys, prefs) : unassignedColor(category);
  }

  const clientId = activity?.clientId;
  return clientId === undefined || clientId === null || clientId === ""
    ? unassignedColor("client")
    : swatchColor("client", [String(clientId)], prefs);
}

// Dos valores con el mismo color no necesitan partirse.
export function cardColorSplitSwatches(color) {
  const [first, second] = color.swatches;
  return first && second && first !== second ? [first, second] : first ? [first] : [];
}

// Clase de la variante histórica ("" cuando el color viene de la gama).
export const cardColorVariantClass = (color) => color.variant ?? "";

// Escribe la gama en el elemento como `data-swatch` / `data-swatch-b` (el CSS
// resuelve el tema). La variante histórica va como clase: ver cardColorVariantClass.
export function applyCardColor(element, color) {
  delete element.dataset.swatch;
  delete element.dataset.swatchB;
  const [first, second] = color.variant ? [] : cardColorSplitSwatches(color);
  if (first) element.dataset.swatch = first;
  if (second) element.dataset.swatchB = second;
  return element;
}

// --- Exportaciones PNG ------------------------------------------------------

// Colores históricos del PNG (relleno, franja) por variante. Se conservan tal
// cual para que el modo predeterminado produzca el mismo PNG de siempre.
const LEGACY_EXPORT_COLORS = Object.freeze({
  payroll: Object.freeze({ light: ["#e6f1ef", "#58a29a"], dark: ["#1d3a37", "#4fb6ab"] }),
  contractor: Object.freeze({ light: ["#fff0e4", "#ed7d31"], dark: ["#3d2a1c", "#f08a45"] }),
  mixed: Object.freeze({ light: ["#f7eee6", "#a87c63"], dark: ["#33302a", "#b5e58f"] }),
  unassigned: Object.freeze({ light: ["#f0f1ef", "#8b928b"], dark: ["#2e3033", "#a2a7ad"] })
});
// Las listas (día y pendientes) siempre usaron la franja del tema claro.
const LEGACY_LIST_ACCENTS = Object.freeze({
  payroll: "#58a29a",
  contractor: "#ed7d31",
  mixed: "#a87c63",
  unassigned: "#8b928b"
});

const legacyVariant = (variant) => LEGACY_EXPORT_COLORS[variant] ? variant : "payroll";

// { bg, bgB | null, accent } para la tarjeta del PNG del mes.
export function cardColorExportColors(color, dark) {
  const theme = dark ? "dark" : "light";
  if (color.variant) {
    const [bg, accent] = LEGACY_EXPORT_COLORS[legacyVariant(color.variant)][theme];
    return { bg, bgB: null, accent };
  }
  const [first, second] = cardColorSplitSwatches(color).map((id) => swatchById.get(id).export[theme]);
  return { bg: first.bg, bgB: second?.bg ?? null, accent: first.accent };
}

// Franja de una fila de los PNG de lista (día y pendientes).
export function cardColorListAccent(color, dark) {
  if (color.variant) return LEGACY_LIST_ACCENTS[legacyVariant(color.variant)];
  return cardColorExportColors(color, dark).accent;
}

// Leyenda de los PNG: los valores presentes en las actividades, en orden canónico
// (el de la categoría: servicio MP..AD, estados de ACTIVITY_STATUSES, personas y
// clientes por nombre; en tipo de responsable: nómina, contratista, mixto) y al final
// el gris reservado. Devuelve [{ label, color }] con `color` listo para
// cardColorLegendSwatchColors. `values` es cardColorValues(category, catálogo).
export function cardColorLegendEntries({ category, values, activities, resolve, preferences, reservedLabel }) {
  const prefs = normalizeCardColorPreferences(preferences);
  const legacy = cardColorUsesLegacyLook(prefs);
  const present = new Set();
  let reserved = false;
  for (const activity of activities) {
    const color = resolve(activity);
    if (color.variant === "unassigned") reserved = true;
    else if (category === "responsibleType") {
      present.add(color.keys.length > 1 ? "mixed" : color.keys[0] ?? "payroll");
    } else for (const key of color.keys) present.add(key);
  }
  const swatchOf = (key) => cardColorSwatchIdFor(prefs, category, key);
  const entries = values
    .filter((value) => present.has(value.key))
    .map((value) => ({
      label: value.label,
      color: legacy ? { variant: value.key, swatches: [] } : { variant: null, swatches: [swatchOf(value.key)] }
    }));
  if (category === "responsibleType" && present.has("mixed")) {
    entries.push({
      label: "Equipo mixto",
      color: legacy
        ? { variant: "mixed", swatches: [] }
        : { variant: null, swatches: RESPONSIBLE_TYPE_ORDER.map(swatchOf) }
    });
  }
  if (reserved) entries.push({ label: reservedLabel || "Sin valor", color: { variant: "unassigned", swatches: [] } });
  return entries;
}

// Colores de la muestra de la leyenda: como la tarjeta del PNG, pero el equipo
// mixto histórico se muestra partido (nómina | contratista).
export function cardColorLegendSwatchColors(color, dark) {
  if (color.variant === "mixed") {
    const theme = dark ? "dark" : "light";
    return {
      bg: LEGACY_EXPORT_COLORS.payroll[theme][0],
      bgB: LEGACY_EXPORT_COLORS.contractor[theme][0],
      accent: LEGACY_EXPORT_COLORS.mixed[theme][1]
    };
  }
  return cardColorExportColors(color, dark);
}

// --- Contraste (WCAG 2.x) ---------------------------------------------------

export function cardColorLuminance(hex) {
  const value = hex.replace("#", "");
  const [red, green, blue] = [0, 2, 4].map((offset) => {
    const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function cardColorContrast(first, second) {
  const a = cardColorLuminance(first);
  const b = cardColorLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
