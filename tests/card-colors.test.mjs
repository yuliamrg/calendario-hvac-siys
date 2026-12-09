import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { ACTIVITY_STATUSES, SERVICE_TYPES } from "../packages/platform/src/domain/calendar-enums.js";
import { activityResponsiblePresentation } from "../apps/web/src/ui/activity-presentation.js";
import {
  CARD_COLOR_CATEGORIES,
  CARD_COLOR_DEFAULT_ASSIGNMENTS,
  CARD_COLOR_SPLIT_INK,
  CARD_COLOR_SWATCHES,
  applyCardColor,
  assignCardColors,
  cardColorNeedsAssignment,
  cardColorContrast,
  cardColorExportColors,
  cardColorHash,
  cardColorLegendEntries,
  cardColorLegendSwatchColors,
  cardColorListAccent,
  cardColorPreferencesAreDefault,
  cardColorSwatchIdFor,
  cardColorUsesLegacyLook,
  cardColorValues,
  cardColorVariantClass,
  defaultCardColorPreferences,
  defaultCardColorSwatchId,
  normalizeCardColorPreferences,
  resolveCardColor,
  withCardColorCategory,
  withCardColorOverride
} from "../apps/web/src/ui/card-colors.js";

const cssPath = fileURLToPath(new URL("../apps/web/src/styles/card-colors.css", import.meta.url));
const css = readFileSync(cssPath, "utf8");

// --- Utilidades de color (independientes del módulo bajo prueba) ------------

const toRgb = (hex) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
const toHex = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
const over = (foreground, alpha, background) => {
  const top = toRgb(foreground);
  const bottom = toRgb(background);
  return toHex(top.map((value, index) => value * alpha + bottom[index] * (1 - alpha)));
};
const linear = (value) => {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
};
const encode = (value) => 255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const MACHADO = {
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]
};
const simulate = (hex, kind) => {
  if (!kind) return hex;
  const [red, green, blue] = toRgb(hex).map(linear);
  return toHex(MACHADO[kind].map(([a, b, c]) => encode(Math.max(0, Math.min(1, a * red + b * green + c * blue)))));
};
const lab = (hex) => {
  const [red, green, blue] = toRgb(hex).map(linear);
  const x = (0.4124564 * red + 0.3575761 * green + 0.1804375 * blue) / 0.95047;
  const y = 0.2126729 * red + 0.7151522 * green + 0.072175 * blue;
  const z = (0.0193339 * red + 0.119192 * green + 0.9503041 * blue) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
};
const deltaE = (first, second) => Math.hypot(...lab(first).map((value, index) => value - lab(second)[index]));

const LEGACY_IDS = new Set(["teal", "orange"]);
const themes = ["light", "dark"];

// Fondos reales de celda y de pila de desborde (styles.css y theme-dark.css).
const CELL_BACKGROUNDS = {
  light: [
    "#ffffff", // día
    "#f2f4f1", // fuera del mes
    "#f6f8f5", // pila de desborde (--surface-2)
    "#e5f2dc", // arrastrando
    over("#d9d9d9", 0.36, "#ffffff"), // sábado
    over("#f8cbad", 0.42, "#ffffff"), // domingo
    over("#f8cbad", 0.72, "#ffffff") // festivo (la zona más oscura del degradado)
  ],
  dark: [
    "#1b1b1b", // día
    "#131313", // fuera del mes
    "#202020", // pila de desborde (--surface)
    "#2e2e2e", // pila al enfocar (--surface-2)
    over("#ffffff", 0.025, "#1b1b1b"), // sábado
    over("#ffffff", 0.05, "#1b1b1b"), // domingo
    over("#ffffff", 0.075, "#1b1b1b"), // festivo
    over("#8ad664", 0.16, "#1b1b1b") // arrastrando
  ]
};

const BRAND_GREENS = ["#4f7d32", "#70ad47", "#8ad664", "#2b5a22", "#bde89f", "#2a6b22", "#365b2c", "#9be070"];

// --- Gama ----------------------------------------------------------------

test("la gama curada tiene ~10 colores con nombre en español e incluye el verde azulado y el naranja históricos", () => {
  assert.equal(CARD_COLOR_SWATCHES.length, 10);
  assert.equal(new Set(CARD_COLOR_SWATCHES.map((item) => item.id)).size, 10);
  assert.equal(new Set(CARD_COLOR_SWATCHES.map((item) => item.name)).size, 10);
  for (const item of CARD_COLOR_SWATCHES) assert.match(item.name, /^[A-ZÁÉÍÓÚ][a-záéíóúñ ]+$/);
  const [teal, orange] = CARD_COLOR_SWATCHES;
  assert.deepEqual(
    [teal.id, teal.light, teal.dark],
    ["teal", { bg: "#9bc1bc", ink: "#17302d", accent: "#477d77" }, { bg: "#4fb6ab", ink: "#031a17", accent: "#9cece3" }]
  );
  assert.deepEqual(
    [orange.id, orange.light, orange.dark],
    ["orange", { bg: "#f5aa77", ink: "#4b270e", accent: "#a4480c" }, { bg: "#f08a45", ink: "#2a1002", accent: "#ffbf8c" }]
  );
});

