import {
  PLANNING_BUCKETS,
  SERVICE_TYPES,
  addDaysISO,
  compareActivityOrder,
  dayOfWeek,
  holidayMapForYears,
  isQuarantineActivity,
  monthGridDates,
  todayInBogota,
  toISODate
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { createElement, formatDisplayDate, formatMonthTitle } from "../ui/presentation.js";
import { DAY_NAMES, MAX_VISIBLE_CARDS, SERVICE_CODES } from "../ui/calendar-constants.js";
import {
  activityObservationsTooltip,
  activityResponsiblePresentation,
  activityStatusPresentation,
  buildActivityPresentation
} from "../ui/activity-presentation.js";
import { applyCardColor, cardColorVariantClass } from "../ui/card-colors.js";

// Vista de calendario: tarjetas de actividad, celdas de día, pila de desborde,
// navegación del mes y foco/teclado de la cuadrícula (appState.calendarFocusDate).
// app.js aporta los renders de otras features y los manejadores de arrastre, que
// llegan por ctx (los creados más tarde, como envoltorios diferidos).
export function createCalendarView({
  compactLayoutQuery,
  resolveActivityColor,
  currentMonthParts,
  lookupMaps,
  matchesActivityFilters,
  scheduleSave,
  renderHolidayDialogIfOpen,
  toggleActivitySelection,
  renderActivityDrawer,
  renderDayDrawer,
  openActivityDialog,
  markActivityCompleted,
  handleActivityCardDragOver,
  handleActivityCardDragLeave,
  handleActivityCardDrop,
  clearReorderMarkers,
  clearPlanningBucketDropState,
  handleCalendarDrop,
  bindDayCardReorder,
  selectMobileAgendaDate,
  renderMobileAgenda
}) {
  function buildResponsibleSummary(activity, maps) {
    const responsibles = activityResponsiblePresentation(activity, maps.responsibles);
    const summary = createElement("span", "responsible-summary");
    summary.setAttribute("aria-hidden", "true");
    summary.title = responsibles.accessibleLabel;
    if (!responsibles.entries.length) {
      summary.append(createElement("span", "responsible-summary-empty", "—"));
      return { element: summary };
    }
    const visible = responsibles.entries.slice(0, 2);
    for (const responsible of visible) {
      const typeClass = responsible.visualVariant === "contractor" ? "contractor" : "payroll";
      const avatar = createElement("span", `responsible-avatar ${typeClass}`, responsible.initials);
      avatar.title = responsible.name;
      summary.append(avatar);
    }
    if (responsibles.entries.length > visible.length) {
      summary.append(createElement("span", "responsible-more", `+${responsibles.entries.length - visible.length}`));
    }
    return { element: summary };
  }

  function statusIconElement(status) {
    const statusPresentation = activityStatusPresentation(status);
    const icon = createElement("span", `status-icon status-icon-${status}`);
    icon.setAttribute("aria-hidden", "true");
    if (!["scheduled", "to_schedule", "in_progress"].includes(status)) {
      icon.textContent = statusPresentation.icon;
    }
    return icon;
  }

  function appendActivityCardSelection(card, activity, quarantine) {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "activity-select";
    checkbox.checked = appState.selectedActivityIds.has(activity.id);
    checkbox.disabled = !appState.hasEditControl || quarantine;
    checkbox.hidden = quarantine;
    checkbox.title = quarantine ? "Las operaciones Pendiente son individuales" : "Seleccionar tarjeta";
    checkbox.setAttribute("aria-label", "Seleccionar tarjeta");
    checkbox.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleActivitySelection(activity.id, checkbox.checked);
    });
    card.append(checkbox);
  }

  function bindActivityCardInteractions(card, activity) {
    card.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey) {
        toggleActivitySelection(activity.id);
        return;
      }
      renderActivityDrawer(activity.id);
    });
    card.addEventListener("dragstart", (event) => {
      if (!appState.hasEditControl) {
        event.preventDefault();
        return;
      }
      const ids = appState.selectedActivityIds.has(activity.id) && appState.selectedActivityIds.size > 1
        ? [...appState.selectedActivityIds]
        : [activity.id];
      const payload = { type: "activity", activityIds: ids, anchorId: activity.id };
      appState.dragContext = payload;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-calendario-hvac", JSON.stringify(payload));
    });
    card.addEventListener("dragover", (event) => handleActivityCardDragOver(event, activity));
    card.addEventListener("dragleave", (event) => handleActivityCardDragLeave(event, activity));
    card.addEventListener("drop", (event) => handleActivityCardDrop(event, activity));
    card.addEventListener("dragend", () => {
      appState.dragContext = null;
      document.querySelectorAll(".day-cell.drag-over").forEach((cell) => cell.classList.remove("drag-over"));
      clearReorderMarkers();
      clearPlanningBucketDropState();
    });
  }

  function buildActivityCard(activity, maps, { quarantine = false } = {}) {
    const client = maps.clients.get(activity.clientId);
    const site = maps.sites.get(activity.siteId);
    const serviceLabel = SERVICE_TYPES[activity.serviceType] ?? "Tipo de servicio";
    const serviceCode = SERVICE_CODES[activity.serviceType] ?? "SV";
    const title = activity.serviceType === "administrative" && !client
      ? "Administrativo"
      : client?.name ?? serviceLabel ?? "Cliente sin catálogo";
    const rescheduled = activity.history?.some((item) => item.action === "rescheduled");
    const presentation = buildActivityPresentation(activity, {
      responsibles: maps.responsibles,
      title,
      siteName: site?.name,
      serviceLabel,
      rescheduled
    });
    const responsibleSummary = buildResponsibleSummary(activity, maps);
    const locationLabel = [
      site?.name || activity.city,
      quarantine ? PLANNING_BUCKETS.quarantine : ""
    ].filter(Boolean).join(" · ");
    const color = resolveActivityColor(activity, maps, presentation.responsibles);
    const card = createElement("article", [
      "activity-card",
      cardColorVariantClass(color),
      activity.status.replaceAll("_", "-")
    ].filter(Boolean).join(" ") + (quarantine ? " quarantine-card" : ""));
    applyCardColor(card, color);
    card.draggable = appState.hasEditControl;
    card.dataset.activityId = activity.id;
    card.dataset.serviceCode = serviceCode;
    card.dataset.responsibleCount = String(presentation.responsibles.count);
    card.title = activityObservationsTooltip(activity);
    card.setAttribute(
      "aria-label",
      presentation.accessibleLabel
    );
    if (appState.selectedActivityIds.has(activity.id)) card.classList.add("selected");

    appendActivityCardSelection(card, activity, quarantine);

    const copyBlock = createElement("span", "activity-copy");
    const head = createElement("span", "activity-head");
    const serviceCodeElement = createElement("span", "service-code", serviceCode);
    serviceCodeElement.title = activityObservationsTooltip(activity);
    serviceCodeElement.setAttribute("aria-hidden", "true");
    const moved = rescheduled ? createElement("span", "rescheduled-indicator", "↪") : null;
    if (moved) {
      moved.title = "Actividad reprogramada";
      moved.setAttribute("aria-hidden", "true");
    }
    const titleElement = createElement("strong", "activity-title", title);
    titleElement.title = title;
    head.append(serviceCodeElement);
    if (moved) head.append(moved);
    head.append(titleElement, responsibleSummary.element);
    const location = createElement("small", "activity-location", locationLabel || "Sin sede");
    location.title = locationLabel || "Sin sede";
    copyBlock.append(head, location);
    card.append(copyBlock);

    const flags = createElement("span", "card-flags");
    const openDetail = createElement("button", `quick-open status-action status-${activity.status}`);
    openDetail.append(statusIconElement(activity.status));
    openDetail.type = "button";
    openDetail.title = `Abrir detalle · ${presentation.status.accessibleLabel}`;
    openDetail.setAttribute("aria-label", `Abrir detalle de ${title}`);
    openDetail.addEventListener("click", (event) => {
      event.stopPropagation();
      renderActivityDrawer(activity.id);
    });
    flags.append(openDetail);
    if (!quarantine && appState.hasEditControl && activity.status !== "completed" && activity.status !== "cancelled") {
      const complete = createElement("button", "quick-complete", "✓");
      complete.type = "button";
      complete.title = "Marcar como terminada";
      complete.setAttribute("aria-label", "Marcar como terminada");
      complete.addEventListener("click", (event) => {
        event.stopPropagation();
        markActivityCompleted(activity.id);
      });
      flags.append(complete);
    }
    card.append(flags);

    bindActivityCardInteractions(card, activity);
    return card;
  }

  function buildDayOverflowButton(date, items, maps) {
    const additional = items.slice(MAX_VISIBLE_CARDS);
    const previewItems = additional.slice(0, 4);
    const countLabel = additional.length === 1
      ? "1 actividad adicional"
      : `${additional.length} actividades adicionales`;
    const visibleCountLabel = additional.length === 1
      ? "1 por ver"
      : `${additional.length} por ver`;
    const button = createElement("button", "day-overflow");
    button.type = "button";
    button.dataset.additionalCount = String(additional.length);
    button.title = `Ver las ${items.length} actividades del ${formatDisplayDate(date)}`;
    button.setAttribute(
      "aria-label",
      `Abrir agenda completa del ${formatDisplayDate(date)}. ${items.length} actividades en total; ${countLabel}.`
    );
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-controls", "detailDrawer");

    const stack = createElement("span", "day-overflow-stack");
    stack.setAttribute("aria-hidden", "true");
    for (const [index, activity] of previewItems.entries()) {
      const client = maps.clients.get(activity.clientId);
      const serviceCode = SERVICE_CODES[activity.serviceType] ?? "SV";
      const serviceLabel = SERVICE_TYPES[activity.serviceType] ?? "Actividad";
      const title = activity.serviceType === "administrative" && !client
        ? "Administrativo"
        : client?.name ?? serviceLabel;
      const presentation = buildActivityPresentation(activity, {
        responsibles: maps.responsibles,
        title,
        serviceLabel
      });
      const color = resolveActivityColor(activity, maps, presentation.responsibles);
      const preview = createElement(
        "span",
        ["day-overflow-card", cardColorVariantClass(color), activity.status.replaceAll("_", "-")].filter(Boolean).join(" ")
      );
      applyCardColor(preview, color);
      preview.style.setProperty("--stack-index", String(index));
      preview.title = presentation.observationsTooltip;
      const service = createElement("span", "day-overflow-service", serviceCode);
      service.append(statusIconElement(presentation.status.key));
      preview.append(service, createElement("span", "day-overflow-title", title));
      stack.append(preview);
    }

    const copy = createElement("span", "day-overflow-copy");
    copy.append(
      createElement("strong", "", visibleCountLabel),
      createElement("small", "", "Abrir día")
    );
    button.append(stack, copy, createElement("span", "day-overflow-arrow", "↗"));
    button.addEventListener("click", () => renderDayDrawer(date));
    return button;
  }

  function buildDayNumberButton(date, preferredFocusDate, gridDates) {
    const number = createElement("button", "day-number", String(Number(date.slice(8, 10))));
    number.type = "button";
    const compact = compactLayoutQuery?.matches;
    number.title = `${compact ? "Ver agenda del" : "Crear actividad el"} ${formatDisplayDate(date)}`;
    number.setAttribute("aria-label", number.title);
    number.tabIndex = date === preferredFocusDate ? 0 : -1;
    number.addEventListener("focus", () => {
      appState.calendarFocusDate = date;
    });
    number.addEventListener("click", () => {
      if (compactLayoutQuery?.matches) selectMobileAgendaDate(date);
      else openActivityDialog({ date });
    });
    number.addEventListener("keydown", (event) => {
      const weekdayOffset = (dayOfWeek(date) + 6) % 7;
      const offsets = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7,
        Home: -weekdayOffset,
        End: 6 - weekdayOffset
      };
      if (!(event.key in offsets)) return;
      event.preventDefault();
      const targetDate = addDaysISO(date, offsets[event.key]);
      if (!gridDates.includes(targetDate)) return;
      appState.calendarFocusDate = targetDate;
      number.tabIndex = -1;
      const target = dom.calendarGrid.querySelector(`[data-date="${targetDate}"] .day-number`);
      if (target) {
        target.tabIndex = 0;
        target.focus();
      }
    });
    return number;
  }

  function bindCalendarCellInteractions(cell, date, holidays) {
    cell.addEventListener("dragover", (event) => {
      if (!appState.dragContext) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = appState.dragContext.type === "activity" ? "move" : "copy";
      cell.classList.add("drag-over");
    });
    cell.addEventListener("dragleave", (event) => {
      if (!cell.contains(event.relatedTarget)) cell.classList.remove("drag-over");
    });
    cell.addEventListener("drop", (event) => handleCalendarDrop(event, date, holidays));
    cell.addEventListener("click", (event) => {
      if (event.target.closest("button, input, .activity-card")) return;
      if (compactLayoutQuery?.matches) {
        selectMobileAgendaDate(date);
        return;
      }
      if (!appState.hasEditControl) return;
      openActivityDialog({ date });
    });
  }

  function buildCalendarDayCell({
    date,
    month,
    today,
    agendaDate,
    preferredFocusDate,
    holidays,
    activitiesByDate,
    maps,
    gridDates
  }) {
    const weekday = dayOfWeek(date);
    const holiday = holidays.get(date);
    const cell = createElement("div", "day-cell");
    cell.dataset.date = date;
    cell.setAttribute("role", "group");
    cell.setAttribute("aria-label", `${DAY_NAMES[weekday]} ${formatDisplayDate(date)}${holiday ? `, ${holiday.name}` : ""}`);
    if (Number(date.slice(5, 7)) !== month) cell.classList.add("outside-month");
    if (weekday === 6) cell.classList.add("saturday");
    if (weekday === 0) cell.classList.add("sunday");
    if (holiday?.occurrences?.length || holiday?.manualClosure) cell.classList.add("holiday");
    if (date === today) cell.classList.add("today");
    if (date === agendaDate) cell.classList.add("agenda-selected");

    const header = createElement("div", "day-header");
    header.append(buildDayNumberButton(date, preferredFocusDate, gridDates));
    if (holiday) {
      const holidayLabel = createElement("span", "holiday-label", holiday.name);
      const policy = holiday.allowScheduling ? " · programación habilitada" : "";
      holidayLabel.title = `${holiday.name}${policy}`;
      header.append(holidayLabel);
    } else if (weekday === 0) {
      header.append(createElement("span", "holiday-label", "Domingo"));
    }
    cell.append(header);

    const cardContainer = createElement("div", "day-cards");
    const items = activitiesByDate.get(date) ?? [];
    if (items.length > MAX_VISIBLE_CARDS) cell.classList.add("has-overflow");
    if (items.length) {
      const count = createElement("span", "mobile-day-count", String(items.length));
      count.title = `${items.length} actividad${items.length === 1 ? "" : "es"}`;
      count.setAttribute("aria-label", count.title);
      header.append(count);
    }
    for (const activity of items.slice(0, MAX_VISIBLE_CARDS)) {
      cardContainer.append(buildActivityCard(activity, maps));
    }
    if (items.length > MAX_VISIBLE_CARDS) {
      cardContainer.append(buildDayOverflowButton(date, items, maps));
    }
    cell.append(cardContainer);
    bindDayCardReorder(cardContainer, date, activitiesByDate);
    bindCalendarCellInteractions(cell, date, holidays);
    return cell;
  }

  function renderCalendar() {
    const { year, month } = currentMonthParts();
    dom.monthTitle.textContent = formatMonthTitle(year, month);
    dom.mobileMonthTitle.textContent = dom.monthTitle.textContent;
    const gridDates = monthGridDates(year, month);
    const years = [...new Set(gridDates.map((date) => Number(date.slice(0, 4))))];
    const holidays = holidayMapForYears(years, appState.appDocument.holidayOverrides);
    const maps = lookupMaps();
    const activitiesByDate = new Map();
    for (const activity of appState.appDocument.activities) {
      if (isQuarantineActivity(activity) || !activity.date) continue;
      if (!matchesActivityFilters(activity, maps)) continue;
      const items = activitiesByDate.get(activity.date) ?? [];
      items.push(activity);
      activitiesByDate.set(activity.date, items);
    }
    for (const items of activitiesByDate.values()) items.sort(compareActivityOrder);

    const today = todayInBogota();
    const fragment = document.createDocumentFragment();
    const preferredFocusDate = gridDates.includes(appState.calendarFocusDate)
      ? appState.calendarFocusDate
      : gridDates.includes(appState.appDocument.settings.currentDate)
        ? appState.appDocument.settings.currentDate
        : gridDates.find((date) => Number(date.slice(5, 7)) === month) ?? gridDates[0];
    appState.calendarFocusDate = preferredFocusDate;
    const agendaDate = gridDates.includes(appState.mobileAgendaDate)
      ? appState.mobileAgendaDate
      : gridDates.includes(appState.appDocument.settings.currentDate)
        ? appState.appDocument.settings.currentDate
        : preferredFocusDate;
    for (const date of gridDates) {
      fragment.append(buildCalendarDayCell({
        date,
        month,
        today,
        agendaDate,
        preferredFocusDate,
        holidays,
        activitiesByDate,
        maps,
        gridDates
      }));
    }
    dom.calendarGrid.replaceChildren(fragment);
    if (compactLayoutQuery?.matches) {
      renderMobileAgenda(
        agendaDate,
        activitiesByDate.get(agendaDate) ?? [],
        maps,
        holidays.get(agendaDate)
      );
    } else {
      dom.mobileAgendaList.replaceChildren();
    }
  }

  function changeVisibleMonth(delta) {
    const { year, month } = currentMonthParts();
    const date = new Date(Date.UTC(year, month - 1 + delta, 1));
    appState.appDocument.settings.currentDate = toISODate(date);
    appState.mobileAgendaDate = appState.appDocument.settings.currentDate;
    renderCalendar();
    fadeInCalendarGrid();
    renderHolidayDialogIfOpen();
    scheduleSave();
  }

  // Fundido corto del contenido de la rejilla al cambiar de mes (solo opacidad; sin escalonado).
  // La duración sale del token --motion-fast: con prefers-reduced-motion vale 0 ms y no anima.
  function fadeInCalendarGrid() {
    const duration = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--motion-fast"));
    if (!(duration > 0) || typeof dom.calendarGrid.animate !== "function") return;
    dom.calendarGrid.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration, easing: "cubic-bezier(0.2, 0, 0, 1)" });
  }

  return {
    statusIconElement,
    buildActivityCard,
    renderCalendar,
    changeVisibleMonth
  };
}
