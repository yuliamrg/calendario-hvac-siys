import {
  ACTIVITY_STATUSES,
  PLANNING_BUCKETS,
  RESPONSIBLE_TYPES,
  SERVICE_TYPES,
  STATUS_SCOPES,
  activityIdsForScope,
  compareISODate,
  isQuarantineActivity
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { focusReferenceFor, resolveFocusReference, updateMotionSuspension } from "../ui/dialogs.js";
import { createElement, formatDisplayDate, option, timestampLabel } from "../ui/presentation.js";
import { SERVICE_SHORT_LABELS } from "../ui/calendar-constants.js";
import { buildActivityPresentation } from "../ui/activity-presentation.js";

// Cajón de actividad y cajón de día (appState.activeDrawer): detalle, acciones de
// la tarjeta (estado, orden en el día, eliminar) y manejo de foco al abrir y
// cerrar. drawerReturnFocus es privado. app.js aporta el diálogo de actividad,
// las acciones de fecha, Pendiente y el reordenamiento.
export function createActivityDrawer({
  buildActivityCard,
  responsibleChipSwatch,
  valueBadgeSwatch,
  calendarActivitiesForDate,
  applyActivityReorder,
  exportDayImage,
  hasActiveActivityFilters,
  lookupMaps,
  matchesActivityFilters,
  mutateWithContract,
  openActivityDateActionDialog,
  openActivityDialog,
  openQuarantineAssignDialog,
  openQuarantineDialog,
  refreshSelectionUi,
  showToast,
  statusIconElement
}) {
  let drawerReturnFocus = null;

  function closeDrawer({ restoreFocus = true } = {}) {
    const focusReference = drawerReturnFocus;
    const focusTarget = restoreFocus ? resolveFocusReference(focusReference) : null;
    if (dom.detailDrawer.contains(document.activeElement)) {
      (focusTarget ?? dom.newActivityButton).focus({ preventScroll: true });
    }
    dom.detailDrawer.classList.remove("open");
    dom.detailDrawer.setAttribute("aria-hidden", "true");
    if (dom.detailDrawer.open) dom.detailDrawer.close();
    updateMotionSuspension();
    appState.activeDrawer = null;
    drawerReturnFocus = null;
    if (focusTarget && document.activeElement !== focusTarget) {
      window.requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
    }
  }

  function openDrawer() {
    const wasOpen = dom.detailDrawer.classList.contains("open");
    if (!wasOpen) drawerReturnFocus = focusReferenceFor(document.activeElement);
    if (!dom.detailDrawer.open) dom.detailDrawer.showModal();
    dom.detailDrawer.classList.add("open");
    dom.detailDrawer.setAttribute("aria-hidden", "false");
    updateMotionSuspension();
    if (!wasOpen) {
      window.requestAnimationFrame(() => dom.closeDrawerButton.focus());
    }
  }

  function markActivityCompleted(activityId) {
    try {
      mutateWithContract("activity.status", { activityId, status: "completed", scope: "single" }, "Actividad marcada como terminada");
    } catch (error) {
      showToast(error.message, { type: "error" });
    }
  }

  function detailItem(label, content, { wide = false } = {}) {
    const wrapper = createElement("div", `detail-item${wide ? " detail-item-wide" : ""}`);
    wrapper.append(createElement("span", "", label));
    if (content instanceof Node) wrapper.append(content);
    else wrapper.append(createElement("p", "", content || "—"));
    return wrapper;
  }

  function appendActivityDrawerActions(body, activity, activityId) {
    const actions = createElement("div", "detail-actions");
    const edit = createElement("button", "button small", "Editar tarjeta");
    edit.type = "button";
    edit.disabled = !appState.hasEditControl;
    edit.addEventListener("click", () => openActivityDialog({ activityId }));
    const quarantineActivity = isQuarantineActivity(activity);
    const organizeLabel = quarantineActivity ? "Asignar fecha" : "Mover · Duplicar · Ampliar";
    const organize = createElement("button", "button small", organizeLabel);
    organize.type = "button";
    organize.disabled = !appState.hasEditControl;
    organize.addEventListener("click", () => quarantineActivity
      ? openQuarantineAssignDialog(activityId)
      : openActivityDateActionDialog(activityId));
    if (!quarantineActivity && ["scheduled", "confirmed"].includes(activity.status)) {
      const quarantine = createElement("button", "button small", "Enviar a Pendiente");
      quarantine.type = "button";
      quarantine.disabled = !appState.hasEditControl;
      quarantine.addEventListener("click", () => openQuarantineDialog(activityId));
      actions.append(quarantine);
    }
    const remove = createElement("button", "button small ghost", "Eliminar");
    remove.type = "button";
    remove.disabled = !appState.hasEditControl;
    remove.addEventListener("click", () => deleteActivity(activityId));
    actions.append(edit, organize, remove);
    body.append(actions);

    if (!quarantineActivity && activity.date && appState.hasEditControl) {
      const order = calendarActivitiesForDate(activity.date);
      const index = order.findIndex((item) => item.id === activity.id);
      const orderActions = createElement("div", "detail-actions reorder-actions");
      const controls = [
        ["first", "Primera", index <= 0],
        ["previous", "Anterior", index <= 0],
        ["next", "Siguiente", index < 0 || index >= order.length - 1],
        ["last", "Última", index < 0 || index >= order.length - 1]
      ];
      for (const [direction, label, disabled] of controls) {
        const button = createElement("button", "button small ghost", label);
        button.type = "button";
        button.disabled = disabled;
        button.addEventListener("click", () => moveActivityWithinDay(activity.id, direction));
        orderActions.append(button);
      }
      body.append(detailItem("Orden en el día", orderActions, { wide: true }));
    }
  }

  function appendActivityStatusEditor(body, activity, activityId) {
    const statusEditor = createElement("div", "detail-item detail-item-wide");
    if (isQuarantineActivity(activity)) {
      statusEditor.append(createElement("span", "", "Estado operativo"));
      statusEditor.append(createElement("p", "", "Pendiente · actividad por programar. Asigna una fecha para devolverla al calendario."));
      body.append(statusEditor);
      return;
    }

    statusEditor.append(createElement("span", "", "Actualizar estado"));
    const statusSelect = document.createElement("select");
    statusSelect.id = "drawerStatusSelect";
    statusSelect.setAttribute("aria-label", "Nuevo estado de la actividad");
    statusSelect.disabled = !appState.hasEditControl;
    for (const [value, label] of Object.entries(ACTIVITY_STATUSES)) {
      if (value !== "to_schedule") statusSelect.append(option(value, label));
    }
    statusSelect.value = activity.status;
    statusSelect.style.minHeight = "36px";
    const scopeRow = createElement("div", "status-scope");
    for (const [value, label] of Object.entries(STATUS_SCOPES)) {
      if (!activity.seriesId && value !== "single") continue;
      const labelElement = createElement("label", "radio-row");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "drawerStatusScope";
      input.value = value;
      input.checked = value === "single";
      input.disabled = !appState.hasEditControl;
      labelElement.append(input, createElement("span", "", label));
      scopeRow.append(labelElement);
    }
    const apply = createElement("button", "button primary small", "Aplicar estado");
    apply.type = "button";
    apply.disabled = !appState.hasEditControl;
    apply.addEventListener("click", () => {
      const scope = scopeRow.querySelector("input:checked")?.value ?? "single";
      updateActivityStatus(activityId, statusSelect.value, scope);
    });
    statusEditor.append(statusSelect, scopeRow, apply);
    body.append(statusEditor);
  }

  function renderActivityDrawer(activityId) {
    const activity = appState.appDocument.activities.find((item) => item.id === activityId);
    if (!activity) {
      closeDrawer();
      return;
    }
    appState.activeDrawer = { type: "activity", id: activityId };
    const maps = lookupMaps();
    const client = maps.clients.get(activity.clientId);
    const site = maps.sites.get(activity.siteId);
    const drawerTitle = client?.name ?? (activity.serviceType === "administrative" ? "Administrativo" : "Actividad");
    const presentation = buildActivityPresentation(activity, {
      responsibles: maps.responsibles,
      title: drawerTitle,
      siteName: site?.name,
      serviceLabel: SERVICE_TYPES[activity.serviceType] ?? "Actividad"
    });
    dom.drawerEyebrow.textContent = SERVICE_TYPES[activity.serviceType] ?? "Actividad";
    dom.drawerTitle.textContent = drawerTitle;

    const body = createElement("div", "detail-grid activity-detail-grid");
    const badgeRow = createElement("div", "responsible-chips");
    const statusBadge = createElement("span", `status-badge ${activity.status}`);
    const statusSwatch = valueBadgeSwatch("status", activity.status);
    if (statusSwatch) statusBadge.dataset.swatch = statusSwatch;
    statusBadge.append(
      statusIconElement(activity.status),
      document.createTextNode(presentation.status.label)
    );
    badgeRow.append(statusBadge);
    const serviceBadge = createElement("span", "service-badge", SERVICE_SHORT_LABELS[activity.serviceType] ?? activity.serviceType);
    const serviceSwatch = valueBadgeSwatch("serviceType", activity.serviceType);
    if (serviceSwatch) serviceBadge.dataset.swatch = serviceSwatch;
    badgeRow.append(serviceBadge);
    if (activity.history?.some((item) => item.action === "rescheduled")) {
      badgeRow.append(createElement("span", "chip", "↪ Reprogramada"));
    }
    body.append(badgeRow);
    body.append(detailItem(
      "Fecha",
      activity.date
        ? formatDisplayDate(activity.date, { weekday: "long" })
        : "Sin fecha · Pendiente"
    ));
    body.append(detailItem("Bandeja", PLANNING_BUCKETS[activity.planningBucket ?? "calendar"]));
    const clientSwatch = client ? valueBadgeSwatch("client", client.id) : null;
    if (clientSwatch) {
      const clientChip = createElement("span", "chip", client.name);
      clientChip.dataset.swatch = clientSwatch;
      body.append(detailItem("Cliente", clientChip));
    } else {
      body.append(detailItem("Cliente", client?.name));
    }
    body.append(detailItem("Sede", site?.name));
    body.append(detailItem("Ciudad", activity.city || site?.city));

    const responsibleChips = createElement("div", "responsible-chips");
    if (!presentation.responsibles.entries.length) responsibleChips.append(createElement("span", "chip", "Sin responsable"));
    for (const responsible of presentation.responsibles.entries) {
      const catalogResponsible = maps.responsibles.get(responsible.id) ?? maps.responsibles.get(String(responsible.id));
      const chipSwatch = responsibleChipSwatch(responsible);
      const typeClass = responsible.visualVariant === "contractor" ? "contractor" : "payroll";
      const chip = createElement("span", chipSwatch ? "chip" : `chip ${typeClass}`, responsible.name);
      if (chipSwatch) chip.dataset.swatch = chipSwatch;
      chip.title = [RESPONSIBLE_TYPES[responsible.responsibleType], catalogResponsible?.baseCity, catalogResponsible?.company]
        .filter(Boolean)
        .join(" · ");
      responsibleChips.append(chip);
    }
    body.append(detailItem("Responsables", responsibleChips));
    body.append(detailItem("Tipo de servicio", SERVICE_TYPES[activity.serviceType]));
    body.append(detailItem("Estado", presentation.status.label));
    body.append(detailItem("Observaciones", activity.observations, { wide: true }));

    if (site?.entryConditions || site?.requiresApp != null || site?.address) {
      const operational = createElement("div");
      const lines = [
        site.address ? `Dirección: ${site.address}` : "",
        site.entryConditions ? `Ingreso: ${site.entryConditions}` : "",
        site.requiresApp === true ? "Requiere App SI&S" : site.requiresApp === false ? "No requiere App SI&S" : "Requisito de App sin confirmar"
      ].filter(Boolean);
      for (const line of lines) operational.append(createElement("p", "", line));
      body.append(detailItem("Datos operativos de sede", operational, { wide: true }));
    }
    if (Array.isArray(site?.coverageHints) && site.coverageHints.length) {
      const equipmentCount = site.coverageHints.reduce((sum, hint) => sum + (Number(hint.equipmentCount) || 0), 0);
      const groups = [...new Set(site.coverageHints.flatMap((hint) => hint.responsibleGroups ?? []))];
      const frequencies = [...new Set(site.coverageHints.flatMap((hint) => hint.frequencies ?? []))];
      const hint = [
        `${equipmentCount} equipos en la Base Operativa`,
        ...groups,
        ...frequencies
      ].join(" · ");
      body.append(detailItem("Referencia de equipos", `${hint}. Es una pista; no asigna personal automáticamente.`, { wide: true }));
    }

    appendActivityDrawerActions(body, activity, activityId);
    appendActivityStatusEditor(body, activity, activityId);

    if (activity.seriesId) {
      const seriesItems = appState.appDocument.activities
        .filter((item) => item.seriesId === activity.seriesId)
        .sort((a, b) => compareISODate(a.date, b.date));
      body.append(detailItem(
        "Actividad multidía",
        `${seriesItems.length} tarjetas independientes · ${formatDisplayDate(seriesItems[0].date)} a ${formatDisplayDate(seriesItems.at(-1).date)}`,
        { wide: true }
      ));
    }

    if (activity.history?.length) {
      const list = createElement("ol", "history-list");
      for (const item of [...activity.history].reverse().slice(0, 20)) {
        list.append(createElement("li", "", `${timestampLabel(item.at)} · ${item.detail}`));
      }
      body.append(detailItem("Historial", list, { wide: true }));
    }
    dom.drawerBody.replaceChildren(body);
    openDrawer();
  }

  function renderDayDrawer(date) {
    appState.activeDrawer = { type: "day", date };
    dom.drawerEyebrow.textContent = "Agenda del día";
    dom.drawerTitle.textContent = formatDisplayDate(date, { weekday: "long" });
    const maps = lookupMaps();
    const allItems = calendarActivitiesForDate(date, maps);
    const items = allItems.filter((activity) => matchesActivityFilters(activity, maps));
    const body = createElement("div", "detail-grid day-detail-grid");
    const reorderEnabled = appState.hasEditControl && !hasActiveActivityFilters() && items.length > 1;
    if (!items.length) {
      body.append(createElement(
        "p",
        "",
        allItems.length ? "No hay actividades visibles con los filtros activos." : "No hay actividades programadas."
      ));
    }
    if (items.length > 1 && appState.hasEditControl) {
      body.append(createElement(
        "p",
        "field-note day-reorder-hint",
        reorderEnabled
          ? "Arrastra una tarjeta sobre otra para cambiar el orden; suelta antes o después."
          : "Quita los filtros activos para reordenar todas las tarjetas del día."
      ));
    }
    for (const activity of items) {
      const card = buildActivityCard(activity, maps);
      card.draggable = reorderEnabled;
      body.append(card);
    }
    const dayActions = createElement("div", "detail-actions day-actions");
    const exportButton = createElement("button", "button small ghost", "Descargar imagen del día");
    exportButton.type = "button";
    exportButton.addEventListener("click", () => {
      exportDayImage(date).catch((error) => showToast(error.message, { type: "error" }));
    });
    const add = createElement("button", "button primary", "Nueva actividad en esta fecha");
    add.type = "button";
    add.disabled = !appState.hasEditControl;
    add.addEventListener("click", () => openActivityDialog({ date }));
    dayActions.append(exportButton, add);
    body.append(dayActions);
    dom.drawerBody.replaceChildren(body);
    openDrawer();
  }

  function moveActivityWithinDay(activityId, direction) {
    const activity = appState.appDocument.activities.find((item) => item.id === activityId);
    if (!activity?.date || isQuarantineActivity(activity)) return;
    const items = calendarActivitiesForDate(activity.date);
    const index = items.findIndex((item) => item.id === activityId);
    if (index < 0) return;
    if (["first", "previous"].includes(direction) && index === 0) return;
    if (["last", "next"].includes(direction) && index === items.length - 1) return;
    const payload = { type: "activity", activityIds: [activityId], anchorId: activityId };
    if (direction === "first" || direction === "last") {
      applyActivityReorder(payload, null, direction);
      return;
    }
    const target = direction === "previous" ? items[index - 1] : items[index + 1];
    applyActivityReorder(payload, target.id, direction === "previous" ? "before" : "after");
  }

  function updateActivityStatus(activityId, status, scope) {
    try {
      const count = activityIdsForScope(appState.appDocument, activityId, scope).length;
      mutateWithContract("activity.status", { activityId, status, scope }, `Estado actualizado en ${count} tarjeta${count === 1 ? "" : "s"}`);
    } catch (error) {
      showToast(error.message, { type: "error" });
    }
  }

  function deleteActivity(activityId) {
    if (!appState.hasEditControl) {
      showToast("Este cronograma está disponible únicamente en modo de solo lectura.", { type: "error" });
      return;
    }
    const activity = appState.appDocument.activities.find((item) => item.id === activityId);
    if (!activity) return;
    if (!window.confirm("¿Eliminar esta tarjeta? Las demás fechas de la actividad multidía no se modificarán.")) return;
    mutateWithContract("activity.delete", { activityIds: [activityId] }, "Tarjeta eliminada");
    appState.selectedActivityIds.delete(activityId);
    refreshSelectionUi();
    closeDrawer();
  }

  return {
    closeDrawer,
    detailItem,
    renderActivityDrawer,
    renderDayDrawer,
    markActivityCompleted
  };
}
