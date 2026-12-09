import {
  ACTIVITY_STATUSES,
  RESPONSIBLE_TYPES,
  SERVICE_TYPES,
  normalizeKey
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog } from "../ui/dialogs.js";
import { createElement } from "../ui/presentation.js";
import { SERVICE_CODES } from "../ui/calendar-constants.js";
import { activityResponsiblePresentation } from "../ui/activity-presentation.js";
import {
  CARD_COLOR_CATEGORIES,
  CARD_COLOR_RESERVED_LABELS,
  CARD_COLOR_SWATCHES,
  assignCardColors,
  cardColorCategory,
  cardColorNeedsAssignment,
  cardColorLegendEntries,
  cardColorPreferencesAreDefault,
  cardColorSwatchIdFor,
  cardColorUsesLegacyLook,
  cardColorValues,
  cardColorSwatchById,
  normalizeCardColorPreferences,
  resolveCardColor,
  withCardColorCategory,
  withCardColorOverride
} from "../ui/card-colors.js";

// Colores de tarjeta: preferencia por navegador (`uiPreferences.cardColors`) que
// elige qué categoría representa el color y qué color tiene cada valor. Aquí
// viven el diálogo de configuración, la resolución del color de una actividad
// para los demás features y la leyenda de Ayuda. La lógica pura está en
// ui/card-colors.js. app.js aporta las preferencias, el catálogo y el re-render.
const LIST_SEARCH_THRESHOLD = 8;

