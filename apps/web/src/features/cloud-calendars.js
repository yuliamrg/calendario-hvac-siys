import {
  createDefaultDocument,
  safeText,
  sanitizeDocument
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { option, setChildren } from "../ui/presentation.js";
import { WEB_VERSION } from "../ui/web-version.js";

const CLOUD_CALENDAR_REFRESH_MS = 30000;

// Selector y refresco periódico de cronogramas cloud. El temporizador, la
// petición en curso y el indicador de cambio viven en la clausura; app.js aporta
// el modo cloud y las acciones transversales (guardado, render, control de edición).
export function createCloudCalendars({
  CLOUD_MODE,
  clone,
  flushSave,
  clearUndo,
  closeDrawer,
  setEditControl,
  renderAll,
  renderStorageStatus,
  setSaveIndicator,
  showToast
}) {
  let cloudCalendarRefreshTimer = null;
  let cloudCalendarRefreshInFlight = null;
  let cloudCalendarSwitching = false;

  function cloudCalendarLabel(calendar) {
    const name = safeText(calendar.name || "Cronograma HVAC", 160);
    const coordinator = safeText(calendar.coordinator || "", 160);
    const userId = appState.cloudPersistence?.getUser()?.id;
    const isOwner = calendar.created_by === userId;
    const owner = isOwner
      ? "Mi cronograma"
      : calendar.ownerName
        ? `Solo lectura · ${safeText(calendar.ownerName, 160)}`
        : "Solo lectura";
    return [name, coordinator, owner].filter(Boolean).join(" · ");
  }

  function renderCloudCalendarSwitcher() {
    if (!dom.cloudCalendarSwitcher || !dom.cloudCalendarSelect) return;
    if (!CLOUD_MODE || !appState.cloudPersistence) {
      dom.cloudCalendarSwitcher.hidden = true;
      return;
    }
    const calendars = appState.cloudPersistence.getCalendars();
    const current = appState.cloudPersistence.getCalendar();
    setChildren(
      dom.cloudCalendarSelect,
      ...calendars.map((calendar) => option(calendar.id, cloudCalendarLabel(calendar)))
    );
    dom.cloudCalendarSelect.value = current?.id ?? "";
    dom.cloudCalendarSelect.disabled = calendars.length < 2 || cloudCalendarSwitching;
    if (dom.refreshCloudCalendarsButton) {
      dom.refreshCloudCalendarsButton.disabled = Boolean(cloudCalendarRefreshInFlight) || cloudCalendarSwitching;
      dom.refreshCloudCalendarsButton.setAttribute("aria-busy", String(Boolean(cloudCalendarRefreshInFlight)));
      dom.refreshCloudCalendarsButton.textContent = cloudCalendarRefreshInFlight ? "…" : "↻";
    }
    dom.cloudCalendarSwitcher.hidden = false;
  }

  async function refreshCloudCalendars({ notify = false } = {}) {
    if (!CLOUD_MODE || !appState.cloudPersistence || cloudCalendarSwitching) return appState.cloudPersistence?.getCalendars() ?? [];
    if (cloudCalendarRefreshInFlight) return cloudCalendarRefreshInFlight;
    cloudCalendarRefreshInFlight = (async () => {
      try {
        const calendars = await appState.cloudPersistence.loadCalendars();
        renderCloudCalendarSwitcher();
        if (notify) showToast(`${calendars.length} cronogramas disponibles en este canal.`);
        return calendars;
      } catch (error) {
        if (notify) {
          showToast(`No se pudo actualizar la lista de cronogramas: ${error.message}`, {
            type: "error",
            duration: 9000
          });
        }
        return appState.cloudPersistence.getCalendars();
      } finally {
        cloudCalendarRefreshInFlight = null;
        renderCloudCalendarSwitcher();
      }
    })();
    renderCloudCalendarSwitcher();
    return cloudCalendarRefreshInFlight;
  }

  function startCloudCalendarRefresh() {
    if (!CLOUD_MODE || !appState.cloudPersistence) return;
    if (cloudCalendarRefreshTimer) clearInterval(cloudCalendarRefreshTimer);
    cloudCalendarRefreshTimer = window.setInterval(() => {
      if (!document.hidden && !cloudCalendarSwitching) refreshCloudCalendars().catch(() => {});
    }, CLOUD_CALENDAR_REFRESH_MS);
  }

  async function handleCloudCalendarChange(event) {
    if (!appState.cloudPersistence || !event.target.value) return;
    const previousCalendarId = appState.cloudPersistence.getCalendar()?.id ?? "";
    const previousDocument = clone(appState.appDocument);
    const nextCalendarId = event.target.value;
    if (!nextCalendarId || nextCalendarId === previousCalendarId) return;
    cloudCalendarSwitching = true;
    renderCloudCalendarSwitcher();
    event.target.disabled = true;
    try {
      await flushSave();
      await appState.cloudPersistence.selectCalendar(nextCalendarId);
      const current = await appState.cloudPersistence.read();
      appState.appDocument = current?.document ? sanitizeDocument(current.document) : createDefaultDocument(undefined, undefined, { appVersion: WEB_VERSION });
      appState.selectedActivityIds.clear();
      clearUndo();
      appState.activeDrawer = null;
      closeDrawer();
      appState.storageAvailable = true;
      const canEdit = appState.cloudPersistence.canEdit();
      setEditControl(
        canEdit,
        canEdit
          ? ""
          : `Este cronograma pertenece a ${appState.cloudPersistence.getCalendar()?.ownerName || "otro usuario"} y está disponible en solo lectura.`
      );
      renderAll();
      await renderStorageStatus();
      setSaveIndicator("saved", "Guardado en Supabase");
      showToast(canEdit ? "Se abrió tu cronograma." : "Se abrió el cronograma en modo de solo lectura.");
    } catch (error) {
      if (previousCalendarId && appState.cloudPersistence.getCalendar()?.id !== previousCalendarId) {
        try {
          await appState.cloudPersistence.selectCalendar(previousCalendarId);
          await appState.cloudPersistence.read();
        } catch {
          // Keep the original application document and report the switch error.
        }
      }
      appState.appDocument = previousDocument;
      event.target.value = previousCalendarId;
      showToast(`No se pudo abrir el cronograma: ${error.message}`, { type: "error", duration: 9000 });
    } finally {
      cloudCalendarSwitching = false;
      renderCloudCalendarSwitcher();
    }
  }

  function stopCloudCalendarRefresh() {
    if (cloudCalendarRefreshTimer) clearInterval(cloudCalendarRefreshTimer);
  }

  function bindCloudCalendarEvents() {
    dom.cloudCalendarSelect?.addEventListener("change", (event) => {
      handleCloudCalendarChange(event).catch((error) => showToast(error.message, { type: "error" }));
    });
    dom.refreshCloudCalendarsButton?.addEventListener("click", () => {
      refreshCloudCalendars({ notify: true }).catch((error) => showToast(error.message, { type: "error" }));
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshCloudCalendars().catch(() => {});
    });
    window.addEventListener("focus", () => refreshCloudCalendars().catch(() => {}));
  }

  return {
    renderCloudCalendarSwitcher,
    startCloudCalendarRefresh,
    stopCloudCalendarRefresh,
    bindCloudCalendarEvents
  };
}
