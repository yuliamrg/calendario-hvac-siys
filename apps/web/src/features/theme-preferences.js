import { normalizeDisplayText } from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog, showFormErrors } from "../ui/dialogs.js";
import { applyViewClasses, deriveViewClasses } from "../ui/view-state.js";

// Preferencias de vista, tema y movimiento, banco de tarjetas colapsable y
// normalización de textos visibles. app.js aporta las preferencias persistidas,
// las consultas de medios y las acciones transversales (toast y mutación).
export function createThemePreferences({
  uiPreferences,
  systemThemeQuery,
  compactLayoutQuery,
  showToast,
  mutateWithContract
}) {
  function readViewState() {
    const prefs = uiPreferences.read();
    return {
      catalogCollapsed: prefs.catalogCollapsed === true,
      isMobileLayout: compactLayoutQuery?.matches ?? false,
      catalogMobileOpen: document.body.classList.contains("catalog-mobile-open"),
      motionEnabled: prefs.motion === true,
      prefersReducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true,
      hasEditControl: appState.hasEditControl
    };
  }

  function applyViewState() {
    const classes = applyViewClasses(document.body, deriveViewClasses(readViewState()));
    globalThis.calendaryThreeMotion?.setEnabled(classes["motion-enhanced"]);
    return classes;
  }

  function applyCatalogPreference() {
    const classes = applyViewState();
    if (compactLayoutQuery?.matches) {
      const open = classes["catalog-mobile-open"];
      dom.toggleCatalogButton.setAttribute("aria-expanded", String(open));
      dom.toggleCatalogButton.title = open ? "Cerrar banco de tarjetas" : "Abrir banco de tarjetas";
      dom.toggleCatalogButton.querySelector(".visually-hidden").textContent = dom.toggleCatalogButton.title;
      return;
    }
    const collapsed = classes["catalog-collapsed"];
    dom.toggleCatalogButton.setAttribute("aria-expanded", String(!collapsed));
    dom.toggleCatalogButton.title = collapsed ? "Mostrar banco de tarjetas" : "Ocultar banco de tarjetas";
    dom.toggleCatalogButton.querySelector(".visually-hidden").textContent = dom.toggleCatalogButton.title;
  }

  function toggleCatalog() {
    if (compactLayoutQuery?.matches) {
      document.body.classList.toggle("catalog-mobile-open");
      applyCatalogPreference();
      return;
    }
    const collapsed = !document.body.classList.contains("catalog-collapsed");
    uiPreferences.update({ catalogCollapsed: collapsed });
    applyCatalogPreference();
  }

  function themePreference() {
    const value = uiPreferences.read().theme;
    return ["light", "dark", "system"].includes(value) ? value : "system";
  }

  function applyThemePreference() {
    const preference = themePreference();
    const resolved = preference === "system"
      ? systemThemeQuery?.matches ? "dark" : "light"
      : preference;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    const labels = { light: "Claro", dark: "Oscuro", system: "Sistema" };
    if (dom.themeButton) {
      const label = dom.themeButton.querySelector("strong");
      if (label) label.textContent = `Tema: ${labels[preference]}`;
      else dom.themeButton.textContent = `Tema: ${labels[preference]}`;
      const order = ["system", "light", "dark"];
      const next = order[(order.indexOf(preference) + 1) % order.length];
      dom.themeButton.title = `Tema: ${labels[preference]}. Cambiar a ${labels[next]}`;
      dom.themeButton.setAttribute("aria-label", dom.themeButton.title);
    }
  }

  function cycleThemePreference() {
    const order = ["system", "light", "dark"];
    const current = themePreference();
    const next = order[(order.indexOf(current) + 1) % order.length];
    uiPreferences.update({ theme: next });
    applyThemePreference();
    const labels = { light: "claro", dark: "oscuro", system: "del sistema" };
    showToast(`Tema ${labels[next]} aplicado.`);
  }

  function handleThemeSubmit(event) {
    event.preventDefault();
    const selected = dom.themeForm.querySelector('input[name="themeMode"]:checked')?.value ?? "system";
    uiPreferences.update({ theme: selected });
    uiPreferences.update({ motion: dom.motionEnabled.checked });
    applyThemePreference();
    applyMotionPreference();
    closeDialog("themeDialog");
    showToast(`Tema ${selected === "system" ? "del sistema" : selected === "dark" ? "oscuro" : "claro"} aplicado.`);
  }

  function motionPreference() {
    return uiPreferences.read().motion === true;
  }

  function applyMotionPreference() {
    const prefs = uiPreferences.read();
    applyViewState();
    if (dom.motionEnabled) dom.motionEnabled.checked = prefs.motion === true;
    if (dom.motionButton) {
      dom.motionButton.setAttribute("aria-pressed", String(prefs.motion === true));
      dom.motionButton.querySelector("strong").textContent = `Animaciones visuales: ${prefs.motion === true ? "activas" : "inactivas"}`;
    }
  }

  function toggleMotionPreference() {
    const next = !motionPreference();
    uiPreferences.update({ motion: next });
    applyMotionPreference();
    showToast(next ? "Animaciones visuales activadas." : "Animaciones visuales desactivadas.");
  }

  function normalizationCandidate(value, maxLength) {
    return typeof value === "string" && value.trim() ? normalizeDisplayText(value, maxLength) : value;
  }

  function updateNormalizationPreview() {
    const counts = { activities: 0, catalog: 0, meta: 0 };
    const changed = (value, maxLength) => normalizationCandidate(value, maxLength) !== value;
    if (dom.normalizeActivities.checked) {
      counts.activities = appState.appDocument.activities.reduce((total, activity) => total + Number(
        changed(activity.city, 120) || changed(activity.observations, 5000)
      ), 0);
    }
    if (dom.normalizeMeta.checked) {
      counts.meta = [appState.appDocument.calendarMeta.name, appState.appDocument.calendarMeta.coordinator]
        .reduce((total, value) => total + Number(changed(value, 160)), 0);
    }
    if (dom.normalizeCatalog.checked) {
      const values = [
        ...appState.appDocument.catalog.cities.flatMap((item) => [item.name]),
        ...appState.appDocument.catalog.clients.flatMap((item) => [item.name]),
        ...appState.appDocument.catalog.sites.flatMap((item) => [item.name, item.city, item.zone, item.shoppingCenter, item.address, item.entryConditions]),
        ...appState.appDocument.catalog.responsibles.flatMap((item) => [item.name, item.company, item.baseCity, item.group, ...(item.coverage ?? [])])
      ];
      counts.catalog = values.reduce((total, value) => total + Number(changed(value, 240)), 0);
    }
    dom.normalizeTextPreview.textContent = `Vista previa: ${counts.activities} actividad(es), ${counts.catalog} campo(s) de catálogo y ${counts.meta} campo(s) de identificación cambiarían.`;
  }

  function openNormalizeTextDialog() {
    if (!appState.hasEditControl) {
      showToast("Este cronograma está disponible únicamente en modo de solo lectura.", { type: "error" });
      return;
    }
    dom.normalizeActivities.checked = true;
    dom.normalizeCatalog.checked = false;
    dom.normalizeMeta.checked = false;
    showFormErrors(dom.normalizeTextErrors, []);
    updateNormalizationPreview();
    openDialog("normalizeTextDialog");
  }

  function handleNormalizeTextSubmit(event) {
    event.preventDefault();
    if (!dom.normalizeActivities.checked && !dom.normalizeCatalog.checked && !dom.normalizeMeta.checked) {
      showFormErrors(dom.normalizeTextErrors, ["Selecciona al menos un grupo de textos."]);
      return;
    }
    try {
      const outcome = mutateWithContract("document.normalize-text", {
        includeActivities: dom.normalizeActivities.checked,
        includeCatalog: dom.normalizeCatalog.checked,
        includeMeta: dom.normalizeMeta.checked
      }, "Textos visibles normalizados");
      closeDialog("normalizeTextDialog");
      showToast(`${outcome.result.counts.fields} campo(s) normalizado(s).`);
    } catch (error) {
      showFormErrors(dom.normalizeTextErrors, [error.message]);
    }
  }

  return {
    applyViewState,
    applyCatalogPreference,
    toggleCatalog,
    themePreference,
    applyThemePreference,
    cycleThemePreference,
    handleThemeSubmit,
    applyMotionPreference,
    toggleMotionPreference,
    updateNormalizationPreview,
    openNormalizeTextDialog,
    handleNormalizeTextSubmit
  };
}
