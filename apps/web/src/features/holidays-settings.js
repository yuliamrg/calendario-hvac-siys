import { colombianHolidays, compareISODate, safeText, validateHolidayOverride } from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog, showFormErrors } from "../ui/dialogs.js";
import { createElement, timestampLabel } from "../ui/presentation.js";

// Diálogo de festivos y excepciones manuales del calendario, y ajustes de
// identificación del cronograma (nombre y coordinador). No guarda estado propio;
// app.js aporta la mutación por contrato, el mes visible y el detalle de fichas.
export function createHolidaysSettings({
  currentMonthParts,
  detailItem,
  mutateWithContract
}) {
  function openCalendarSettingsDialog() {
    dom.calendarName.value = appState.appDocument.calendarMeta.name;
    dom.calendarCoordinator.value = appState.appDocument.calendarMeta.coordinator;
    const summary = createElement("div", "detail-grid");
    summary.append(detailItem("Revisión", String(appState.appDocument.calendarMeta.revision)));
    summary.append(detailItem("Creado", timestampLabel(appState.appDocument.calendarMeta.createdAt)));
    summary.append(detailItem("Última modificación", timestampLabel(appState.appDocument.calendarMeta.updatedAt)));
    dom.calendarMetaSummary.replaceChildren(summary);
    showFormErrors(dom.calendarSettingsErrors, []);
    openDialog("calendarSettingsDialog");
  }

  function handleCalendarSettingsSubmit(event) {
    event.preventDefault();
    const name = safeText(dom.calendarName.value, 160);
    const coordinator = safeText(dom.calendarCoordinator.value, 160);
    if (!name) {
      showFormErrors(dom.calendarSettingsErrors, ["Escribe un nombre para el cronograma."]);
      return;
    }
    try {
      mutateWithContract("calendar.identify", { name, coordinator }, "Identificación del cronograma actualizada");
      closeDialog("calendarSettingsDialog");
    } catch (error) {
      showFormErrors(dom.calendarSettingsErrors, [error.message]);
    }
  }

  function renderHolidayDialog() {
    const { year } = currentMonthParts();
    dom.holidayYearTitle.textContent = `Festivos calculados de ${year}`;
    const holidays = colombianHolidays(year, appState.appDocument.holidayOverrides);
    const holidayFragment = document.createDocumentFragment();
    for (const holiday of holidays.filter((item) => item.occurrences.length)) {
      const row = createElement("div", "holiday-row");
      row.append(createElement("time", "", holiday.date.slice(5)));
      const copyBlock = createElement("span", "catalog-main");
      copyBlock.append(createElement("strong", "", holiday.name));
      const nominal = holiday.occurrences
        .filter((item) => item.shifted)
        .map((item) => `${item.label}: ${item.nominalDate}`)
        .join(" · ");
      copyBlock.append(createElement("small", "", [
        nominal ? `Trasladado (${nominal})` : "Fecha observada",
        holiday.allowScheduling ? "Programación habilitada manualmente" : ""
      ].filter(Boolean).join(" · ")));
      row.append(copyBlock);
      row.append(createElement("span", "chip", holiday.sources.join(" · ")));
      holidayFragment.append(row);
    }
    dom.holidayList.replaceChildren(holidayFragment);

    const overrideFragment = document.createDocumentFragment();
    const overrides = [...appState.appDocument.holidayOverrides].sort((a, b) => compareISODate(a.date, b.date));
    for (const override of overrides) {
      const row = createElement("div", "override-row");
      row.append(createElement("time", "", override.date));
      const copyBlock = createElement("span", "catalog-main");
      copyBlock.append(createElement("strong", "", override.name));
      copyBlock.append(createElement("small", "", [
        override.type === "allow-scheduling" ? "Programación habilitada" : "Cierre adicional",
        override.reason
      ].filter(Boolean).join(" · ")));
      row.append(copyBlock);
      const remove = createElement("button", "mini-edit", "×");
      remove.type = "button";
      remove.title = "Eliminar excepción";
      remove.setAttribute("aria-label", `Eliminar excepción ${override.name}`);
      remove.addEventListener("click", () => {
        mutateWithContract("holiday.delete", { overrideId: override.id }, "Excepción eliminada");
        renderHolidayDialog();
      });
      row.append(remove);
      overrideFragment.append(row);
    }
    if (!overrides.length) {
      overrideFragment.append(createElement("p", "field-note", "No hay excepciones manuales."));
    }
    dom.overrideList.replaceChildren(overrideFragment);
  }

  function handleHolidaySubmit(event) {
    event.preventDefault();
    const override = {
      date: dom.overrideDate.value,
      type: dom.overrideType.value,
      name: safeText(dom.overrideName.value, 120),
      reason: safeText(dom.overrideReason.value, 500),
    };
    const errors = validateHolidayOverride({ ...override, id: "preview" });
    if (appState.appDocument.holidayOverrides.some((item) => item.active !== false && item.date === override.date)) {
      errors.push("Ya existe una excepción activa para esta fecha.");
    }
    if (errors.length) {
      showFormErrors(dom.holidayFormErrors, errors);
      return;
    }
    mutateWithContract("holiday.add", override, "Excepción de calendario agregada");
    dom.overrideDate.value = "";
    dom.overrideName.value = "";
    dom.overrideReason.value = "";
    showFormErrors(dom.holidayFormErrors, []);
    renderHolidayDialog();
  }

  function renderHolidayDialogIfOpen() {
    if (dom.holidayDialog.open) renderHolidayDialog();
  }

  return {
    openCalendarSettingsDialog,
    handleCalendarSettingsSubmit,
    renderHolidayDialog,
    handleHolidaySubmit,
    renderHolidayDialogIfOpen
  };
}
