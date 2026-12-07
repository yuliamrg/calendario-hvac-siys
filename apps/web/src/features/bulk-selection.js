import {
  ACTIVITY_STATUSES,
  BULK_EDIT_FIELDS,
  RESPONSIBLE_TYPES,
  SERVICE_TYPES,
  compareISODate,
  holidayMapForRange,
  isNonWorkingDate
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog, showFormErrors } from "../ui/dialogs.js";
import { createElement, formatDisplayDate, option, setChildren } from "../ui/presentation.js";

// Selección de tarjetas, barra de selección y operaciones masivas: mover,
// estado, edición de campos y eliminación. La selección vive en
// appState.selectedActivityIds; app.js aporta el render del calendario, el cajón
// y la mutación por contrato.
export function createBulkSelection({
  closeDrawer,
  mutateWithContract,
  renderCalendar,
  showToast
}) {
  function renderSelectionBar() {
    const count = appState.selectedActivityIds.size;
    dom.selectionBar.hidden = count === 0 || !appState.hasEditControl;
    dom.selectionCount.textContent = String(count);
  }

  function refreshSelectionUi() {
    renderCalendar();
    renderSelectionBar();
  }

  function clearActivitySelection() {
    appState.selectedActivityIds.clear();
    refreshSelectionUi();
  }

  function toggleActivitySelection(activityId, force) {
    if (!appState.hasEditControl) return;
    const shouldSelect = force ?? !appState.selectedActivityIds.has(activityId);
    if (shouldSelect) appState.selectedActivityIds.add(activityId);
    else appState.selectedActivityIds.delete(activityId);
    renderCalendar();
    renderSelectionBar();
  }

  function openBulkMoveDialog() {
    const activities = [...appState.selectedActivityIds]
      .map((id) => appState.appDocument.activities.find((item) => item.id === id))
      .filter(Boolean)
      .sort((a, b) => compareISODate(a.date, b.date));
    if (!activities.length) return;
    dom.bulkMoveSummary.textContent = `${activities.length} tarjetas seleccionadas. La referencia será ${formatDisplayDate(activities[0].date)}.`;
    dom.bulkMoveDate.value = activities[0].date;
    updateBulkMoveWarning();
    openDialog("bulkMoveDialog");
  }

  function updateBulkMoveWarning() {
    const target = dom.bulkMoveDate.value;
    if (!target) {
      dom.bulkMoveWarning.hidden = true;
      return;
    }
    const holidays = holidayMapForRange(target, target, appState.appDocument.holidayOverrides);
    const holiday = holidays.get(target);
    const nonWorking = isNonWorkingDate(target, holidays);
    if (nonWorking) {
      dom.bulkMoveWarning.textContent = holiday?.name
        ? `La fecha de referencia es festiva: ${holiday.name}. Puedes conservarla como decisión manual.`
        : "La fecha de referencia es domingo. Puedes conservarla como decisión manual.";
      dom.bulkMoveWarning.hidden = false;
    } else {
      dom.bulkMoveWarning.hidden = true;
    }
  }

  function handleBulkMoveSubmit(event) {
    event.preventDefault();
    const activities = [...appState.selectedActivityIds]
      .map((id) => appState.appDocument.activities.find((item) => item.id === id))
      .filter(Boolean)
      .sort((a, b) => compareISODate(a.date, b.date));
    if (!activities.length) return;
    const mode = dom.bulkMoveForm.elements.moveMode.value;
    try {
      mutateWithContract("activity.move", {
        activityIds: activities.map((item) => item.id),
        targetDate: dom.bulkMoveDate.value,
        anchorId: activities[0].id,
        mode,
        allowNonWorking: true
      }, `${activities.length} tarjetas movidas`);
      clearActivitySelection();
      closeDialog("bulkMoveDialog");
    } catch (error) {
      showToast(error.message, { type: "error" });
    }
  }

  function openBulkStatusDialog() {
    if (!appState.selectedActivityIds.size) return;
    dom.bulkStatusSummary.textContent = `${appState.selectedActivityIds.size} tarjetas seleccionadas. El cambio sólo afectará esas tarjetas.`;
    setChildren(
      dom.bulkStatusValue,
      ...Object.entries(ACTIVITY_STATUSES)
        .filter(([value]) => value !== "to_schedule")
        .map(([value, label]) => option(value, label))
    );
    openDialog("bulkStatusDialog");
  }

  function handleBulkStatusSubmit(event) {
    event.preventDefault();
    const status = dom.bulkStatusValue.value;
    const activities = appState.appDocument.activities.filter((item) => appState.selectedActivityIds.has(item.id));
    if (status === "confirmed" && activities.some((item) => !item.responsibleIds.length)) {
      showToast("No se puede confirmar una selección que contiene tarjetas sin responsables.", { type: "error" });
      return;
    }
    mutateWithContract("activity.bulk-edit", {
      activityIds: activities.map((activity) => activity.id),
      field: "status",
      value: status,
      mode: "replace"
    }, `Estado actualizado en ${activities.length} tarjetas`);
    clearActivitySelection();
    closeDialog("bulkStatusDialog");
  }

  function selectedActivities() {
    return appState.appDocument.activities.filter((activity) => appState.selectedActivityIds.has(activity.id));
  }

  function renderBulkEditControls() {
    const field = dom.bulkEditField.value;
    const requestedMode = dom.bulkEditMode.value;
    dom.bulkEditSelect.hidden = true;
    dom.bulkEditText.hidden = true;
    dom.bulkEditTextarea.hidden = true;
    dom.bulkResponsiblePicker.hidden = true;
    dom.bulkEditModeLabel.hidden = ["serviceType", "status"].includes(field);
    const modes = field === "responsibleIds"
      ? [["replace", "Reemplazar"], ["add", "Agregar"], ["remove", "Quitar"]]
      : field === "city"
        ? [["replace", "Reemplazar"], ["clear", "Vaciar"]]
        : field === "observations"
          ? [["replace", "Reemplazar"], ["append", "Agregar al final"], ["clear", "Vaciar"]]
          : [["replace", "Reemplazar"]];
    setChildren(dom.bulkEditMode, ...modes.map(([value, label]) => option(value, label)));
    if (modes.some(([value]) => value === requestedMode)) dom.bulkEditMode.value = requestedMode;
    if (field === "serviceType") {
      dom.bulkEditSelect.hidden = false;
      setChildren(dom.bulkEditSelect, ...Object.entries(SERVICE_TYPES).map(([value, label]) => option(value, label)));
    } else if (field === "status") {
      dom.bulkEditSelect.hidden = false;
      setChildren(
        dom.bulkEditSelect,
        ...Object.entries(ACTIVITY_STATUSES)
          .filter(([value]) => value !== "to_schedule")
          .map(([value, label]) => option(value, label))
      );
    } else if (field === "responsibleIds") {
      dom.bulkResponsiblePicker.hidden = false;
      const fragment = document.createDocumentFragment();
      for (const responsible of appState.appDocument.catalog.responsibles
        .filter((item) => item.active !== false)
        .sort((a, b) => a.name.localeCompare(b.name, "es"))) {
        const label = createElement("label", "check-row");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = responsible.id;
        label.append(input, createElement("span", "", `${responsible.name} · ${RESPONSIBLE_TYPES[responsible.responsibleType] ?? responsible.responsibleType}`));
        fragment.append(label);
      }
      dom.bulkResponsiblePicker.replaceChildren(createElement("legend", "", "Responsables"), fragment);
    } else if (field === "city") {
      dom.bulkEditText.hidden = false;
      dom.bulkEditValueTitle.textContent = "Ciudad";
    } else {
      dom.bulkEditTextarea.hidden = false;
      dom.bulkEditValueTitle.textContent = "Observaciones";
    }
    const clearMode = dom.bulkEditMode.value === "clear";
    dom.bulkEditValueLabel.hidden = clearMode || field === "responsibleIds";
  }

  function openBulkEditDialog() {
    if (!appState.selectedActivityIds.size) return;
    dom.bulkEditSummary.textContent = `${appState.selectedActivityIds.size} tarjetas seleccionadas. La operación será atómica: si una tarjeta no es válida, no cambiará ninguna.`;
    dom.bulkEditField.value = "serviceType";
    dom.bulkEditText.value = "";
    dom.bulkEditTextarea.value = "";
    showFormErrors(dom.bulkEditErrors, []);
    renderBulkEditControls();
    openDialog("bulkEditDialog");
  }

  function handleBulkEditSubmit(event) {
    event.preventDefault();
    const field = dom.bulkEditField.value;
    const mode = dom.bulkEditMode.value || "replace";
    const ids = [...appState.selectedActivityIds];
    let value = dom.bulkEditSelect.value;
    if (field === "responsibleIds") {
      value = [...dom.bulkResponsiblePicker.querySelectorAll("input:checked")].map((input) => input.value);
    } else if (field === "city") {
      value = dom.bulkEditText.value;
    } else if (field === "observations") {
      value = dom.bulkEditTextarea.value;
    }
    try {
      mutateWithContract("activity.bulk-edit", { activityIds: ids, field, value, mode }, `${BULK_EDIT_FIELDS[field]} actualizado en ${ids.length} tarjetas`);
      clearActivitySelection();
      closeDialog("bulkEditDialog");
    } catch (error) {
      showFormErrors(dom.bulkEditErrors, [error.message]);
    }
  }

  function deleteSelectedActivities() {
    const activities = selectedActivities();
    if (!activities.length) return;
    if (!window.confirm(`¿Eliminar ${activities.length} tarjeta(s) seleccionada(s)? Podrás deshacer esta operación una vez.`)) return;
    try {
      mutateWithContract("activity.delete", { activityIds: activities.map((activity) => activity.id) }, `${activities.length} tarjetas eliminadas`);
      clearActivitySelection();
      closeDrawer();
    } catch (error) {
      showToast(error.message, { type: "error" });
    }
  }

  return {
    renderSelectionBar,
    refreshSelectionUi,
    clearActivitySelection,
    toggleActivitySelection,
    openBulkMoveDialog,
    updateBulkMoveWarning,
    handleBulkMoveSubmit,
    openBulkStatusDialog,
    handleBulkStatusSubmit,
    renderBulkEditControls,
    openBulkEditDialog,
    handleBulkEditSubmit,
    deleteSelectedActivities
  };
}
