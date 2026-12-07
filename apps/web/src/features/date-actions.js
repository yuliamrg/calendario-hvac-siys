import {
  addDaysISO,
  compareISODate,
  generateSeriesDates,
  holidayMapForRange,
  holidayMapForYears,
  isNonWorkingDate,
  isQuarantineActivity
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog, showFormErrors } from "../ui/dialogs.js";
import { createElement, formatDisplayDate } from "../ui/presentation.js";

// Acciones de fecha: diálogo de rango de serie (ampliar/duplicar a un rango) y
// acción de fecha táctil (mover, duplicar o ampliar a otra fecha). El drop
// pendiente se comparte con drag-drop por appState.pendingDrop.
export function createDateActions({
  applyPendingDrop,
  clearActivitySelection,
  mutateWithContract,
  renderActivityDrawer,
  showToast
}) {
  let pendingTouchActivityId = null;
  let pendingSeriesRangeActivityId = null;
  let seriesRangeForcedDates = new Set();

  function openSeriesRangeDialog(activityId, { fromDate = null, toDate = null } = {}) {
    const activity = appState.appDocument.activities.find((item) => item.id === activityId);
    if (!activity || !appState.hasEditControl || isQuarantineActivity(activity)) return;
    pendingSeriesRangeActivityId = activityId;
    seriesRangeForcedDates = new Set();
    const start = fromDate || activity.date;
    const end = toDate && compareISODate(toDate, start) >= 0
      ? toDate
      : "";
    dom.seriesRangeFrom.value = start;
    dom.seriesRangeTo.value = end;
    dom.seriesRangeIncludeNonWorking.checked = false;
    dom.seriesRangeSummary.textContent = `Actividad del ${formatDisplayDate(activity.date)}. Completa sólo la fecha de ampliación para trabajar un día; la fecha final es opcional para aplicar el rango. Las fechas existentes se conservarán sin duplicarse.`;
    showFormErrors(dom.seriesRangeErrors, []);
    updateSeriesRangePreview();
    openDialog("seriesRangeDialog");
  }

  function updateSeriesRangePreview() {
    const activity = appState.appDocument.activities.find((item) => item.id === pendingSeriesRangeActivityId);
    const fromDate = dom.seriesRangeFrom.value;
    const toDate = dom.seriesRangeTo.value;
    const endDate = toDate || fromDate;
    const isRange = Boolean(toDate);
    dom.seriesRangeNonWorkingLabel.hidden = !isRange;
    if (!isRange) dom.seriesRangeIncludeNonWorking.checked = false;
    if (!activity || !fromDate || (toDate && compareISODate(toDate, fromDate) < 0)) {
      dom.seriesRangePreview.hidden = true;
      dom.seriesRangePreview.replaceChildren();
      return;
    }
    const holidays = holidayMapForRange(fromDate, endDate, appState.appDocument.holidayOverrides);
    const generated = generateSeriesDates(fromDate, endDate, holidays, {
      includeAllNonWorking: !isRange || dom.seriesRangeIncludeNonWorking.checked,
      forceIncludeDates: isRange ? [...seriesRangeForcedDates] : []
    });
    const existing = new Set(
      appState.appDocument.activities
        .filter((item) => item.seriesId && item.seriesId === activity.seriesId)
        .map((item) => item.date)
    );
    if (!activity.seriesId) existing.add(activity.date);
    const wrapper = createElement("div");
    const newDates = generated.included.filter((date) => !existing.has(date));
    wrapper.append(createElement("strong", "", `${newDates.length} tarjeta${newDates.length === 1 ? "" : "s"} nueva${newDates.length === 1 ? "" : "s"} se crearán.`));
    if (generated.included.length && newDates.length < generated.included.length) {
      wrapper.append(createElement("p", "", `${generated.included.length - newDates.length} fecha${generated.included.length - newDates.length === 1 ? "" : "s"} ya pertenece${generated.included.length - newDates.length === 1 ? "" : "n"} a esta actividad.`));
    }
    for (const item of generated.omitted) {
      const label = createElement("label", "check-row");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = seriesRangeForcedDates.has(item.date);
      checkbox.dataset.forceDate = item.date;
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) seriesRangeForcedDates.add(item.date);
        else seriesRangeForcedDates.delete(item.date);
        updateSeriesRangePreview();
      });
      label.append(checkbox, createElement("span", "", `${formatDisplayDate(item.date, { weekday: "long" })}: ${item.reason}. Incluir sólo esta fecha`));
      wrapper.append(label);
    }
    dom.seriesRangePreview.replaceChildren(wrapper);
    dom.seriesRangePreview.hidden = false;
  }

  function applySeriesRangeAction(mode) {
    const activityId = pendingSeriesRangeActivityId;
    const fromDate = dom.seriesRangeFrom.value;
    const toDate = dom.seriesRangeTo.value;
    if (!activityId || !fromDate) return;
    try {
      const operation = toDate ? "activity.extend-range" : mode === "extend" ? "activity.extend" : "activity.duplicate";
      const payload = toDate
        ? {
            activityId,
            fromDate,
            toDate,
            mode,
            includeNonWorking: dom.seriesRangeIncludeNonWorking.checked,
            forceIncludeDates: [...seriesRangeForcedDates]
          }
        : mode === "extend"
          ? { activityId, targetDate: fromDate, allowNonWorking: true }
          : { activityIds: [activityId], targetDate: fromDate, anchorId: activityId, allowNonWorking: true };
      const outcome = mutateWithContract(
        operation,
        payload,
        toDate
          ? mode === "extend" ? "Actividad ampliada al rango" : "Actividad duplicada al rango"
          : mode === "extend" ? "Actividad ampliada a otro día" : "Actividad duplicada a otro día"
      );
      if (outcome.warnings?.length) {
        showToast(
          toDate
            ? `${outcome.warnings.length} fecha(s) se omitieron o requieren revisión.`
            : "La fecha elegida es domingo o festivo. La programación se conservó por decisión manual.",
          { duration: 7000 }
        );
      }
      closeDialog("seriesRangeDialog");
      pendingSeriesRangeActivityId = null;
      seriesRangeForcedDates = new Set();
      clearActivitySelection();
      const firstActivityId = outcome.result.activityId ?? outcome.result.activityIds?.[0];
      if (firstActivityId) renderActivityDrawer(firstActivityId);
    } catch (error) {
      showFormErrors(dom.seriesRangeErrors, [error.message]);
    }
  }

  function updateActivityDateActionWarning() {
    const activity = appState.appDocument.activities.find((item) => item.id === pendingTouchActivityId);
    const date = dom.activityDateActionDate.value;
    if (!activity || !date) return;
    const sameDate = activity.date === date;
    dom.touchMoveButton.disabled = sameDate;
    dom.touchExtendButton.disabled = sameDate;
    const holidays = holidayMapForYears([Number(date.slice(0, 4))], appState.appDocument.holidayOverrides);
    const holiday = holidays.get(date);
    if (sameDate) {
      dom.activityDateActionWarning.textContent = "La fecha elegida ya pertenece a esta tarjeta. Puedes duplicarla, pero mover o ampliar no haría cambios.";
      dom.activityDateActionWarning.hidden = false;
    } else if (isNonWorkingDate(date, holidays)) {
      dom.activityDateActionWarning.textContent = holiday?.name
        ? `${holiday.name}. La operación requiere una decisión manual.`
        : "La fecha elegida es domingo. La operación requiere una decisión manual.";
      dom.activityDateActionWarning.hidden = false;
    } else {
      dom.activityDateActionWarning.hidden = true;
    }
  }

  function openActivityDateActionDialog(activityId) {
    const activity = appState.appDocument.activities.find((item) => item.id === activityId);
    if (!activity || !appState.hasEditControl) return;
    pendingTouchActivityId = activityId;
    dom.activityDateActionSummary.textContent = `Actividad del ${formatDisplayDate(activity.date)}. Elige otra fecha y luego Mover, Duplicar o Ampliar.`;
    dom.activityDateActionDate.value = addDaysISO(activity.date, 1);
    updateActivityDateActionWarning();
    openDialog("activityDateActionDialog");
  }

  function applyTouchDateAction(action) {
    const activity = appState.appDocument.activities.find((item) => item.id === pendingTouchActivityId);
    const date = dom.activityDateActionDate.value;
    if (!activity || !date) return;
    const holidayMap = holidayMapForYears([Number(date.slice(0, 4))], appState.appDocument.holidayOverrides);
    appState.pendingDrop = {
      type: "activity",
      activityIds: [activity.id],
      anchorId: activity.id,
      date,
      holidayMap
    };
    pendingTouchActivityId = null;
    closeDialog("activityDateActionDialog");
    applyPendingDrop(action);
  }

  function bindDateActionEvents() {
    dom.activityDateActionForm.addEventListener("submit", (event) => event.preventDefault());
    dom.activityDateActionDate.addEventListener("change", updateActivityDateActionWarning);
    dom.touchMoveButton.addEventListener("click", () => applyTouchDateAction("move"));
    dom.touchDuplicateButton.addEventListener("click", () => applyTouchDateAction("duplicate"));
    dom.touchExtendButton.addEventListener("click", () => applyTouchDateAction("extend"));
    dom.seriesRangeForm.addEventListener("submit", (event) => {
      event.preventDefault();
      applySeriesRangeAction("extend");
    });
    dom.seriesRangeDuplicateButton.addEventListener("click", () => applySeriesRangeAction("duplicate"));
    dom.seriesRangeFrom.addEventListener("change", () => {
      seriesRangeForcedDates.clear();
      updateSeriesRangePreview();
    });
    dom.seriesRangeTo.addEventListener("change", () => {
      seriesRangeForcedDates.clear();
      updateSeriesRangePreview();
    });
    dom.seriesRangeIncludeNonWorking.addEventListener("change", () => {
      seriesRangeForcedDates.clear();
      updateSeriesRangePreview();
    });
  }

  return {
    openSeriesRangeDialog,
    openActivityDateActionDialog,
    bindDateActionEvents
  };
}