export function createCardColors({
  uiPreferences,
  showToast,
  renderAll
}) {
  let preferences = readPreferences();
  const legendOriginalNodes = dom.cardColorLegend
    ? [...dom.cardColorLegend.children].map((node) => node.cloneNode(true))
    : [];

  function readPreferences() {
    return normalizeCardColorPreferences(uiPreferences.read().cardColors);
  }

  function persist(next) {
    preferences = normalizeCardColorPreferences(next);
    try {
      uiPreferences.update({ cardColors: cardColorPreferencesAreDefault(preferences) ? null : preferences });
    } catch {
      showToast("No se pudo guardar la preferencia en este navegador; se aplica sólo en esta sesión.", { type: "error" });
    }
    applyCardColorPreference();
  }

  // --- Lo que consumen los demás features --------------------------------

  function cardColorPreferences() {
    return preferences;
  }

  // Responsable y cliente: el primer uso de un valor le asigna (y guarda) el color
  // menos usado del modo; los demás valores del catálogo se asignan en el mismo paso.
  function ensureAssignments(category = preferences.category) {
    const values = catalogValues(category);
    if (cardColorNeedsAssignment(preferences, category, values)) {
      persist(assignCardColors(preferences, category, values));
    }
  }

  function needsAssignmentFor(activity) {
    const { category, overrides, assignments } = preferences;
    const keys = category === "responsible"
      ? (Array.isArray(activity.responsibleIds) ? activity.responsibleIds : [])
      : category === "client" && activity.clientId ? [activity.clientId] : [];
    return keys.some((key) => !assignments[category]?.[String(key)] && !overrides[category]?.[String(key)]);
  }

  function resolveActivityColor(activity, maps, responsibles = null) {
    if (needsAssignmentFor(activity)) ensureAssignments();
    return resolveCardColor(
      activity,
      responsibles ?? activityResponsiblePresentation(activity, maps.responsibles),
      preferences
    );
  }

  // Color del chip de un responsable en el detalle: una gama de la preferencia,
  // o null para conservar la variante de tipo de siempre.
  function responsibleChipSwatch(responsible) {
    if (preferences.category === "responsible") {
      return cardColorSwatchIdFor(preferences, "responsible", String(responsible.id));
    }
    if (preferences.category === "responsibleType" && preferences.overrides.responsibleType?.[responsible.responsibleType]) {
      return cardColorSwatchIdFor(preferences, "responsibleType", responsible.responsibleType);
    }
    return null;
  }

  function valueBadgeSwatch(category, key) {
    return preferences.category === category && key
      ? cardColorSwatchIdFor(preferences, category, String(key))
      : null;
  }

  function valueLabel(category, key, maps) {
    if (category === "responsibleType") return RESPONSIBLE_TYPES[key] ?? key;
    if (category === "serviceType") return SERVICE_TYPES[key] ?? key;
    if (category === "status") return ACTIVITY_STATUSES[key] ?? key;
    if (category === "responsible") return (maps.responsibles.get(key) ?? maps.responsibles.get(Number(key)))?.name ?? key;
    return (maps.clients.get(key) ?? maps.clients.get(Number(key)))?.name ?? key;
  }

  // Descripción del modo activo para la leyenda de los PNG: null con el aspecto
  // de siempre (el PNG conserva su leyenda de texto).
  function exportLegend(activities, maps) {
    if (cardColorUsesLegacyLook(preferences)) return null;
    const { category } = preferences;
    const entries = cardColorLegendEntries(
      activities,
      (activity) => resolveActivityColor(activity, maps),
      (key, reserved) => reserved
        ? CARD_COLOR_RESERVED_LABELS[category] || "Sin valor"
        : valueLabel(category, key, maps)
    );
    return {
      title: `Tarjetas · color por ${cardColorCategory(category).label.toLowerCase()}`,
      entries
    };
  }

  // --- Leyenda de Ayuda --------------------------------------------------

  function legendSpan(label, swatchId) {
    const span = createElement("span");
    const dot = createElement("i", "legend-color");
    if (swatchId) dot.dataset.swatch = swatchId;
    span.append(dot, label);
    return span;
  }

  function applyCardColorPreference() {
    const legend = dom.cardColorLegend;
    if (!legend) return;
    if (cardColorUsesLegacyLook(preferences)) {
      legend.replaceChildren(...legendOriginalNodes.map((node) => node.cloneNode(true)));
      return;
    }
    const { category } = preferences;
    const holiday = legendOriginalNodes.at(-1)?.cloneNode(true);
    const spans = [];
    if (category === "responsible" || category === "client") {
      spans.push(createElement(
        "span",
        "",
        `Color de cada tarjeta por ${cardColorCategory(category).label.toLowerCase()}; los colores se eligen en Configuración › Colores de tarjetas.`
      ));
    } else {
      for (const value of cardColorValues(category)) {
        spans.push(legendSpan(value.label, cardColorSwatchIdFor(preferences, category, value.key)));
      }
    }
    if (holiday) spans.push(holiday);
    legend.replaceChildren(...spans);
  }

  // --- Diálogo -----------------------------------------------------------

  function catalogValues(category) {
    return cardColorValues(category, {
      responsibles: appState.appDocument.catalog.responsibles,
      clients: appState.appDocument.catalog.clients
    });
  }

  function announce(text) {
    dom.cardColorStatus.textContent = text;
  }

  function sampleText(category, key) {
    return category === "serviceType" ? SERVICE_CODES[key] ?? "SV" : "Aa";
  }

  function buildValueRow(value, index, category) {
    const swatchId = cardColorSwatchIdFor(preferences, category, value.key);
    const row = createElement("li", "card-color-row");
    row.dataset.valueKey = value.key;
    row.dataset.searchText = normalizeKey(`${value.label} ${value.detail}`);
    const sample = createElement("span", "card-color-sample", sampleText(category, value.key));
    sample.dataset.swatch = swatchId;
    sample.setAttribute("aria-hidden", "true");
    const name = createElement("span", "card-color-name", value.label);
    if (value.detail) name.append(createElement("small", "", value.detail));
    const group = createElement("div", "card-color-swatches");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", `Color de ${value.label}`);
    for (const item of CARD_COLOR_SWATCHES) {
      const choice = createElement("label", "card-color-choice");
      choice.dataset.swatch = item.id;
      choice.title = item.name;
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `card-color-${index}`;
      input.value = item.id;
      input.checked = item.id === swatchId;
      input.setAttribute("aria-label", item.name);
      const chip = createElement("span", "card-color-chip");
      chip.setAttribute("aria-hidden", "true");
      choice.append(input, chip);
      group.append(choice);
    }
    row.append(sample, name, group);
    return row;
  }

  function reservedNote(category) {
    if (category === "responsibleType") {
      return "Equipo mixto: la tarjeta se parte en diagonal con los dos colores. Sin responsable: gris reservado.";
    }
    if (category === "responsible") {
      return "Con dos o más responsables la tarjeta se parte en diagonal con los colores de los dos primeros. Sin responsable: gris reservado.";
    }
    if (category === "client") {
      return "Las actividades sin cliente (administrativas) usan el gris reservado.";
    }
    return "";
  }

  function applySearchFilter() {
    const query = normalizeKey(dom.cardColorSearch.value);
    let visible = 0;
    for (const row of dom.cardColorValues.querySelectorAll(".card-color-row")) {
      const match = !query || row.dataset.searchText.includes(query);
      row.hidden = !match;
      if (match) visible += 1;
    }
    dom.cardColorValues.querySelector(".card-color-empty")?.remove();
    if (!visible && dom.cardColorValues.querySelector(".card-color-row")) {
      dom.cardColorValues.append(createElement("li", "card-color-empty", "Ningún valor coincide con la búsqueda."));
    }
  }

  function renderCardColorDialog() {
    ensureAssignments();
    const { category } = preferences;
    dom.cardColorCategory.value = category;
    dom.cardColorHint.textContent = cardColorCategory(category).hint;
    const values = catalogValues(category);
    dom.cardColorSearchField.hidden = values.length <= LIST_SEARCH_THRESHOLD;
    dom.cardColorSearch.value = "";
    const rows = values.map((value, index) => buildValueRow(value, index, category));
    if (!rows.length) {
      rows.push(createElement("li", "card-color-empty", "No hay valores registrados en el catálogo para esta categoría."));
    }
    dom.cardColorValues.replaceChildren(...rows);
    dom.cardColorReserved.textContent = reservedNote(category);
    dom.cardColorReserved.hidden = !dom.cardColorReserved.textContent;
  }

  function openCardColorsDialog() {
    preferences = readPreferences();
    renderCardColorDialog();
    announce("");
    openDialog("cardColorsDialog");
    window.requestAnimationFrame(() => dom.cardColorCategory.focus());
  }

  function handleCategoryChange() {
    persist(withCardColorCategory(preferences, dom.cardColorCategory.value));
    renderCardColorDialog();
    announce(`Las tarjetas se colorean por ${cardColorCategory(preferences.category).label.toLowerCase()}.`);
    renderAll();
  }

  function handleSwatchChange(event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== "radio") return;
    const row = input.closest(".card-color-row");
    if (!row) return;
    const { category } = preferences;
    persist(withCardColorOverride(preferences, category, row.dataset.valueKey, input.value));
    row.querySelector(".card-color-sample").dataset.swatch = cardColorSwatchIdFor(preferences, category, row.dataset.valueKey);
    announce(`Color de ${row.querySelector(".card-color-name").firstChild.textContent}: ${cardColorSwatchById(input.value)?.name ?? ""}.`);
    renderAll();
  }

  function handleReset() {
    persist(null);
    renderCardColorDialog();
    announce("Colores restablecidos.");
    renderAll();
    showToast("Colores de tarjetas restablecidos.");
  }

  function bindCardColorEvents() {
    dom.cardColorCategory.replaceChildren(...CARD_COLOR_CATEGORIES.map((item) => {
      const option = document.createElement("option");
      option.value = item.key;
      option.textContent = item.label;
      return option;
    }));
    dom.cardColorsButton.addEventListener("click", openCardColorsDialog);
    dom.cardColorCategory.addEventListener("change", handleCategoryChange);
    dom.cardColorSearch.addEventListener("input", applySearchFilter);
    dom.cardColorValues.addEventListener("change", handleSwatchChange);
    dom.cardColorResetButton.addEventListener("click", handleReset);
    dom.cardColorsForm.addEventListener("submit", (event) => {
      event.preventDefault();
      closeDialog("cardColorsDialog");
    });
  }

  // Tras `uiPreferences.clear()` (reinicio con preferencias) o un cambio externo.
  function refreshCardColorPreference() {
    preferences = readPreferences();
    applyCardColorPreference();
  }

  applyCardColorPreference();

  return {
    cardColorPreferences,
    resolveActivityColor,
    responsibleChipSwatch,
    valueBadgeSwatch,
    exportLegend,
    applyCardColorPreference,
    refreshCardColorPreference,
    openCardColorsDialog,
    bindCardColorEvents
  };
}
