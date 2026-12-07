import { addDaysISO, todayInBogota } from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeMobileMonthPicker } from "../ui/dialogs.js";
import { createElement, formatDisplayDate } from "../ui/presentation.js";

// Agenda diaria móvil: selección y cambio de día (appState.mobileAgendaDate) y
// render de la lista de tarjetas del día. renderCalendar y buildActivityCard
// vienen de calendar-view; el guardado, de app.js.
export function createMobileAgenda({
  buildActivityCard,
  renderCalendar,
  scheduleSave
}) {
  function selectMobileAgendaDate(date) {
    appState.mobileAgendaDate = date;
    appState.appDocument.settings.currentDate = date;
    if (dom.mobileMonthDialog.open) closeMobileMonthPicker({ restoreFocus: false });
    renderCalendar();
    scheduleSave();
  }

  function changeMobileAgendaDay(delta) {
    selectMobileAgendaDate(addDaysISO(
      appState.mobileAgendaDate || appState.appDocument.settings.currentDate || todayInBogota(),
      delta
    ));
  }

  function renderMobileAgenda(date, items, maps, holiday) {
    appState.mobileAgendaDate = date;
    dom.mobileAgendaTitle.textContent = formatDisplayDate(date, { weekday: "long" });
    dom.mobileAgendaMeta.textContent = [
      holiday?.name,
      `${items.length} actividad${items.length === 1 ? "" : "es"} visible${items.length === 1 ? "" : "s"}`
    ].filter(Boolean).join(" · ");
    dom.mobileAgendaAddButton.disabled = !appState.hasEditControl;
    dom.mobileAgendaExportButton.disabled = !date;
    dom.mobileAgendaExportButton.title = date
      ? `Descargar imagen de ${formatDisplayDate(date)}`
      : "Selecciona un día para descargar su imagen";
    const fragment = document.createDocumentFragment();
    if (!items.length) {
      const empty = createElement("div", "mobile-agenda-empty");
      empty.append(
        createElement("strong", "", "No hay actividades en este día"),
        createElement("p", "", "Selecciona otra fecha o agrega una nueva actividad.")
      );
      fragment.append(empty);
    }
    for (const activity of items) {
      const card = buildActivityCard(activity, maps);
      card.draggable = false;
      fragment.append(card);
    }
    dom.mobileAgendaList.replaceChildren(fragment);
  }

  return {
    selectMobileAgendaDate,
    changeMobileAgendaDay,
    renderMobileAgenda
  };
}
