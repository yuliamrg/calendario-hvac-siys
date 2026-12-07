import {
  SERVICE_TYPES,
  holidayMapForYears,
  isQuarantineActivity,
  parseISODate,
  todayInBogota,
  validatePlanningDate
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog, showFormErrors } from "../ui/dialogs.js";
import { createElement, formatDisplayDate } from "../ui/presentation.js";

// Bandeja Pendiente: diálogo para enviar una tarjeta a Pendiente y diálogo para
// asignarle una fecha (con aviso de fecha no laborable). Las actividades
// pendientes de confirmar viven en la clausura; app.js aporta la mutación por
// contrato, los mapas de catálogo y el cajón de actividad.
export function createQuarantine({
  lookupMaps,
  mutateWithContract,
  renderActivityDrawer
}) {
  let pendingQuarantineActivityId = null;
  let pendingQuarantineAssignId = null;

  function renderQuarantineAssignWarning() {
    const date = dom.quarantineAssignDate.value;
    if (!date) {
      dom.quarantineAssignWarning.hidden = true;
      dom.quarantineAssignWarning.replaceChildren();
      return;
    }
    const holidays = holidayMapForYears([Number(date.slice(0, 4))], appState.appDocument.holidayOverrides);
    const validation = validatePlanningDate(date, holidays);
    dom.quarantineAssignWarning.hidden = validation.valid;
    dom.quarantineAssignWarning.replaceChildren();
    if (!validation.valid) {
      dom.quarantineAssignWarning.append(
        createElement("p", "", `${validation.reason} Podrás asignarla sólo después de confirmar la decisión.`)
      );
    }
    dom.confirmQuarantineAssignButton.disabled = !parseISODateSafely(date);
  }

  function parseISODateSafely(value) {
    try {
      parseISODate(value);
      return true;
    } catch {
      return false;
    }
  }

  function openQuarantineAssignDialog(activityId, date = null) {
    const activity = appState.appDocument.activities.find((item) => item.id === activityId);
    if (!activity || !isQuarantineActivity(activity) || !appState.hasEditControl) return;
    pendingQuarantineAssignId = activityId;
    const maps = lookupMaps();
    const client = maps.clients.get(activity.clientId);
    dom.quarantineAssignSummary.textContent = `${client?.name ?? SERVICE_TYPES[activity.serviceType] ?? "Actividad"}. Elige una fecha laborable para devolverla al calendario.`;
    dom.quarantineAssignDate.value = date || appState.appDocument.settings.currentDate || todayInBogota();
    showFormErrors(dom.quarantineAssignErrors, []);
    renderQuarantineAssignWarning();
    openDialog("quarantineAssignDialog");
  }

  function applyQuarantineAssignment(activityId, date) {
    const holidays = holidayMapForYears([Number(date.slice(0, 4))], appState.appDocument.holidayOverrides);
    const validation = validatePlanningDate(date, holidays);
    if (!validation.valid && !window.confirm(`${validation.reason}\n\n¿Asignar de todos modos?`)) return false;
    mutateWithContract("activity.assign-date", {
      activityId,
      targetDate: date,
      allowNonWorking: !validation.valid
    }, "Actividad devuelta al calendario");
    return true;
  }

  function openQuarantineDialog(activityId) {
    const activity = appState.appDocument.activities.find((item) => item.id === activityId);
    if (!activity || isQuarantineActivity(activity) || !appState.hasEditControl) return;
    pendingQuarantineActivityId = activityId;
    const maps = lookupMaps();
    const client = maps.clients.get(activity.clientId);
    const site = maps.sites.get(activity.siteId);
    dom.quarantineSummary.textContent = `${client?.name ?? SERVICE_TYPES[activity.serviceType] ?? "Actividad"}${site?.name ? ` · ${site.name}` : ""} · ${formatDisplayDate(activity.date)}.`;
    dom.quarantineScopeFieldset.hidden = !activity.seriesId;
    dom.quarantineSeriesScopeRow.hidden = !activity.seriesId;
    dom.quarantineForm.querySelector('input[value="single"]').checked = true;
    showFormErrors(dom.quarantineErrors, []);
    openDialog("quarantineDialog");
  }

  function handleQuarantineSubmit(event) {
    event.preventDefault();
    const activity = appState.appDocument.activities.find((item) => item.id === pendingQuarantineActivityId);
    if (!activity) return;
    const scope = dom.quarantineForm.querySelector('input[name="quarantineScope"]:checked')?.value ?? "single";
    if (scope === "series" && !window.confirm("Toda la actividad se convertirá en un solo Pendiente y las demás fechas se eliminarán. ¿Continuar?")) {
      return;
    }
    try {
      mutateWithContract(
        "activity.quarantine",
        { activityId: activity.id, scope },
        scope === "series" ? "Toda la actividad enviada a Pendiente" : "Tarjeta enviada a Pendiente"
      );
      pendingQuarantineActivityId = null;
      closeDialog("quarantineDialog");
      renderActivityDrawer(activity.id);
    } catch (error) {
      showFormErrors(dom.quarantineErrors, [error.message]);
    }
  }

  function handleQuarantineAssignSubmit(event) {
    event.preventDefault();
    const activityId = pendingQuarantineAssignId;
    const date = dom.quarantineAssignDate.value;
    if (!activityId || !parseISODateSafely(date)) {
      showFormErrors(dom.quarantineAssignErrors, ["Selecciona una fecha válida."]);
      return;
    }
    try {
      const applied = applyQuarantineAssignment(activityId, date);
      if (!applied) return;
      pendingQuarantineAssignId = null;
      closeDialog("quarantineAssignDialog");
      renderActivityDrawer(activityId);
    } catch (error) {
      showFormErrors(dom.quarantineAssignErrors, [error.message]);
    }
  }

  return {
    renderQuarantineAssignWarning,
    openQuarantineAssignDialog,
    applyQuarantineAssignment,
    openQuarantineDialog,
    handleQuarantineSubmit,
    handleQuarantineAssignSubmit
  };
}