test("el texto de cada color cumple WCAG AA (4,5:1) y los colores nuevos llegan a 7:1 en ambos temas", () => {
  for (const item of CARD_COLOR_SWATCHES) {
    for (const theme of themes) {
      const ratio = cardColorContrast(item[theme].ink, item[theme].bg);
      assert.ok(ratio >= 4.5, `${item.id} ${theme}: texto ${ratio.toFixed(2)}:1`);
      if (!LEGACY_IDS.has(item.id)) assert.ok(ratio >= 7, `${item.id} ${theme}: texto ${ratio.toFixed(2)}:1 < 7`);
      else assert.ok(ratio >= 6.8, `${item.id} ${theme}: el color histórico baja de 6,8:1 (${ratio.toFixed(2)})`);
    }
  }
});

test("la franja de cada color llega a 3:1 contra todos los fondos de celda y de la pila de desborde", () => {
  for (const item of CARD_COLOR_SWATCHES) {
    for (const theme of themes) {
      for (const background of CELL_BACKGROUNDS[theme]) {
        const ratio = cardColorContrast(item[theme].accent, background);
        assert.ok(ratio >= 3, `${item.id} ${theme}: franja ${item[theme].accent} sobre ${background} = ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

test("los iconos de acción de la tarjeta (estado y terminar) siguen a 4,5:1 sobre cada relleno", () => {
  // Claro: --green-800 #365b2c sobre rgba(255,255,255,.54); oscuro: #12351a sobre rgba(255,255,255,.46).
  for (const item of CARD_COLOR_SWATCHES) {
    assert.ok(cardColorContrast("#365b2c", over("#ffffff", 0.54, item.light.bg)) >= 4.5, `${item.id} claro`);
    assert.ok(cardColorContrast("#12351a", over("#ffffff", 0.46, item.dark.bg)) >= 4.5, `${item.id} oscuro`);
  }
});

test("la tinta de las tarjetas partidas cumple 7:1 sobre todos los rellenos", () => {
  for (const item of CARD_COLOR_SWATCHES) {
    for (const theme of themes) {
      const ratio = cardColorContrast(CARD_COLOR_SPLIT_INK, item[theme].bg);
      assert.ok(ratio >= 7, `${item.id} ${theme}: tinta partida ${ratio.toFixed(2)}:1`);
    }
  }
});

test("el PNG: texto y franja legibles sobre el relleno exportado de cada color", () => {
  const exportText = { light: "#1e2a21", dark: "#f2f2f2" };
  const exportDay = { light: ["#ffffff", "#fff0e7", "#eef1ed"], dark: ["#1b1b1b", "#262626", "#131313"] };
  for (const item of CARD_COLOR_SWATCHES) {
    for (const theme of themes) {
      const { bg, accent } = item.export[theme];
      assert.ok(cardColorContrast(exportText[theme], bg) >= 7, `${item.id} ${theme}: texto del PNG`);
      for (const day of exportDay[theme]) {
        // teal y naranja conservan los colores históricos del PNG (el modo predeterminado
        // debe producir el mismo PNG píxel a píxel); sus franjas quedan por encima de 2,4:1.
        const minimum = LEGACY_IDS.has(item.id) && theme === "light" ? 2.4 : 3;
        const ratio = cardColorContrast(accent, day);
        assert.ok(ratio >= minimum, `${item.id} ${theme}: franja del PNG ${accent} sobre ${day} = ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

const hslOf = (hex) => {
  const [red, green, blue] = toRgb(hex).map((value) => value / 255);
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return { hue: 0, saturation: 0, lightness };
  const delta = max - min;
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  const hue = max === red ? ((green - blue) / delta + 6) % 6 : max === green ? (blue - red) / delta + 2 : (red - green) / delta + 4;
  return { hue: hue * 60, saturation, lightness };
};

test("ningún color se confunde con el verde de marca y no hay cafés, caquis ni olivas", () => {
  for (const item of CARD_COLOR_SWATCHES) {
    for (const theme of themes) {
      for (const green of BRAND_GREENS) {
        assert.ok(deltaE(item[theme].bg, green) >= 30, `${item.id} ${theme} se parece a ${green}`);
      }
      for (const key of ["bg", "accent"]) {
        const { hue, saturation } = hslOf(item[theme][key]);
        // Sin amarillo oscuro, oliva ni verde (60° a 170°) salvo grises casi neutros.
        assert.ok(!(hue >= 60 && hue <= 170 && saturation > 0.05), `${item.id} ${theme} ${key}: matiz ${hue.toFixed(0)}°`);
      }
      // Las familias cálidas (naranja, coral) deben ser claras: oscuras serían café.
      const { hue, lightness } = hslOf(item[theme].bg);
      if (hue < 50 || hue > 340) assert.ok(lightness >= 0.55, `${item.id} ${theme}: relleno cálido oscuro (café)`);
    }
  }
});

test("el orden predeterminado distingue los 7 primeros colores también con deuteranopía y protanopía", () => {
  const first = CARD_COLOR_SWATCHES.slice(0, 7);
  for (const theme of themes) {
    for (const kind of [undefined, "deuteranopia", "protanopia"]) {
      let minimum = Infinity;
      for (let a = 0; a < first.length; a += 1) {
        for (let b = a + 1; b < first.length; b += 1) {
          minimum = Math.min(minimum, deltaE(simulate(first[a][theme].bg, kind), simulate(first[b][theme].bg, kind)));
        }
      }
      assert.ok(minimum >= 9, `${theme} ${kind ?? "visión normal"}: ΔE mínimo ${minimum.toFixed(1)}`);
    }
  }
});

test("el mapa fijo de servicio y estado usa colores distinguibles entre sí y válidos", () => {
  const ids = new Set(CARD_COLOR_SWATCHES.map((item) => item.id));
  for (const [category, labels] of [["serviceType", SERVICE_TYPES], ["status", ACTIVITY_STATUSES]]) {
    const map = CARD_COLOR_DEFAULT_ASSIGNMENTS[category];
    assert.deepEqual(Object.keys(map).sort(), Object.keys(labels).sort());
    assert.equal(new Set(Object.values(map)).size, Object.keys(map).length, `${category}: color repetido`);
    for (const id of Object.values(map)) assert.ok(ids.has(id));
    const colors = Object.values(map).map((id) => CARD_COLOR_SWATCHES.find((item) => item.id === id));
    for (const theme of themes) {
      for (const kind of [undefined, "deuteranopia", "protanopia"]) {
        let minimum = Infinity;
        for (let a = 0; a < colors.length; a += 1) {
          for (let b = a + 1; b < colors.length; b += 1) {
            minimum = Math.min(minimum, deltaE(simulate(colors[a][theme].bg, kind), simulate(colors[b][theme].bg, kind)));
          }
        }
        assert.ok(minimum >= 9, `${category} ${theme} ${kind ?? "normal"}: ΔE ${minimum.toFixed(1)}`);
      }
    }
  }
  assert.deepEqual(CARD_COLOR_DEFAULT_ASSIGNMENTS.responsibleType, { payroll: "teal", contractor: "orange" });
});

test("styles/card-colors.css espeja exactamente la gama de JS", () => {
  const lightBlock = css.slice(css.indexOf(":root {"), css.indexOf("@media screen"));
  const darkBlock = css.slice(css.indexOf('html[data-theme="dark"] {'), css.indexOf("/* Cada gama"));
  for (const item of CARD_COLOR_SWATCHES) {
    for (const [theme, block] of [["light", lightBlock], ["dark", darkBlock]]) {
      for (const key of ["bg", "ink", "accent"]) {
        assert.ok(
          block.includes(`--swatch-${item.id}-${key}: ${item[theme][key]};`),
          `Falta --swatch-${item.id}-${key} (${theme}) = ${item[theme][key]}`
        );
      }
    }
    assert.ok(css.includes(`[data-swatch="${item.id}"]`), `Falta la regla data-swatch de ${item.id}`);
    assert.ok(css.includes(`[data-swatch-b="${item.id}"]`), `Falta la regla data-swatch-b de ${item.id}`);
  }
  assert.ok(lightBlock.includes(`--swatch-split-ink: ${CARD_COLOR_SPLIT_INK};`));
  assert.match(css, /@media screen\s*\{\s*html\[data-theme="dark"\]/);
});

// --- Asignación y resolución -------------------------------------------------

test("responsable y cliente reciben un color estable por id, independiente de los demás valores", () => {
  assert.equal(cardColorHash("resp-1"), cardColorHash("resp-1"));
  // Valores fijados: si cambian, los colores de los usuarios cambiarían de una versión a otra.
  assert.equal(cardColorHash("a"), 0xe40c292c);
  assert.equal(cardColorHash("resp-1"), 1942908825);
  assert.equal(defaultCardColorSwatchId("responsible", "resp-1"), "magenta");
  assert.equal(defaultCardColorSwatchId("responsible", "resp-2"), "violet");
  assert.equal(defaultCardColorSwatchId("client", "cli-1"), "orange");
  const ids = ["resp-1", "resp-2", "resp-3", "cli-1", "cli-2", "x"];
  const before = ids.map((id) => defaultCardColorSwatchId("responsible", id));
  const after = [...ids, "nuevo-1", "nuevo-2"].map((id) => defaultCardColorSwatchId("responsible", id)).slice(0, ids.length);
  assert.deepEqual(before, after);
  for (const id of before) assert.ok(CARD_COLOR_SWATCHES.some((item) => item.id === id));
  // Con más valores que colores se repiten, pero se reparten por toda la gama.
  const many = Array.from({ length: 200 }, (_, index) => defaultCardColorSwatchId("client", `cliente-${index}`));
  assert.equal(new Set(many).size, CARD_COLOR_SWATCHES.length);
  assert.notEqual(defaultCardColorSwatchId("responsible", "mismo-id"), undefined);
});

const entry = (id, responsibleType, name = `Persona ${id}`) => ({ id, name, responsibleType, initials: "XX" });
const presentationFor = (...people) => activityResponsiblePresentation(
  { responsibleIds: people.map((person) => person.id) },
  people.map((person) => ({ ...person }))
);
const payrollPerson = entry("p1", "payroll");
const contractorPerson = entry("c1", "contractor");
const unknownPerson = entry("u1", "");

test("con el modo predeterminado la tarjeta conserva exactamente la variante histórica", () => {
  const prefs = defaultCardColorPreferences();
  assert.equal(cardColorUsesLegacyLook(prefs), true);
  const expectations = [
    [[], "unassigned"],
    [[payrollPerson], "payroll"],
    [[contractorPerson], "contractor"],
    [[payrollPerson, contractorPerson], "mixed"],
    [[payrollPerson, entry("p2", "payroll")], "payroll"],
    [[unknownPerson], "unknown"]
  ];
  for (const [people, variant] of expectations) {
    const responsibles = presentationFor(...people);
    const color = resolveCardColor({ serviceType: "preventive", status: "scheduled" }, responsibles, prefs);
    assert.equal(color.variant, responsibles.visualVariant);
    assert.equal(color.variant, variant);
    assert.deepEqual([...color.swatches], []);
    assert.equal(cardColorVariantClass(color), variant);
  }
});

test("cambiar el color de un tipo de responsable sólo afecta las tarjetas que lo usan", () => {
  const prefs = withCardColorOverride(defaultCardColorPreferences(), "responsibleType", "contractor", "violet");
  assert.equal(cardColorUsesLegacyLook(prefs), false);
  const activity = {};
  const payroll = resolveCardColor(activity, presentationFor(payrollPerson), prefs);
  assert.equal(payroll.variant, "payroll");
  const contractor = resolveCardColor(activity, presentationFor(contractorPerson), prefs);
  assert.equal(contractor.variant, null);
  assert.deepEqual([...contractor.swatches], ["violet"]);
  const mixed = resolveCardColor(activity, presentationFor(contractorPerson, payrollPerson), prefs);
  assert.deepEqual([...mixed.swatches], ["teal", "violet"], "el orden de los tipos es fijo: nómina y contratista");
  assert.equal(resolveCardColor(activity, presentationFor(), prefs).variant, "unassigned");
  // Elegir de nuevo el color original elimina el override y vuelve al aspecto histórico.
  const restored = withCardColorOverride(prefs, "responsibleType", "contractor", "orange");
  assert.deepEqual(restored, defaultCardColorPreferences());
  assert.equal(cardColorUsesLegacyLook(restored), true);
});

test("tipo de servicio y estado usan el mapa fijo y admiten cambios", () => {
  let prefs = withCardColorCategory(defaultCardColorPreferences(), "serviceType");
  const responsibles = presentationFor(payrollPerson);
  for (const [service, id] of Object.entries(CARD_COLOR_DEFAULT_ASSIGNMENTS.serviceType)) {
    const color = resolveCardColor({ serviceType: service }, responsibles, prefs);
    assert.equal(color.variant, null);
    assert.deepEqual([...color.swatches], [id]);
  }
  assert.equal(resolveCardColor({ serviceType: "desconocido" }, responsibles, prefs).variant, "unassigned");
  prefs = withCardColorOverride(prefs, "serviceType", "preventive", "rose");
  assert.deepEqual([...resolveCardColor({ serviceType: "preventive" }, responsibles, prefs).swatches], ["rose"]);
  assert.deepEqual([...resolveCardColor({ serviceType: "corrective" }, responsibles, prefs).swatches], ["orange"]);

  prefs = withCardColorCategory(prefs, "status");
  for (const [status, id] of Object.entries(CARD_COLOR_DEFAULT_ASSIGNMENTS.status)) {
    assert.deepEqual([...resolveCardColor({ status }, responsibles, prefs).swatches], [id]);
  }
  // Los overrides de una categoría no contaminan a otra.
  assert.deepEqual([...resolveCardColor({ status: "scheduled" }, responsibles, prefs).swatches], ["sky"]);
});

test("responsable: una tarjeta con varios valores se parte con los colores de los dos primeros", () => {
  let prefs = withCardColorCategory(defaultCardColorPreferences(), "responsible");
  const people = [entry("r-a", "payroll"), entry("r-b", "contractor"), entry("r-c", "payroll")];
  prefs = withCardColorOverride(prefs, "responsible", "r-a", "blue");
  prefs = withCardColorOverride(prefs, "responsible", "r-b", "coral");
  prefs = withCardColorOverride(prefs, "responsible", "r-c", "lilac");
  const one = resolveCardColor({}, presentationFor(people[0]), prefs);
  assert.deepEqual([...one.swatches], ["blue"]);
  const three = resolveCardColor({}, presentationFor(...people), prefs);
  assert.deepEqual([...three.swatches], ["blue", "coral"]);
  assert.deepEqual([...three.keys], ["r-a", "r-b"]);
  const reversed = resolveCardColor({}, presentationFor(people[1], people[0]), prefs);
  assert.deepEqual([...reversed.swatches], ["coral", "blue"]);
  assert.equal(resolveCardColor({}, presentationFor(), prefs).variant, "unassigned");
});

test("cliente: color estable por id y gris reservado sin cliente", () => {
  const prefs = withCardColorCategory(defaultCardColorPreferences(), "client");
  const responsibles = presentationFor(payrollPerson);
  const first = resolveCardColor({ clientId: "cli-7" }, responsibles, prefs);
  assert.deepEqual([...first.swatches], [defaultCardColorSwatchId("client", "cli-7")]);
  assert.deepEqual(
    [...resolveCardColor({ clientId: "cli-7" }, responsibles, prefs).swatches],
    [...first.swatches]
  );
  assert.equal(resolveCardColor({ clientId: "" }, responsibles, prefs).variant, "unassigned");
  assert.equal(resolveCardColor({}, responsibles, prefs).variant, "unassigned");
});

test("las preferencias se normalizan: categorías, colores inválidos y límites", () => {
  assert.deepEqual(normalizeCardColorPreferences(undefined), defaultCardColorPreferences());
  assert.deepEqual(normalizeCardColorPreferences("x"), defaultCardColorPreferences());
  assert.deepEqual(normalizeCardColorPreferences({ category: "otra" }), defaultCardColorPreferences());
  const dirty = normalizeCardColorPreferences({
    category: "serviceType",
    overrides: {
      serviceType: { preventive: "violet", corrective: "no-existe", "": "teal" },
      status: [],
      inventada: { a: "teal" },
      client: { "cli-1": "rose" }
    }
  });
  assert.deepEqual(dirty, {
    category: "serviceType",
    overrides: { serviceType: { preventive: "violet" }, client: { "cli-1": "rose" } },
    assignments: {}
  });
  assert.equal(cardColorPreferencesAreDefault(dirty), false);
  assert.equal(cardColorPreferencesAreDefault(null), true);
  assert.equal(cardColorSwatchIdFor(dirty, "serviceType", "preventive"), "violet");
  assert.equal(cardColorSwatchIdFor(dirty, "serviceType", "corrective"), "orange");
  const big = {};
  for (let index = 0; index < 1500; index += 1) big[`k${index}`] = "teal";
  assert.equal(Object.keys(normalizeCardColorPreferences({ overrides: { client: big } }).overrides.client).length, 1000);
  assert.deepEqual(
    CARD_COLOR_CATEGORIES.map((item) => item.key),
    ["responsibleType", "serviceType", "status", "responsible", "client"]
  );
});

test("los valores de cada categoría salen del catálogo, ordenados por nombre", () => {
  assert.deepEqual(cardColorValues("serviceType").map((item) => item.key), Object.keys(SERVICE_TYPES));
  assert.deepEqual(cardColorValues("status").map((item) => item.key), Object.keys(ACTIVITY_STATUSES));
  assert.deepEqual(cardColorValues("responsibleType").map((item) => item.key), ["payroll", "contractor"]);
  const values = cardColorValues("responsible", {
    responsibles: [
      { id: "2", name: "Óscar", responsibleType: "payroll" },
      { id: "1", name: "Ana", responsibleType: "contractor" },
      { id: "3", name: "" }
    ]
  });
  assert.deepEqual(values.map((item) => [item.key, item.label, item.detail]), [
    ["1", "Ana", "Contratista"],
    ["2", "Óscar", "Personal de nómina"]
  ]);
  assert.deepEqual(
    cardColorValues("client", { clients: [{ id: "b", name: "Beta" }, { id: "a", name: "Alfa" }] }).map((item) => item.label),
    ["Alfa", "Beta"]
  );
});

test("applyCardColor escribe data-swatch y data-swatch-b sólo cuando corresponde", () => {
  const element = { dataset: { swatch: "viejo", swatchB: "viejo" } };
  applyCardColor(element, { variant: "payroll", swatches: [] });
  assert.deepEqual(element.dataset, {});
  applyCardColor(element, { variant: null, swatches: ["blue"] });
  assert.deepEqual(element.dataset, { swatch: "blue" });
  applyCardColor(element, { variant: null, swatches: ["blue", "coral"] });
  assert.deepEqual(element.dataset, { swatch: "blue", swatchB: "coral" });
  applyCardColor(element, { variant: null, swatches: ["blue", "blue"] });
  assert.deepEqual(element.dataset, { swatch: "blue" }, "dos valores con el mismo color no se parten");
});

// --- Exportaciones PNG -------------------------------------------------------

test("el modo predeterminado conserva los colores históricos del PNG (mes y listas)", () => {
  const legacy = {
    payroll: { light: ["#e6f1ef", "#58a29a"], dark: ["#1d3a37", "#4fb6ab"] },
    contractor: { light: ["#fff0e4", "#ed7d31"], dark: ["#3d2a1c", "#f08a45"] },
    mixed: { light: ["#f7eee6", "#a87c63"], dark: ["#33302a", "#b5e58f"] },
    unassigned: { light: ["#f0f1ef", "#8b928b"], dark: ["#2e3033", "#a2a7ad"] }
  };
  for (const [variant, themesColors] of Object.entries(legacy)) {
    for (const [theme, [bg, accent]] of Object.entries(themesColors)) {
      assert.deepEqual(
        cardColorExportColors({ variant, swatches: [] }, theme === "dark"),
        { bg, bgB: null, accent }
      );
    }
  }
  // "unknown" se pintaba como nómina.
  assert.deepEqual(cardColorExportColors({ variant: "unknown", swatches: [] }, false).accent, "#58a29a");
  // Las listas usan siempre la franja del tema claro.
  const accents = { payroll: "#58a29a", contractor: "#ed7d31", mixed: "#a87c63", unassigned: "#8b928b", unknown: "#58a29a" };
  for (const [variant, accent] of Object.entries(accents)) {
    for (const dark of [false, true]) assert.equal(cardColorListAccent({ variant, swatches: [] }, dark), accent);
  }
});

test("el PNG usa los colores elegidos y parte la tarjeta con dos colores", () => {
  const blue = CARD_COLOR_SWATCHES.find((item) => item.id === "blue");
  const coral = CARD_COLOR_SWATCHES.find((item) => item.id === "coral");
  assert.deepEqual(
    cardColorExportColors({ variant: null, swatches: ["blue"] }, false),
    { bg: blue.export.light.bg, bgB: null, accent: blue.export.light.accent }
  );
  assert.deepEqual(
    cardColorExportColors({ variant: null, swatches: ["blue", "coral"] }, true),
    { bg: blue.export.dark.bg, bgB: coral.export.dark.bg, accent: blue.export.dark.accent }
  );
  assert.equal(cardColorListAccent({ variant: null, swatches: ["coral"] }, true), coral.export.dark.accent);
});

test("la leyenda del PNG usa el orden canónico, sólo valores presentes y el gris al final", () => {
  const prefs = withCardColorCategory(defaultCardColorPreferences(), "serviceType");
  const activities = [{ serviceType: "administrative" }, { serviceType: "corrective" }, { serviceType: "preventive" }, { serviceType: "x" }];
  const entries = cardColorLegendEntries({
    category: "serviceType",
    values: cardColorValues("serviceType"),
    activities,
    resolve: (activity) => resolveCardColor(activity, presentationFor(), prefs),
    preferences: prefs,
    reservedLabel: "Sin valor"
  });
  assert.deepEqual(entries.map((item) => item.label), [
    "Mantenimiento preventivo", "Mantenimiento correctivo", "Administrativo", "Sin valor"
  ]);
  assert.deepEqual(entries.at(-1).color, { variant: "unassigned", swatches: [] });
  assert.deepEqual(entries[0].color.swatches, ["blue"]);
});

test("la leyenda del PNG en estados sigue ACTIVITY_STATUSES y en personas va por nombre", () => {
  const statusPrefs = withCardColorCategory(defaultCardColorPreferences(), "status");
  const statuses = Object.keys(ACTIVITY_STATUSES).reverse().map((status) => ({ status }));
  const byStatus = cardColorLegendEntries({
    category: "status", values: cardColorValues("status"), activities: statuses,
    resolve: (activity) => resolveCardColor(activity, presentationFor(), statusPrefs), preferences: statusPrefs
  });
  assert.deepEqual(byStatus.map((item) => item.label), Object.values(ACTIVITY_STATUSES));

  const catalog = [{ id: "3", name: "Óscar", responsibleType: "payroll" }, { id: "1", name: "Ana", responsibleType: "payroll" }, { id: "2", name: "Beto", responsibleType: "contractor" }];
  const prefs = assignCardColors(withCardColorCategory(defaultCardColorPreferences(), "responsible"), "responsible", cardColorValues("responsible", { responsibles: catalog }));
  const activities = [{ responsibleIds: ["3"] }, { responsibleIds: ["2", "1"] }, { responsibleIds: [] }];
  const entries = cardColorLegendEntries({
    category: "responsible",
    values: cardColorValues("responsible", { responsibles: catalog }),
    activities,
    resolve: (activity) => resolveCardColor(activity, activityResponsiblePresentation(activity, catalog), prefs),
    preferences: prefs,
    reservedLabel: "Sin responsable"
  });
  assert.deepEqual(entries.map((item) => item.label), ["Ana", "Beto", "Óscar", "Sin responsable"]);
});

test("la leyenda del modo predeterminado incluye nómina, contratista, mixto (partido) y sin responsable", () => {
  const prefs = defaultCardColorPreferences();
  const catalog = [{ id: "p", name: "P", responsibleType: "payroll" }, { id: "c", name: "C", responsibleType: "contractor" }];
  const activities = [{ responsibleIds: [] }, { responsibleIds: ["c", "p"] }, { responsibleIds: ["c"] }, { responsibleIds: ["p"] }];
  const entries = cardColorLegendEntries({
    category: "responsibleType",
    values: cardColorValues("responsibleType"),
    activities,
    resolve: (activity) => resolveCardColor(activity, activityResponsiblePresentation(activity, catalog), prefs),
    preferences: prefs,
    reservedLabel: "Sin responsable"
  });
  assert.deepEqual(entries.map((item) => [item.label, item.color.variant]), [
    ["Personal de nómina", "payroll"], ["Contratista", "contractor"], ["Equipo mixto", "mixed"], ["Sin responsable", "unassigned"]
  ]);
  const mixed = cardColorLegendSwatchColors(entries[2].color, false);
  assert.equal(mixed.bg, "#e6f1ef");
  assert.equal(mixed.bgB, "#fff0e4");
  assert.deepEqual(cardColorLegendSwatchColors(entries[0].color, true), { bg: "#1d3a37", bgB: null, accent: "#4fb6ab" });
});

// --- Asignación persistida sin choques (responsable y cliente) --------------

const people = (count) => Array.from({ length: count }, (_, index) => ({
  key: `id-${(index * 7919) % 1000}-${index}`,
  label: `Persona ${String.fromCharCode(65 + ((index * 5) % 26))}${index}`
}));
const assignedColors = (prefs, category, values) => values.map((value) => cardColorSwatchIdFor(prefs, category, value.key));

test("la asignación no repite colores con 10 valores o menos y reparte por igual después", () => {
  for (const category of ["responsible", "client"]) {
    for (let count = 1; count <= 10; count += 1) {
      const values = people(count);
      const prefs = assignCardColors(defaultCardColorPreferences(), category, values);
      const colors = assignedColors(prefs, category, values);
      assert.equal(new Set(colors).size, count, `${category} ${count}: hay choques`);
    }
    const values = people(25);
    const colors = assignedColors(assignCardColors(defaultCardColorPreferences(), category, values), category, values);
    const uses = CARD_COLOR_SWATCHES.map((item) => colors.filter((id) => id === item.id).length);
    assert.ok(Math.max(...uses) - Math.min(...uses) <= 1, "con más de 10 valores el reparto debe ser parejo");
  }
});

test("la asignación es determinista (por nombre, localeCompare es) y no depende del orden de entrada", () => {
  const values = [
    { key: "z", label: "Óscar" }, { key: "y", label: "Ana" }, { key: "x", label: "Zoe" }, { key: "w", label: "Beto" }
  ];
  const first = assignCardColors(defaultCardColorPreferences(), "responsible", values);
  const second = assignCardColors(defaultCardColorPreferences(), "responsible", [...values].reverse());
  assert.deepEqual(first, second);
  assert.deepEqual(
    ["y", "w", "z", "x"].map((key) => first.assignments.responsible[key]),
    CARD_COLOR_SWATCHES.slice(0, 4).map((item) => item.id)
  );
});

test("agregar un valor no cambia los colores ya asignados y el nuevo toma el menos usado", () => {
  const values = people(6);
  const before = assignCardColors(defaultCardColorPreferences(), "client", values);
  const added = [...values, { key: "nuevo", label: "AAA primero por nombre" }];
  assert.equal(cardColorNeedsAssignment(before, "client", added), true);
  const after = assignCardColors(before, "client", added);
  for (const value of values) {
    assert.equal(cardColorSwatchIdFor(after, "client", value.key), cardColorSwatchIdFor(before, "client", value.key));
  }
  const used = new Set(assignedColors(before, "client", values));
  assert.equal(used.has(cardColorSwatchIdFor(after, "client", "nuevo")), false, "debe tomar un color sin uso");
  assert.equal(cardColorNeedsAssignment(after, "client", added), false);
  assert.deepEqual(assignCardColors(after, "client", added), after);
});

test("una elección manual gana a la asignación y cuenta como color usado", () => {
  const values = people(3);
  let prefs = withCardColorOverride(defaultCardColorPreferences(), "responsible", values[1].key, "teal");
  prefs = assignCardColors(prefs, "responsible", values);
  assert.equal(cardColorSwatchIdFor(prefs, "responsible", values[1].key), "teal");
  assert.equal(prefs.assignments.responsible[values[1].key], undefined);
  const others = [values[0], values[2]].map((value) => cardColorSwatchIdFor(prefs, "responsible", value.key));
  assert.equal(others.includes("teal"), false, "el color elegido a mano no se reparte a otros");
  assert.equal(new Set(others).size, 2);
  const assignedId = cardColorSwatchIdFor(prefs, "responsible", values[0].key);
  const same = withCardColorOverride(prefs, "responsible", values[0].key, assignedId);
  assert.equal(same.overrides.responsible?.[values[0].key], undefined);
  const kept = withCardColorOverride(defaultCardColorPreferences(), "responsible", "sin-asignar", "rose");
  assert.equal(kept.overrides.responsible["sin-asignar"], "rose");
  const resolved = resolveCardColor({}, presentationFor(entry(values[1].key, "payroll")), withCardColorCategory(prefs, "responsible"));
  assert.deepEqual([...resolved.swatches], ["teal"]);
});

test("restablecer borra overrides y asignaciones y reasigna por nombre", () => {
  const values = people(5);
  let prefs = assignCardColors(withCardColorCategory(defaultCardColorPreferences(), "responsible"), "responsible", values);
  prefs = withCardColorOverride(prefs, "responsible", values[0].key, "lilac");
  assert.equal(cardColorPreferencesAreDefault(prefs), false);
  const reset = normalizeCardColorPreferences(null);
  assert.deepEqual(reset, defaultCardColorPreferences());
  assert.equal(cardColorPreferencesAreDefault(reset), true);
  assert.deepEqual(
    assignCardColors(withCardColorCategory(reset, "responsible"), "responsible", values),
    assignCardColors(withCardColorCategory(defaultCardColorPreferences(), "responsible"), "responsible", [...values].reverse())
  );
  const mixed = normalizeCardColorPreferences({ assignments: { responsible: { a: "teal" }, status: { x: "teal" }, client: { b: "nope" } } });
  assert.deepEqual(mixed.assignments, { responsible: { a: "teal" } });
});

test("varios cronogramas: la asignación se calcula sobre el catálogo actual, sin choques en cada uno", () => {
  const first = Array.from({ length: 8 }, (_, index) => ({ key: `a-${index}`, label: `Alfa ${index}` }));
  const second = Array.from({ length: 8 }, (_, index) => ({ key: `b-${index}`, label: `Beta ${index}` }));
  let prefs = withCardColorCategory(defaultCardColorPreferences(), "responsible");
  prefs = assignCardColors(prefs, "responsible", first);
  const firstBefore = assignedColors(prefs, "responsible", first);
  prefs = assignCardColors(prefs, "responsible", second);
  assert.equal(new Set(assignedColors(prefs, "responsible", first)).size, 8);
  assert.equal(new Set(assignedColors(prefs, "responsible", second)).size, 8, "el segundo cronograma repite colores");
  assert.deepEqual(assignedColors(prefs, "responsible", first), firstBefore, "el primero conserva sus colores por id");
  // Volver al primero no reasigna nada.
  assert.equal(cardColorNeedsAssignment(prefs, "responsible", first), false);
});

test("un responsable eliminado o con otro nombre no rompe la resolución ni la asignación", () => {
  const catalog = [{ id: "1", name: "Ana", responsibleType: "payroll" }, { id: "2", name: "Beto", responsibleType: "payroll" }];
  let prefs = assignCardColors(withCardColorCategory(defaultCardColorPreferences(), "responsible"), "responsible", cardColorValues("responsible", { responsibles: catalog }));
  const before = cardColorSwatchIdFor(prefs, "responsible", "1");
  // Eliminado: la actividad conserva el id pero el catálogo ya no lo tiene.
  const activity = { responsibleIds: ["1", "gone"] };
  const color = resolveCardColor(activity, activityResponsiblePresentation(activity, [catalog[0]]), prefs);
  assert.deepEqual([...color.keys], ["1"]);
  // Renombrado: el color sigue a la id, no al nombre.
  const renamed = [{ ...catalog[0], name: "Zulma" }, catalog[1]];
  const same = assignCardColors(prefs, "responsible", cardColorValues("responsible", { responsibles: renamed }));
  assert.equal(cardColorSwatchIdFor(same, "responsible", "1"), before);
  // Con 2 valores vigentes un tercero toma un color distinto aunque quedara una asignación huérfana.
  const withGhost = { ...prefs, assignments: { responsible: { ...prefs.assignments.responsible, gone: "lilac" } } };
  const added = [...cardColorValues("responsible", { responsibles: renamed }), { key: "9", label: "Zoe" }];
  const next = assignCardColors(withGhost, "responsible", added);
  assert.equal(new Set(assignedColors(next, "responsible", added)).size, 3);
});
