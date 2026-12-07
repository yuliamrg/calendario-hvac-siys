import { isNonWorkingDate, isQuarantineActivity } from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog } from "../ui/dialogs.js";
import { formatDisplayDate } from "../ui/presentation.js";

// Arrastrar y soltar en el calendario: asignar fecha a catálogo y Pendiente,
// reordenar tarjetas del mismo día y el diálogo Mover/Duplicar/Ampliar. El drop
// pendiente vive en appState.pendingDrop porque la acción de fecha táctil
// (date-actions) lo comparte. app.js aporta el diálogo de actividad y de serie.
export function createDragDrop({
  hasActiveActivityFilters,
  mutateWithContract,
  showToast,
  applyQuarantineAssignment,
  clearActivitySelection,
  renderActivityDrawer,
  openActivityDialog,
  openSeriesRangeDialog
}) {
  function bindDayCardReorder(cardContainer, date, activitiesByDate) {
    const canReorderPayload = (payload) => {
      const itemsForDate = activitiesByDate.get(date) ?? [];
      const anchor = payload?.type === "activity"
        ? appState.appDocument.activities.find((activity) => activity.id === payload.anchorId)
        : null;
      if (!anchor || hasActiveActivityFilters() || isQuarantineActivity(anchor) || anchor.date !== date) {
        return false;
      }
      return !payload.activityIds.some(
        (id) => id !== anchor.id && !itemsForDate.some((activity) => activity.id === id)
      );
    };
    cardContainer.addEventListener("dragover", (event) => {
      if (!canReorderPayload(appState.dragContext)) return;
      event.preventDefault();
      event.stopPropagation();
      clearReorderMarkers();
      const bounds = event.currentTarget.getBoundingClientRect();
      const position = event.clientY <= bounds.top + bounds.height / 2 ? "first" : "last";
      event.currentTarget.classList.add(position === "first" ? "reorder-first" : "reorder-last");
      event.currentTarget.dataset.reorderPosition = position;
      event.dataTransfer.dropEffect = "move";
    });
    cardContainer.addEventListener("drop", (event) => {
      const payload = appState.dragContext;
      if (!canReorderPayload(payload)) return;
      event.preventDefault();
      event.stopPropagation();
      const position = event.currentTarget.dataset.reorderPosition || "last";
      appState.dragContext = null;
      applyActivityReorder(payload, null, position);
    });
  }

  function handleCalendarDrop(event, date, holidayMap) {
    event.preventDefault();
    if (!appState.hasEditControl) return;
    event.currentTarget.classList.remove("drag-over");
    let payload = appState.dragContext;
    if (!payload) {
      try {
        payload = JSON.parse(event.dataTransfer.getData("application/x-calendario-hvac"));
      } catch {
        return;
      }
    }
    appState.dragContext = null;
    if (payload.type === "client") {
      openActivityDialog({ date, clientId: payload.clientId });
      return;
    }
    if (payload.type === "site") {
      const site = appState.appDocument.catalog.sites.find((item) => item.id === payload.siteId);
      openActivityDialog({ date, clientId: site?.clientId, siteId: payload.siteId });
      return;
    }
    if (payload.type === "activity") {
      const anchor = appState.appDocument.activities.find((item) => item.id === payload.anchorId);
      if (!anchor) return;
      if (isQuarantineActivity(anchor)) {
        if (payload.activityIds.length !== 1) {
          showToast("Las tarjetas Pendiente se asignan una por una.", { type: "error" });
          return;
        }
        try {
          applyQuarantineAssignment(anchor.id, date);
        } catch (error) {
          showToast(error.message, { type: "error" });
        }
        return;
      }
      if (anchor.date === date) return;
      appState.pendingDrop = { ...payload, date, holidayMap };
      dom.dropActionSummary.textContent = payload.activityIds.length > 1
        ? `${payload.activityIds.length} tarjetas seleccionadas. Se conservará la distancia entre sus fechas.`
        : `Actividad del ${formatDisplayDate(anchor.date)} hacia el ${formatDisplayDate(date)}.`;
      dom.dropExtendButton.hidden = payload.activityIds.length !== 1;
      openDialog("dropActionDialog");
    }
  }

  function clearReorderMarkers() {
    document.querySelectorAll(".reorder-before, .reorder-after, .reorder-first, .reorder-last").forEach((element) => {
      element.classList.remove("reorder-before", "reorder-after", "reorder-first", "reorder-last");
      delete element.dataset.reorderPosition;
    });
  }

  function sameDayReorderPayload(payload, targetActivity) {
    if (!payload || payload.type !== "activity" || !payload.activityIds?.length || hasActiveActivityFilters()) return false;
    if (payload.activityIds.includes(targetActivity.id)) return false;
    const selected = payload.activityIds
      .map((id) => appState.appDocument.activities.find((activity) => activity.id === id))
      .filter(Boolean);
    return selected.length === payload.activityIds.length && selected.every((activity) => (
      !isQuarantineActivity(activity) && activity.date && activity.date === targetActivity.date
    ));
  }

  function reorderPositionFromPointer(event, target) {
    const rectangle = target.getBoundingClientRect();
    return event.clientY <= rectangle.top + rectangle.height / 2 ? "before" : "after";
  }

  function handleActivityCardDragOver(event, targetActivity) {
    if (!sameDayReorderPayload(appState.dragContext, targetActivity)) return;
    event.preventDefault();
    event.stopPropagation();
    const position = reorderPositionFromPointer(event, event.currentTarget);
    clearReorderMarkers();
    event.currentTarget.classList.add(position === "before" ? "reorder-before" : "reorder-after");
    event.currentTarget.dataset.reorderPosition = position;
    event.dataTransfer.dropEffect = "move";
  }

  function handleActivityCardDragLeave(event) {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    event.currentTarget.classList.remove("reorder-before", "reorder-after");
    delete event.currentTarget.dataset.reorderPosition;
  }

  function applyActivityReorder(payload, targetId, position) {
    if (!payload?.activityIds?.length) return;
    const target = targetId ? appState.appDocument.activities.find((activity) => activity.id === targetId) : null;
    const anchor = appState.appDocument.activities.find((activity) => activity.id === payload.anchorId);
    const targetDate = target?.date ?? anchor?.date;
    if (!targetDate) return;
    try {
      const outcome = mutateWithContract("activity.reorder", {
        activityIds: payload.activityIds,
        targetId,
        targetDate,
        position
      }, `${payload.activityIds.length} tarjeta${payload.activityIds.length === 1 ? "" : "s"} reordenada${payload.activityIds.length === 1 ? "" : "s"}`);
      if (outcome.changed) clearActivitySelection();
    } catch (error) {
      showToast(error.message, { type: "error" });
    } finally {
      clearReorderMarkers();
    }
  }

  function handleActivityCardDrop(event, targetActivity) {
    if (!sameDayReorderPayload(appState.dragContext, targetActivity)) return;
    event.preventDefault();
    event.stopPropagation();
    const payload = appState.dragContext;
    const position = event.currentTarget.dataset.reorderPosition || reorderPositionFromPointer(event, event.currentTarget);
    appState.dragContext = null;
    applyActivityReorder(payload, targetActivity.id, position);
  }

  function applyPendingDrop(action) {
    if (!appState.pendingDrop) return;
    const payload = appState.pendingDrop;
    appState.pendingDrop = null;
    closeDialog("dropActionDialog");
    try {
      if (action === "move") {
        const label = payload.activityIds.length > 1
          ? `${payload.activityIds.length} tarjetas movidas`
          : "Actividad movida";
        const outcome = mutateWithContract("activity.move", {
          activityIds: payload.activityIds,
          targetDate: payload.date,
          anchorId: payload.anchorId,
          mode: "preserve",
          allowNonWorking: true
        }, label);
        if (outcome.changed) clearActivitySelection();
      } else if (action === "duplicate") {
        const outcome = mutateWithContract("activity.duplicate", {
          activityIds: payload.activityIds,
          targetDate: payload.date,
          anchorId: payload.anchorId,
          allowNonWorking: true
        }, `${payload.activityIds.length} tarjeta(s) duplicada(s)`);
        clearActivitySelection();
        if (outcome.result.activityIds[0]) renderActivityDrawer(outcome.result.activityIds[0]);
      } else if (action === "extend") {
        if (payload.activityIds.length !== 1) throw new TypeError("Sólo se puede ampliar una tarjeta a la vez.");
        openSeriesRangeDialog(payload.activityIds[0], { fromDate: payload.date });
        return;
      }
      if (isNonWorkingDate(payload.date, payload.holidayMap)) {
        showToast("La fecha elegida es domingo o festivo. La programación se conservó por decisión manual.", {
          duration: 7500
        });
      }
    } catch (error) {
      showToast(error.message, { type: "error" });
    }
  }

  return {
    clearReorderMarkers,
    handleActivityCardDragOver,
    handleActivityCardDragLeave,
    applyActivityReorder,
    handleActivityCardDrop,
    applyPendingDrop,
    handleCalendarDrop,
    bindDayCardReorder
  };
}
