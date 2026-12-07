import { createDefaultDocument, sanitizeDocument } from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { WEB_VERSION } from "../ui/web-version.js";

const EDIT_LOCK_KEY = "edit-lock";
const EDIT_LOCK_HEARTBEAT_MS = 5000;
const EDIT_LOCK_STALE_MS = 15000;

// Bloqueo de edición entre pestañas: reserva en el almacén local, latido,
// canal de difusión y estado de control. El temporizador y el identificador de
// pestaña viven en la clausura; app.js aporta el almacén y las acciones de render.
export function createEditLock({
  RUNTIME_CHANNEL,
  CLOUD_MODE,
  localDocumentStore,
  readStoredDocument,
  readStoredRecord,
  closeDrawer,
  renderAll,
  renderAccessMode,
  renderSelectionBar,
  showToast
}) {
  let editLockTimer = null;
  const tabId = crypto.randomUUID();
  const editChannel = "BroadcastChannel" in window
    ? new BroadcastChannel(`calendario-hvac-siys-edit-lock-${RUNTIME_CHANNEL}`)
    : null;

  function claimEditLock({ force = false } = {}) {
    return localDocumentStore.claimLock(appState.database, {
      key: EDIT_LOCK_KEY,
      ownerId: tabId,
      staleAfterMs: EDIT_LOCK_STALE_MS,
      force
    });
  }

  async function releaseEditLock() {
    if (!appState.database || !appState.hasEditControl) return;
    await localDocumentStore.releaseLock(appState.database, {
      key: EDIT_LOCK_KEY,
      ownerId: tabId
    });
  }

  function setEditControl(value, message = "") {
    appState.hasEditControl = Boolean(value);
    if (!appState.hasEditControl) {
      appState.selectedActivityIds.clear();
      dom.accessBannerText.textContent = message || "Otra pestaña está editando este cronograma.";
    }
    renderAccessMode();
    renderSelectionBar();
  }

  async function heartbeatEditLock() {
    if (!appState.database || !appState.storageAvailable) return;
    if (appState.hasEditControl) {
      const claimed = await claimEditLock();
      if (!claimed) setEditControl(false, "Otra pestaña tomó el control de edición.");
      return;
    }
    const current = await readStoredRecord(EDIT_LOCK_KEY);
    const age = current?.heartbeatAt ? Date.now() - new Date(current.heartbeatAt).getTime() : Infinity;
    if (!current || age > EDIT_LOCK_STALE_MS) {
      const claimed = await claimEditLock();
      if (claimed) {
        setEditControl(true);
        showToast("Esta pestaña recuperó el control de edición.");
      }
    }
  }

  async function initializeEditLock() {
    if (CLOUD_MODE || !appState.database || !appState.storageAvailable) return;
    setEditControl(await claimEditLock());
    editLockTimer = window.setInterval(() => {
      heartbeatEditLock().catch(() => {});
    }, EDIT_LOCK_HEARTBEAT_MS);
    editChannel?.addEventListener("message", (event) => {
      if (event.data?.type === "control-taken" && event.data.ownerId !== tabId) {
        setEditControl(false, "Otra pestaña tomó el control de edición.");
      }
      if (event.data?.type === "data-reset" && event.data.ownerId !== tabId) {
        readStoredDocument("current")
          .then((stored) => {
            appState.appDocument = stored ? sanitizeDocument(stored) : createDefaultDocument(undefined, undefined, { appVersion: WEB_VERSION });
            appState.selectedActivityIds.clear();
            appState.activeDrawer = null;
            closeDrawer();
            renderAll();
            showToast("Los datos fueron reiniciados desde otra pestaña.", { duration: 8000 });
          })
          .catch(() => {});
      }
    });
  }

  function stopEditLockHeartbeat() {
    if (editLockTimer) clearInterval(editLockTimer);
  }

  return {
    tabId,
    editChannel,
    claimEditLock,
    releaseEditLock,
    setEditControl,
    initializeEditLock,
    stopEditLockHeartbeat
  };
}
