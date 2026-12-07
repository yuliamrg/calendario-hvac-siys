import {
  ACTIVITY_STATUSES,
  PLANNING_BUCKETS,
  SERVICE_TYPES,
  compareISODate,
  normalizeFilterArray,
  parseISODate
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog } from "../ui/dialogs.js";
import { filterOptionsBySearch } from "../ui/filter-options.js";
import { createElement } from "../ui/presentation.js";

// Filtros del calendario: chips, diálogo de filtros con búsqueda local de
// opciones, búsqueda global y limpieza. No guarda estado propio; el documento
// vive en appState y app.js aporta render, guardado y reglas de coincidencia.
export function createFilters({
  clone,
  lookupMaps,
  matchesActivityFilters,
  renderAll,
  renderCalendar,
  scheduleSave
}) {
  function renderFilters() {
    dom.globalSearch.value = appState.appDocument.settings.filters.query ?? "";
    const definitions = filterDefinitions();
    const chips = document.createDocumentFragment();
    let count = 0;
    for (const definition of definitions) {
      const selected = normalizeFilterArray(appState.appDocument.settings.filters[definition.key]);
      count += selected.length;
      for (const value of selected) {
        const label = definition.options.find((item) => item.value === value)?.label ?? value;
        const chip = createElement("button", "filter-chip", `${definition.singular}: ${label} ×`);
        chip.type = "button";
        chip.addEventListener("click", () => {
          appState.appDocument.settings.filters[definition.key] = selected.filter((item) => item !== value);
          renderAll();
          scheduleSave();
        });
        chips.append(chip);
      }
    }
    const dateFrom = appState.appDocument.settings.filters.dateFrom;
    const dateTo = appState.appDocument.settings.filters.dateTo;
    if (dateFrom || dateTo) {
      count += 1;
      const chip = createElement("button", "filter-chip", `Fecha: ${dateFrom || "…"} → ${dateTo || "…"} ×`);
      chip.type = "button";
      chip.addEventListener("click", () => {
        appState.appDocument.settings.filters.dateFrom = null;
        appState.appDocument.settings.filters.dateTo = null;
        renderAll();
        scheduleSave();
      });
      chips.append(chip);
    }
    dom.filterChips.replaceChildren(chips);
    dom.filterCount.textContent = String(count);
    dom.clearFiltersButton.hidden = count === 0 && !appState.appDocument.settings.filters.query;
  }

  function filterDefinitions() {
    const uniqueCities = [...new Set([
      ...appState.appDocument.catalog.cities.map((item) => item.name),
      ...appState.appDocument.catalog.sites.map((item) => item.city),
      ...appState.appDocument.activities.map((item) => item.city)
    ].filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    return [
      { key: "cities", title: "Ciudades", singular: "Ciudad", options: uniqueCities.map((value) => ({ value, label: value })) },
      {
        key: "clients", title: "Clientes", singular: "Cliente",
        searchLabel: "Buscar cliente", searchPlaceholder: "Buscar cliente...",
        options: appState.appDocument.catalog.clients.filter((item) => item.active !== false).map((item) => ({ value: item.id, label: item.name }))
      },
      {
        key: "sites", title: "Sedes", singular: "Sede",
        searchLabel: "Buscar sede", searchPlaceholder: "Buscar sede...",
        options: appState.appDocument.catalog.sites.filter((item) => item.active !== false).map((item) => ({ value: item.id, label: item.name }))
      },
      {
        key: "responsibles", title: "Responsables", singular: "Responsable",
        searchLabel: "Buscar responsable", searchPlaceholder: "Buscar responsable...",
        options: appState.appDocument.catalog.responsibles.filter((item) => item.active !== false).map((item) => ({ value: item.id, label: item.name }))
      },
      {
        key: "serviceTypes", title: "Tipos de servicio", singular: "Servicio",
        options: Object.entries(SERVICE_TYPES).map(([value, label]) => ({ value, label }))
      },
      {
        key: "statuses", title: "Estados", singular: "Estado",
        options: Object.entries(ACTIVITY_STATUSES).map(([value, label]) => ({ value, label }))
      },
      {
        key: "planningBuckets", title: "Bandejas", singular: "Bandeja",
        options: Object.entries(PLANNING_BUCKETS).map(([value, label]) => ({ value, label }))
      }
    ].map((definition) => ({
      ...definition,
      options: definition.options.sort((a, b) => a.label.localeCompare(b.label, "es"))
    }));
  }

  function filterOptionMatchCounts(definition, maps) {
    const counts = new Map(definition.options.map((item) => [item.value, 0]));
    const filters = {
      ...clone(appState.appDocument.settings.filters),
      [definition.key]: []
    };
    const scalarFields = {
      cities: "city",
      clients: "clientId",
      sites: "siteId",
      serviceTypes: "serviceType",
      statuses: "status"
    };

    for (const activity of appState.appDocument.activities) {
      if (!matchesActivityFilters(activity, maps, filters)) continue;
      let values;
      if (definition.key === "responsibles") {
        values = new Set(activity.responsibleIds ?? []);
      } else if (definition.key === "planningBuckets") {
        values = [activity.planningBucket ?? "calendar"];
      } else {
        values = [activity[scalarFields[definition.key]] ?? ""];
      }
      for (const value of values) {
        if (counts.has(value)) counts.set(value, counts.get(value) + 1);
      }
    }
    return counts;
  }

  function renderFilterDialog() {
    const maps = lookupMaps();
    const fragment = document.createDocumentFragment();
    for (const definition of filterDefinitions()) {
      const matchCounts = filterOptionMatchCounts(definition, maps);
      const section = createElement("fieldset", "filter-group");
      section.append(createElement("legend", "", definition.title));
      const selected = new Set(normalizeFilterArray(appState.appDocument.settings.filters[definition.key]));
      const rows = new Map();
      let searchInput = null;
      let emptyNote = null;
      if (definition.searchLabel && definition.options.length) {
        searchInput = document.createElement("input");
        searchInput.type = "search";
        searchInput.className = "filter-option-search";
        searchInput.autocomplete = "off";
        searchInput.id = `filterSearch-${definition.key}`;
        searchInput.placeholder = definition.searchPlaceholder;
        searchInput.setAttribute("aria-label", definition.searchLabel);
        section.append(searchInput);
      }
      for (const item of definition.options) {
        const matches = matchCounts.get(item.value) ?? 0;
        const label = createElement("label", "check-row");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = `filter-${definition.key}`;
        input.value = item.value;
        input.checked = selected.has(item.value);
        input.disabled = matches === 0 && !input.checked;
        label.append(input, createElement("span", "", `${item.label} (${matches})`));
        rows.set(item.value, label);
        section.append(label);
      }
      if (!definition.options.length) {
        section.append(createElement("p", "field-note", "Sin opciones disponibles."));
      } else if (searchInput) {
        emptyNote = createElement("p", "field-note filter-empty-note", "Sin coincidencias");
        emptyNote.hidden = true;
        section.append(emptyNote);
        searchInput.addEventListener("input", () => {
          const visibleValues = new Set(
            filterOptionsBySearch(definition.options, searchInput.value).map((item) => item.value)
          );
          for (const [value, row] of rows) row.hidden = !visibleValues.has(value);
          emptyNote.hidden = visibleValues.size !== 0;
        });
      }
      fragment.append(section);
    }
    dom.filterGrid.replaceChildren(fragment);
    dom.filterDateFrom.value = appState.appDocument.settings.filters.dateFrom ?? "";
    dom.filterDateTo.value = appState.appDocument.settings.filters.dateTo ?? "";
    dom.filterDateError.hidden = true;
    dom.filterDateError.textContent = "";
  }

  function openFilterDialog() {
    renderFilterDialog();
    openDialog("filterDialog");
  }

  function clearAllFilters({ close = false } = {}) {
    appState.appDocument.settings.filters = {
      ...appState.appDocument.settings.filters,
      query: "",
      cities: [],
      clients: [],
      sites: [],
      responsibles: [],
      serviceTypes: [],
      statuses: [],
      planningBuckets: [],
      dateFrom: null,
      dateTo: null
    };
    if (close) closeDialog("filterDialog");
    renderAll();
    scheduleSave();
  }

  function handleFilterSubmit(event) {
    event.preventDefault();
    const dateFrom = dom.filterDateFrom.value || null;
    const dateTo = dom.filterDateTo.value || null;
    try {
      if (dateFrom) parseISODate(dateFrom);
      if (dateTo) parseISODate(dateTo);
      if (dateFrom && dateTo && compareISODate(dateTo, dateFrom) < 0) {
        throw new TypeError("La fecha final no puede ser anterior a la inicial.");
      }
    } catch (error) {
      dom.filterDateError.textContent = error.message;
      dom.filterDateError.hidden = false;
      return;
    }
    for (const definition of filterDefinitions()) {
      appState.appDocument.settings.filters[definition.key] = [
        ...dom.filterGrid.querySelectorAll(`input[name="filter-${definition.key}"]:checked`)
      ].map((input) => input.value);
    }
    appState.appDocument.settings.filters.dateFrom = dateFrom;
    appState.appDocument.settings.filters.dateTo = dateTo;
    closeDialog("filterDialog");
    renderAll();
    scheduleSave();
  }

  function updateFilter(name, value) {
    appState.appDocument.settings.filters[name] = value;
    renderCalendar();
    scheduleSave();
  }

  return {
    renderFilters,
    filterDefinitions,
    openFilterDialog,
    clearAllFilters,
    handleFilterSubmit,
    updateFilter
  };
}
