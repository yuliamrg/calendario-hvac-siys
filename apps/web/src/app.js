import { WEB_VERSION } from "./ui/web-version.js";
import {
  ACTIVITY_STATUSES,
  HOLIDAY_RULESET_VERSION,
  PLANNING_BUCKETS,
  SERVICE_TYPES,
  SCHEMA_VERSION,
  activityMatchesFilters,
  compareActivityOrder,
  createDefaultDocument,
  isQuarantineActivity,
  normalizeText,
  parseISODate,
  runtimeChannelForLocation,
  safeText,
  sanitizeDocument,
  todayInBogota
} from "@siys-sync/platform/core.js";
import { executeCalendarOperation } from "@siys-sync/platform/calendar-contract.js";
import {
  applyProgrammingImport,
  applyParsedImport
} from "./importer.js";
import {
  createSupabasePersistence,
  shouldMigrateLocalDocument,
  shouldUseSupabaseCloud,
  SupabaseCloudConflictError,
  supabaseCalendarKeyForChannel
} from "./cloud.js";
import {
  createElement,
  option,
  setChildren
} from "./ui/presentation.js";
import { createMutationController } from "./ui/mutation-controller.js";
import { createEditLock } from "./features/edit-lock.js";
import { createBackupRestore } from "./features/backup-restore.js";
import { createExports } from "./features/exports.js";
import { createFilters } from "./features/filters.js";
import { createImportUi } from "./features/import-ui.js";
import { createCloudCalendars } from "./features/cloud-calendars.js";
import { createCloudSession } from "./features/cloud-session.js";
import { createThemePreferences } from "./features/theme-preferences.js";
import { createCardColors } from "./features/card-colors.js";
import { createActivityDialog } from "./features/activity-dialog.js";
import { createActivityDrawer } from "./features/activity-drawer.js";
import { createDateActions } from "./features/date-actions.js";
import { createDragDrop } from "./features/drag-drop.js";
import { createMobileAgenda } from "./features/mobile-agenda.js";
import { createCalendarView } from "./features/calendar-view.js";
import { createBulkSelection } from "./features/bulk-selection.js";
import { createQuarantine } from "./features/quarantine.js";
import { createCatalogPanel } from "./features/catalog-panel.js";
import { createHolidaysSettings } from "./features/holidays-settings.js";
import { dom } from "./ui/dom-refs.js";
import { appState } from "./ui/app-state.js";
import {
  closeAllActionMenus,
  closeDialog,
  closeMobileMonthPicker,
  closeMobileMore,
  openDialog,
  openMobileMonthPicker,
  showFormErrors,
  toggleMobileMore
} from "./ui/dialogs.js";
import { createIndexedDocumentStore } from "./persistence/indexed-document-store.js";
import { createBeforeUnloadGuard, createSaveQueue } from "./persistence/save-queue.js";
import { createJsonPreferences } from "./persistence/json-preferences.js";

const RUNTIME_CHANNEL = runtimeChannelForLocation(location);
const DATABASE_NAME = RUNTIME_CHANNEL === "beta"
  ? "calendario-hvac-siys-beta"
  : "calendario-hvac-siys";
const DATABASE_VERSION = 1;
const DOCUMENT_STORE = "documents";
const GLOBAL_SEARCH_DEBOUNCE_MS = 140;
const STABLE_LOCAL_MIGRATION_KEY = "siys-sync-stable-local-migration:v1";
const SUPABASE_CONFIG = globalThis.__SIYS_SUPABASE_CONFIG__ ?? {
  enabled: false,
  url: "",
  publishableKey: ""
};
// Both published channels use the same Supabase project, while each channel
// keeps an independent logical calendar to prevent beta data from replacing
// the stable calendar.
const CLOUD_MODE = shouldUseSupabaseCloud(RUNTIME_CHANNEL, SUPABASE_CONFIG);
const CLOUD_CALENDAR_KEY = supabaseCalendarKeyForChannel(RUNTIME_CHANNEL);
const localDocumentStore = createIndexedDocumentStore({
  databaseName: DATABASE_NAME,
  databaseVersion: DATABASE_VERSION,
  storeName: DOCUMENT_STORE,
  browserWindow: window
});

appState.appDocument = createDefaultDocument(undefined, undefined, { appVersion: WEB_VERSION });
let mutationController = null;
let cloudMigrationNotice = "";
const UI_PREFERENCES_KEY = `siys-sync-ui:${RUNTIME_CHANNEL}`;
const uiPreferences = createJsonPreferences(localStorage, UI_PREFERENCES_KEY);
const systemThemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
const compactLayoutQuery = window.matchMedia?.("(max-width: 899px)") ?? null;
const saveExitGuard = createBeforeUnloadGuard(window);
const saveQueue = createSaveQueue({
  getSnapshot: () => clone(appState.appDocument),
  persist: (snapshot) => writeStoredDocument(snapshot),
  canSave: () => appState.storageAvailable && appState.hasEditControl,
  onSaving: () => setSaveIndicator("saving", "Guardando…"),
  onSaved: (_state, generation, latestGeneration) => {
    if (generation === latestGeneration) {
      setSaveIndicator("saved", CLOUD_MODE ? "Guardado en Supabase" : "Guardado");
    }
  },
  onError: handleSaveError,
  onStateChange: ({ pending }) => saveExitGuard.update(pending)
});

const {
  applyViewState,
  applyCatalogPreference,
  toggleCatalog,
  themePreference,
  applyThemePreference,
  cycleThemePreference,
  handleThemeSubmit,
  updateNormalizationPreview,
  openNormalizeTextDialog,
  handleNormalizeTextSubmit
} = createThemePreferences({
  uiPreferences,
  systemThemeQuery,
  compactLayoutQuery,
  showToast,
  mutateWithContract
});

const {
  cardColorPreferences,
  resolveActivityColor,
  responsibleChipSwatch,
  valueBadgeSwatch,
  exportLegend,
  refreshCardColorPreference,
  bindCardColorEvents
} = createCardColors({
  uiPreferences,
  showToast,
  renderAll
});

const { waitForCloudAuthentication, bindCloudSessionEvents } = createCloudSession({ showToast });

const {
  tabId,
  editChannel,
  claimEditLock,
  releaseEditLock,
  setEditControl,
  initializeEditLock,
  stopEditLockHeartbeat
} = createEditLock({
  RUNTIME_CHANNEL,
  CLOUD_MODE,
  localDocumentStore,
  readStoredDocument,
  readStoredRecord,
  closeDrawer: (...args) => closeDrawer(...args),
  renderAll,
  renderAccessMode,
  renderSelectionBar: (...args) => renderSelectionBar(...args),
  showToast
});

const {
  renderCloudCalendarSwitcher,
  startCloudCalendarRefresh,
  stopCloudCalendarRefresh,
  bindCloudCalendarEvents
} = createCloudCalendars({
  CLOUD_MODE,
  clone,
  flushSave,
  clearUndo: () => mutationController.clearUndo(),
  closeDrawer: (...args) => closeDrawer(...args),
  setEditControl,
  renderAll,
  renderStorageStatus: (...args) => renderStorageStatus(...args),
  setSaveIndicator,
  showToast
});

const {
  renderFilters,
  openFilterDialog,
  clearAllFilters,
  handleFilterSubmit,
  updateFilter
} = createFilters({
  clone,
  lookupMaps,
  matchesActivityFilters,
  renderAll,
  renderCalendar: (...args) => renderCalendar(...args),
  scheduleSave: (...args) => scheduleSave(...args)
});

const {
  openDayExportDialog,
  handleDayExportSubmit,
  exportCurrentMonthCsv,
  exportQuarantineCsv,
  exportQuarantineImage,
  exportDayImage,
  exportCurrentMonthImage
} = createExports({
  currentMonthParts,
  resolveActivityColor,
  exportLegend,
  lookupMaps,
  matchesActivityFilters,
  calendarActivitiesForDate,
  appendAudit: (...args) => appendAudit(...args),
  scheduleSave: (...args) => scheduleSave(...args),
  showToast
});

const {
  downloadBaseTemplate,
  downloadProgrammingTemplate,
  handleProgrammingFile,
  handleProgrammingImportSubmit,
  handleBaseFile,
  handleImportSubmit
} = createImportUi({
  CLOUD_MODE,
  detailItem: (...args) => detailItem(...args),
  mutateWithImport,
  setSaveIndicator,
  showToast
});

const {
  renderBackupReminder,
  renderStorageStatus,
  requestStoragePersistence,
  createBackup,
  handleRestoreFile,
  handleRestoreSubmit,
  handleMergeJsonFile,
  handleMergeJsonSubmit
} = createBackupRestore({
  CLOUD_MODE,
  RUNTIME_CHANNEL,
  clone,
  appendAudit: (...args) => appendAudit(...args),
  scheduleSave: (...args) => scheduleSave(...args),
  showToast,
  runtimeMode,
  closeDrawer: (...args) => closeDrawer(...args),
  mutateWithContract,
  detailItem: (...args) => detailItem(...args),
  renderCloudCalendarSwitcher
});

const {
  openCalendarSettingsDialog,
  handleCalendarSettingsSubmit,
  renderHolidayDialog,
  handleHolidaySubmit,
  renderHolidayDialogIfOpen
} = createHolidaysSettings({
  currentMonthParts,
  detailItem: (...args) => detailItem(...args),
  mutateWithContract
});

const {
  updateCatalogSemantics,
  renderCatalog,
  clearPlanningBucketDropState,
  handlePlanningBucketDragOver,
  handlePlanningBucketDragLeave,
  handlePlanningBucketDrop,
  populateCatalogClientSelect,
  setCatalogFieldVisibility,
  openCatalogDialog,
  handleCatalogSubmit
} = createCatalogPanel({
  activitySearchText,
  buildActivityCard: (...args) => buildActivityCard(...args),
  lookupMaps,
  matchesActivityFilters,
  mutateWithContract,
  openQuarantineAssignDialog: (...args) => openQuarantineAssignDialog(...args),
  openQuarantineDialog: (...args) => openQuarantineDialog(...args),
  renderResponsiblePicker: (...args) => renderResponsiblePicker(...args),
  showToast,
  valueBadgeSwatch,
  cardColorPreferences
});

const {
  renderQuarantineAssignWarning,
  openQuarantineAssignDialog,
  applyQuarantineAssignment,
  openQuarantineDialog,
  handleQuarantineSubmit,
  handleQuarantineAssignSubmit
} = createQuarantine({
  lookupMaps,
  mutateWithContract,
  renderActivityDrawer: (...args) => renderActivityDrawer(...args)
});

const {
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
} = createBulkSelection({
  closeDrawer: (...args) => closeDrawer(...args),
  mutateWithContract,
  renderCalendar: (...args) => renderCalendar(...args),
  showToast
});

const {
  statusIconElement,
  buildActivityCard,
  renderCalendar,
  changeVisibleMonth
} = createCalendarView({
  compactLayoutQuery,
  resolveActivityColor,
  currentMonthParts,
  lookupMaps,
  matchesActivityFilters,
  scheduleSave: (...args) => scheduleSave(...args),
  renderHolidayDialogIfOpen,
  toggleActivitySelection,
  renderActivityDrawer: (...args) => renderActivityDrawer(...args),
  renderDayDrawer: (...args) => renderDayDrawer(...args),
  openActivityDialog: (...args) => openActivityDialog(...args),
  markActivityCompleted: (...args) => markActivityCompleted(...args),
  handleActivityCardDragOver: (...args) => handleActivityCardDragOver(...args),
  handleActivityCardDragLeave: (...args) => handleActivityCardDragLeave(...args),
  handleActivityCardDrop: (...args) => handleActivityCardDrop(...args),
  clearReorderMarkers: (...args) => clearReorderMarkers(...args),
  clearPlanningBucketDropState,
  handleCalendarDrop: (...args) => handleCalendarDrop(...args),
  bindDayCardReorder: (...args) => bindDayCardReorder(...args),
  selectMobileAgendaDate: (...args) => selectMobileAgendaDate(...args),
  renderMobileAgenda: (...args) => renderMobileAgenda(...args)
});

const {
  selectMobileAgendaDate,
  changeMobileAgendaDay,
  renderMobileAgenda
} = createMobileAgenda({
  buildActivityCard,
  renderCalendar,
  scheduleSave: (...args) => scheduleSave(...args)
});

const {
  clearReorderMarkers,
  handleActivityCardDragOver,
  handleActivityCardDragLeave,
  applyActivityReorder,
  handleActivityCardDrop,
  applyPendingDrop,
  handleCalendarDrop,
  bindDayCardReorder
} = createDragDrop({
  hasActiveActivityFilters,
  mutateWithContract,
  showToast,
  applyQuarantineAssignment,
  clearActivitySelection,
  renderActivityDrawer: (...args) => renderActivityDrawer(...args),
  openActivityDialog: (...args) => openActivityDialog(...args),
  openSeriesRangeDialog: (...args) => openSeriesRangeDialog(...args)
});

const {
  openSeriesRangeDialog,
  openActivityDateActionDialog,
  bindDateActionEvents
} = createDateActions({
  applyPendingDrop,
  clearActivitySelection,
  mutateWithContract,
  renderActivityDrawer: (...args) => renderActivityDrawer(...args),
  showToast
});

const {
  closeDrawer,
  detailItem,
  renderActivityDrawer,
  renderDayDrawer,
  markActivityCompleted
} = createActivityDrawer({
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
  openActivityDialog: (...args) => openActivityDialog(...args),
  openQuarantineAssignDialog,
  openQuarantineDialog,
  refreshSelectionUi,
  showToast,
  statusIconElement
});

const {
  renderResponsiblePicker,
  openActivityDialog,
  bindActivityFormEvents
} = createActivityDialog({
  mutateWithContract,
  openCatalogDialog,
  renderActivityDrawer,
  showToast
});

function clone(value) {
  return structuredClone(value);
}

function currentMonthParts() {
  const [year, month] = appState.appDocument.settings.currentDate.split("-").map(Number);
  return { year, month };
}

function lookupMaps() {
  return {
    clients: new Map(appState.appDocument.catalog.clients.map((item) => [item.id, item])),
    sites: new Map(appState.appDocument.catalog.sites.map((item) => [item.id, item])),
    responsibles: new Map(appState.appDocument.catalog.responsibles.map((item) => [item.id, item]))
  };
}

function setSaveIndicator(state, text) {
  dom.saveIndicator.classList.toggle("saving", state === "saving");
  dom.saveIndicator.classList.toggle("error", state === "error");
  dom.saveIndicatorText.textContent = text;
}

function stableLocalMigrationCompleted() {
  if (RUNTIME_CHANNEL !== "stable") return true;
  try {
    return localStorage.getItem(STABLE_LOCAL_MIGRATION_KEY) === "done";
  } catch {
    return false;
  }
}

function markStableLocalMigrationCompleted() {
  if (RUNTIME_CHANNEL !== "stable") return;
  try {
    localStorage.setItem(STABLE_LOCAL_MIGRATION_KEY, "done");
  } catch {
    // A future load can safely repeat the read-only preflight if storage is unavailable.
  }
}

async function readLegacyStableDocument() {
  if (RUNTIME_CHANNEL !== "stable" || stableLocalMigrationCompleted()) return null;
  let legacyDatabase = null;
  try {
    legacyDatabase = await localDocumentStore.open();
    const stored = await localDocumentStore.readDocument(legacyDatabase, "current");
    return stored ? sanitizeDocument(stored) : null;
  } catch {
    return null;
  } finally {
    legacyDatabase?.close();
  }
}

function readStoredDocument(key) {
  if (CLOUD_MODE) {
    if (key !== "current") return Promise.resolve(null);
    return appState.cloudPersistence.read().then((record) => record?.document ?? null);
  }
  return localDocumentStore.readDocument(appState.database, key);
}

function readStoredRecord(key) {
  if (CLOUD_MODE) return Promise.resolve(null);
  return localDocumentStore.readRecord(appState.database, key);
}

function renderAccessMode() {
  applyViewState();
  dom.accessBanner.hidden = appState.hasEditControl || (!appState.storageAvailable && !CLOUD_MODE);
  dom.takeControlButton.hidden = CLOUD_MODE || appState.hasEditControl || !appState.storageAvailable;
  const guardedIds = [
    "newActivityButton", "importBaseButton", "newCatalogButton", "holidayButton",
    "bulkMoveButton", "bulkStatusButton", "bulkEditButton", "bulkDeleteButton",
    "calendarSettingsButton", "importProgrammingButton", "resetDataButton", "restoreButton", "mergeJsonButton",
    "newQuarantineButton"
  ];
  for (const id of guardedIds) {
    if (dom[id]) dom[id].disabled = !appState.hasEditControl;
  }
}

function writeStoredDocument(documentSnapshot) {
  if (CLOUD_MODE) return appState.cloudPersistence.write(documentSnapshot);
  return localDocumentStore.writeWithRecovery(appState.database, documentSnapshot);
}

function replaceCurrentDocument(documentSnapshot) {
  if (CLOUD_MODE) return appState.cloudPersistence.write(documentSnapshot);
  return localDocumentStore.replaceCurrent(appState.database, documentSnapshot);
}

function clearStoredDocuments() {
  if (CLOUD_MODE) return Promise.resolve();
  if (!appState.database) return Promise.resolve();
  return localDocumentStore.clearDocuments(appState.database);
}

function scheduleSave(options = {}) {
  const completion = saveQueue.scheduleSave(options);
  // Most UI mutations intentionally save in the background. Mark the rejection
  // handled here while returning the original promise to callers such as backups.
  completion.catch((error) => {
    if (options.immediate && !saveQueue.hasPendingChanges()) {
      showToast(`No se pudo confirmar el guardado: ${error.message}`, { type: "error" });
    }
  });
  return completion;
}

function flushSave() {
  return saveQueue.flushSave();
}

async function handleSaveError(error) {
  if (CLOUD_MODE && error instanceof SupabaseCloudConflictError) {
    try {
      const latest = await appState.cloudPersistence.read();
      if (latest?.document) {
        appState.appDocument = sanitizeDocument(latest.document);
        renderAll();
        setSaveIndicator("error", "Se requiere recargar");
        showToast("Otro dispositivo guardó cambios. Se cargó la versión más reciente; revisa antes de editar de nuevo.", {
          type: "error",
          duration: 11000
        });
      }
    } catch (reloadError) {
      showToast(`No se pudo actualizar desde Supabase: ${reloadError.message}`, {
        type: "error",
        duration: 9000
      });
      setSaveIndicator("error", "Se requiere recargar");
    }
    return;
  }

  appState.storageAvailable = false;
  setSaveIndicator("error", CLOUD_MODE ? "Sin conexión con Supabase" : "Sin guardado local");
  showToast(`${CLOUD_MODE ? "No se pudo guardar en Supabase" : "No se pudo guardar en el navegador"}: ${error.message}`, {
    type: "error",
    duration: 9000
  });
}

function appendAudit(action, detail) {
  appState.appDocument.audit ??= [];
  appState.appDocument.audit.push({
    at: new Date().toISOString(),
    action: safeText(action, 80),
    detail: safeText(detail, 500)
  });
  if (appState.appDocument.audit.length > 500) {
    appState.appDocument.audit.splice(0, appState.appDocument.audit.length - 500);
  }
}

function mutateWithContract(operation, payload, detail, { undo = true, toast = detail } = {}) {
  return mutationController.mutateWithContract(operation, payload, detail, { undo, toast });
}

function mutateWithImport(kind, payload, detail, options = {}) {
  return mutationController.mutateWithImport(kind, payload, detail, options);
}

function undoLastMutation() {
  mutationController.undo();
}

function showToast(message, { type = "normal", undo = false, duration = 5000 } = {}) {
  const toast = createElement("div", `toast ${type === "error" ? "error" : ""}`.trim());
  const copy = createElement("span", "", safeText(message, 500));
  toast.append(copy);
  if (undo && mutationController?.hasUndo()) {
    const undoButton = createElement("button", "", "Deshacer");
    undoButton.type = "button";
    undoButton.addEventListener("click", () => {
      undoLastMutation();
      dismissToast(toast);
    });
    toast.append(undoButton);
  }
  dom.toastRegion.append(toast);
  window.setTimeout(() => dismissToast(toast), duration);
}

// Salida del aviso: fundido corto (clase `leaving`) y luego se retira del DOM.
const TOAST_EXIT_MS = 120;
function dismissToast(toast) {
  if (!toast.isConnected || toast.classList.contains("leaving")) return;
  toast.classList.add("leaving");
  window.setTimeout(() => toast.remove(), TOAST_EXIT_MS);
}

function importAdapter(workingDocument, payload, options = {}) {
  const kind = payload?.kind;
  if (kind === "base-operativa") {
    if (!payload.parsed) throw new TypeError("Falta la importación analizada de Base Operativa.");
    return applyParsedImport(
      workingDocument,
      payload.parsed,
      options.now ?? new Date().toISOString()
    );
  }
  if (kind === "programacion") {
    if (!payload.preview) throw new TypeError("Falta la vista previa de programación.");
    return applyProgrammingImport(workingDocument, payload.preview, {
      includeDuplicates: options.includeDuplicates === true,
      now: options.now ?? new Date().toISOString()
    });
  }
  throw new TypeError(`Kind de importación desconocido: ${kind}`);
}

mutationController = createMutationController({
  getDocument: () => appState.appDocument,
  setDocument: (documentSnapshot) => { appState.appDocument = documentSnapshot; },
  canEdit: () => appState.hasEditControl,
  cloneDocument: clone,
  executeOperation: executeCalendarOperation,
  appendAudit,
  schemaVersion: SCHEMA_VERSION,
  holidayRuleSetVersion: HOLIDAY_RULESET_VERSION,
  render: renderAll,
  scheduleSave,
  notify: showToast,
  afterUndo: () => {
    appState.selectedActivityIds.clear();
    appState.activeDrawer = null;
    closeDrawer();
  },
  importAdapter
});

function activitySearchText(activity, maps = lookupMaps()) {
  const client = maps.clients.get(activity.clientId);
  const site = maps.sites.get(activity.siteId);
  const responsibles = activity.responsibleIds.map((id) => maps.responsibles.get(id)?.name ?? "");
  return normalizeText([
    client?.name,
    site?.name,
    site?.shoppingCenter,
    activity.city,
    SERVICE_TYPES[activity.serviceType],
    ACTIVITY_STATUSES[activity.status],
    PLANNING_BUCKETS[activity.planningBucket ?? "calendar"],
    activity.observations,
    ...responsibles
  ].filter(Boolean).join(" "));
}

function matchesActivityFilters(activity, maps, filters = appState.appDocument.settings.filters) {
  return activityMatchesFilters(activity, filters, maps);
}

function runtimeMode() {
  if (CLOUD_MODE) return RUNTIME_CHANNEL === "beta" ? "Supabase · BETA" : "Supabase";
  if (RUNTIME_CHANNEL === "beta") return "GitHub Pages BETA";
  return location.protocol === "https:" && /\.github\.io$/i.test(location.hostname)
    ? "GitHub Pages"
    : location.protocol === "file:"
      ? "archivo local"
      : "servidor local";
}

function applyDesignContract() {
  if (!["beta", "stable", "local"].includes(RUNTIME_CHANNEL)) return;
  // Local keeps its own runtime and IndexedDB, but intentionally inherits the
  // approved beta visual contract until a local-only visual contract exists.
  document.documentElement.dataset.channel = RUNTIME_CHANNEL === "local" ? "beta" : RUNTIME_CHANNEL;
  document.documentElement.dataset.runtimeChannel = RUNTIME_CHANNEL;
  document.querySelector(".segmented[role=\"tablist\"]")?.setAttribute("aria-orientation", "horizontal");
  dom.catalogList.setAttribute("role", "tabpanel");
  dom.catalogList.setAttribute("tabindex", "0");
  for (const tab of [dom.sitesTab, dom.responsiblesTab, dom.quarantineTab]) {
    tab.setAttribute("aria-controls", "catalogList");
  }
  updateCatalogSemantics();
}

function renderCalendarIdentity() {
  const coordinator = appState.appDocument.calendarMeta.coordinator;
  dom.calendarIdentity.textContent = coordinator
    ? `${appState.appDocument.calendarMeta.name} · ${coordinator}`
    : appState.appDocument.calendarMeta.name;
  dom.runtimeModeLabel.textContent = CLOUD_MODE
    ? "Los datos se guardan en la base compartida de Supabase. Descarga copias JSON como respaldo adicional."
    : "Los datos se guardan en este navegador. Descarga una copia para conservarlos.";
}

function renderAll() {
  renderCalendarIdentity();
  renderFilters();
  renderCatalog();
  renderCalendar();
  renderSelectionBar();
  renderBackupReminder();
  renderAccessMode();
  renderCloudCalendarSwitcher();
  if (appState.activeDrawer?.type === "activity") renderActivityDrawer(appState.activeDrawer.id);
  if (appState.activeDrawer?.type === "day") renderDayDrawer(appState.activeDrawer.date);
}

function hasActiveActivityFilters() {
  const filters = appState.appDocument.settings.filters ?? {};
  return Boolean(filters.query?.trim()) || [
    "cities", "clients", "sites", "responsibles", "serviceTypes", "statuses", "planningBuckets"
  ].some((key) => Array.isArray(filters[key]) && filters[key].length) || Boolean(filters.dateFrom || filters.dateTo);
}

function calendarActivitiesForDate(date, maps = lookupMaps()) {
  return appState.appDocument.activities
    .filter((activity) => !isQuarantineActivity(activity) && activity.date === date)
    .sort(compareActivityOrder);
}

function openResetDataDialog() {
  dom.resetDataForm.reset();
  showFormErrors(dom.resetDataErrors, []);
  openDialog("resetDataDialog");
}

async function handleResetDataSubmit(event) {
  event.preventDefault();
  if (!appState.hasEditControl) {
    showFormErrors(dom.resetDataErrors, ["Este cronograma está disponible únicamente en modo de solo lectura."]);
    return;
  }
  if (dom.resetConfirmation.value.trim() !== "REINICIAR") {
    showFormErrors(dom.resetDataErrors, ["Escribe REINICIAR exactamente para confirmar."]);
    return;
  }
  try {
    await createBackup();
    await flushSave();
    await clearStoredDocuments();
    appState.appDocument = createDefaultDocument(undefined, undefined, { appVersion: WEB_VERSION });
    mutationController.clearUndo();
    appState.selectedActivityIds.clear();
    appState.activeDrawer = null;
    if (dom.resetPreferences.checked) {
      uiPreferences.clear();
      applyCatalogPreference();
      applyThemePreference();
      refreshCardColorPreference();
    }
    if (appState.storageAvailable) await replaceCurrentDocument(clone(appState.appDocument));
    editChannel?.postMessage({ type: "data-reset", ownerId: tabId });
    closeDialog("resetDataDialog");
    closeDrawer();
    renderAll();
    setSaveIndicator(
      appState.storageAvailable ? "saved" : "error",
      appState.storageAvailable ? (CLOUD_MODE ? "Guardado en Supabase" : "Guardado") : (CLOUD_MODE ? "Sin conexión con Supabase" : "Sin guardado local")
    );
    showToast("Los datos persistentes se reiniciaron. El respaldo quedó en Descargas.", { duration: 8500 });
  } catch (error) {
    showFormErrors(dom.resetDataErrors, [`No se pudo reiniciar: ${error.message}`]);
  }
}

function initializeStaticOptions() {
  setChildren(
    dom.activityServiceType,
    ...Object.entries(SERVICE_TYPES).map(([value, label]) => option(value, label))
  );
  setChildren(
    dom.activityStatus,
    ...Object.entries(ACTIVITY_STATUSES).map(([value, label]) => option(value, label))
  );
  setChildren(
    dom.bulkStatusValue,
    ...Object.entries(ACTIVITY_STATUSES)
      .filter(([value]) => value !== "to_schedule")
      .map(([value, label]) => option(value, label))
  );
  dom.versionLabel.textContent = `Versión ${WEB_VERSION} · festivos ${HOLIDAY_RULESET_VERSION}`;
  dom.betaBadge.hidden = RUNTIME_CHANNEL !== "beta";
}

function bindCloudEvents() {
  bindCloudSessionEvents();
  bindCloudCalendarEvents();
}

function bindPrimaryActionEvents() {
  dom.newActivityButton.addEventListener("click", () => openActivityDialog({
    date: appState.appDocument.settings.currentDate || todayInBogota()
  }));
  dom.newQuarantineButton.addEventListener("click", () => openActivityDialog({
    planningBucket: "quarantine"
  }));
  dom.importBaseButton.addEventListener("click", () => dom.baseFileInput.click());
  dom.toggleCatalogButton.addEventListener("click", toggleCatalog);
  dom.mobileMoreButton.addEventListener("click", toggleMobileMore);
  dom.mobileMonthButton.addEventListener("click", openMobileMonthPicker);
  dom.closeMobileMonthButton.addEventListener("click", () => closeMobileMonthPicker());
  dom.mobilePreviousMonthButton.addEventListener("click", () => changeVisibleMonth(-1));
  dom.mobileNextMonthButton.addEventListener("click", () => changeVisibleMonth(1));
  dom.mobilePreviousDayButton.addEventListener("click", () => changeMobileAgendaDay(-1));
  dom.mobileNextDayButton.addEventListener("click", () => changeMobileAgendaDay(1));
  dom.mobileTodayButton.addEventListener("click", () => selectMobileAgendaDate(todayInBogota()));
  dom.closeCatalogMobileButton.addEventListener("click", () => {
    document.body.classList.remove("catalog-mobile-open");
    applyCatalogPreference();
    dom.toggleCatalogButton.focus();
  });
  dom.mobileAgendaAddButton.addEventListener("click", () => openActivityDialog({
    date: appState.mobileAgendaDate || appState.appDocument.settings.currentDate || todayInBogota()
  }));
  dom.mobileAgendaExportButton.addEventListener("click", () => {
    exportDayImage(appState.mobileAgendaDate || appState.appDocument.settings.currentDate || todayInBogota())
      .catch((error) => showToast(error.message, { type: "error" }));
  });
  dom.emptyImportButton.addEventListener("click", () => dom.baseFileInput.click());
  dom.backupButton.addEventListener("click", () => { createBackup().catch(() => {}); });
  dom.backupBannerButton.addEventListener("click", () => { createBackup().catch(() => {}); });
  dom.restoreButton.addEventListener("click", () => dom.restoreFileInput.click());
  dom.mergeJsonButton.addEventListener("click", () => dom.mergeJsonFileInput.click());
  dom.exportCsvButton.addEventListener("click", exportCurrentMonthCsv);
  dom.exportQuarantineCsvButton.addEventListener("click", exportQuarantineCsv);
  dom.exportQuarantineImageButton.addEventListener("click", () => {
    exportQuarantineImage().catch((error) => showToast(error.message, { type: "error" }));
  });
  dom.exportDayImageButton.addEventListener("click", openDayExportDialog);
  dom.exportImageButton.addEventListener("click", () => {
    exportCurrentMonthImage().catch((error) => showToast(error.message, { type: "error" }));
  });
  dom.baseTemplateButton.addEventListener("click", downloadBaseTemplate);
  dom.programmingTemplateButton.addEventListener("click", downloadProgrammingTemplate);
  dom.normalizeTextButton.addEventListener("click", openNormalizeTextDialog);
  dom.importProgrammingButton.addEventListener("click", () => dom.programmingFileInput.click());
  dom.holidayButton.addEventListener("click", () => {
    renderHolidayDialog();
    openDialog("holidayDialog");
  });
  dom.helpButton.addEventListener("click", () => openDialog("helpDialog"));
  dom.calendarSettingsButton.addEventListener("click", openCalendarSettingsDialog);
  dom.themeButton.addEventListener("click", cycleThemePreference);
  bindCardColorEvents();
  dom.themeForm.addEventListener("submit", handleThemeSubmit);
  dom.dayExportForm.addEventListener("submit", handleDayExportSubmit);
  dom.normalizeTextForm.addEventListener("submit", handleNormalizeTextSubmit);
  for (const input of [dom.normalizeActivities, dom.normalizeCatalog, dom.normalizeMeta]) {
    input.addEventListener("change", updateNormalizationPreview);
  }
  dom.resetDataButton.addEventListener("click", openResetDataDialog);
  dom.resetDataForm.addEventListener("submit", handleResetDataSubmit);
  dom.dropMoveButton.addEventListener("click", () => applyPendingDrop("move"));
  dom.dropDuplicateButton.addEventListener("click", () => applyPendingDrop("duplicate"));
  dom.dropExtendButton.addEventListener("click", () => applyPendingDrop("extend"));
  bindDateActionEvents();
  dom.quarantineForm.addEventListener("submit", handleQuarantineSubmit);
  dom.quarantineAssignForm.addEventListener("submit", handleQuarantineAssignSubmit);
  dom.quarantineAssignDate.addEventListener("change", renderQuarantineAssignWarning);
  dom.calendarSettingsForm.addEventListener("submit", handleCalendarSettingsSubmit);
  dom.requestPersistenceButton.addEventListener("click", requestStoragePersistence);
  dom.takeControlButton.addEventListener("click", async () => {
    if (!window.confirm("¿Tomar el control de edición? La otra pestaña pasará a solo lectura.")) return;
    try {
      const claimed = await claimEditLock({ force: true });
      if (!claimed) throw new Error("No se pudo reservar la edición.");
      const stored = await readStoredDocument("current");
      if (stored) appState.appDocument = sanitizeDocument(stored);
      setEditControl(true);
      editChannel?.postMessage({ type: "control-taken", ownerId: tabId });
      renderAll();
      showToast("Esta pestaña tomó el control de edición.");
    } catch (error) {
      showToast(error.message, { type: "error" });
    }
  });
}

function bindCalendarAndCatalogEvents() {
  dom.previousMonthButton.addEventListener("click", () => changeVisibleMonth(-1));
  dom.nextMonthButton.addEventListener("click", () => changeVisibleMonth(1));
  dom.todayButton.addEventListener("click", () => {
    appState.appDocument.settings.currentDate = todayInBogota();
    appState.mobileAgendaDate = appState.appDocument.settings.currentDate;
    renderCalendar();
    scheduleSave();
  });
  // Al teclear se espera una pausa corta para no repintar el calendario en cada letra; vaciar el
  // campo, Enter y salir del campo aplican de inmediato.
  let globalSearchTimer = null;
  const applyGlobalSearch = () => {
    window.clearTimeout(globalSearchTimer);
    globalSearchTimer = null;
    const query = dom.globalSearch.value;
    if (query !== (appState.appDocument.settings.filters.query ?? "")) updateFilter("query", query);
  };
  dom.globalSearch.addEventListener("input", () => {
    window.clearTimeout(globalSearchTimer);
    if (dom.globalSearch.value === "") applyGlobalSearch();
    else globalSearchTimer = window.setTimeout(applyGlobalSearch, GLOBAL_SEARCH_DEBOUNCE_MS);
  });
  dom.globalSearch.addEventListener("keydown", (event) => {
    if (event.key === "Enter") applyGlobalSearch();
  });
  dom.globalSearch.addEventListener("blur", applyGlobalSearch);
  dom.filterButton.addEventListener("click", openFilterDialog);
  dom.filterForm.addEventListener("submit", handleFilterSubmit);
  dom.clearFiltersButton.addEventListener("click", () => clearAllFilters());
  dom.clearFiltersDialogButton.addEventListener("click", () => clearAllFilters({ close: true }));
  dom.catalogSearch.addEventListener("input", renderCatalog);
  dom.sitesTab.addEventListener("click", () => {
    appState.catalogTab = "sites";
    renderCatalog();
  });
  dom.responsiblesTab.addEventListener("click", () => {
    appState.catalogTab = "responsibles";
    renderCatalog();
  });
  dom.quarantineTab.addEventListener("click", () => {
    appState.catalogTab = "quarantine";
    renderCatalog();
  });
  dom.catalogList.addEventListener("dragover", handlePlanningBucketDragOver);
  dom.catalogList.addEventListener("dragleave", handlePlanningBucketDragLeave);
  dom.catalogList.addEventListener("drop", handlePlanningBucketDrop);
  dom.newCatalogButton.addEventListener("click", () => openCatalogDialog(appState.catalogTab === "responsibles" ? "responsible" : "client"));
  dom.closeDrawerButton.addEventListener("click", closeDrawer);
  dom.detailDrawer.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDrawer();
  });
  dom.detailDrawer.addEventListener("close", () => {
    if (appState.activeDrawer) closeDrawer();
  });
  dom.mobileMonthDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeMobileMonthPicker();
  });
  dom.clearSelectionButton.addEventListener("click", () => {
    appState.selectedActivityIds.clear();
    renderCalendar();
    renderSelectionBar();
  });
  dom.bulkMoveButton.addEventListener("click", openBulkMoveDialog);
  dom.bulkStatusButton.addEventListener("click", openBulkStatusDialog);
  dom.bulkEditButton.addEventListener("click", openBulkEditDialog);
  dom.bulkDeleteButton.addEventListener("click", deleteSelectedActivities);
  dom.dismissBackupBanner.addEventListener("click", () => {
    appState.appDocument.settings.backupReminderDismissed = todayInBogota();
    renderBackupReminder();
    scheduleSave();
  });
}

function bindDataManagementEvents() {
  dom.catalogType.addEventListener("change", () => {
    setCatalogFieldVisibility(dom.catalogType.value);
    if (dom.catalogType.value === "site") populateCatalogClientSelect();
  });
  dom.catalogForm.addEventListener("submit", handleCatalogSubmit);
  dom.holidayForm.addEventListener("submit", handleHolidaySubmit);
  dom.bulkMoveForm.addEventListener("submit", handleBulkMoveSubmit);
  dom.bulkMoveDate.addEventListener("change", updateBulkMoveWarning);
  dom.bulkStatusForm.addEventListener("submit", handleBulkStatusSubmit);
  dom.bulkEditForm.addEventListener("submit", handleBulkEditSubmit);
  dom.bulkEditField.addEventListener("change", renderBulkEditControls);
  dom.bulkEditMode.addEventListener("change", renderBulkEditControls);
  dom.restoreForm.addEventListener("submit", handleRestoreSubmit);
  dom.mergeJsonForm.addEventListener("submit", handleMergeJsonSubmit);
  dom.programmingImportForm.addEventListener("submit", handleProgrammingImportSubmit);
  dom.importForm.addEventListener("submit", handleImportSubmit);
  dom.baseFileInput.addEventListener("change", handleBaseFile);
  dom.restoreFileInput.addEventListener("change", handleRestoreFile);
  dom.mergeJsonFileInput.addEventListener("change", handleMergeJsonFile);
  dom.programmingFileInput.addEventListener("change", handleProgrammingFile);
}

function bindGlobalInteractionEvents() {
  for (const button of document.querySelectorAll("[data-close-dialog]")) {
    button.addEventListener("click", () => closeDialog(button.dataset.closeDialog));
  }
  for (const button of document.querySelectorAll(".action-menu .menu-action")) {
    button.addEventListener("click", () => {
      if (button.id === "themeButton") return;
      button.closest("details")?.removeAttribute("open");
      closeMobileMore();
    });
  }
  for (const menu of document.querySelectorAll(".action-menu")) {
    menu.addEventListener("toggle", () => {
      if (menu.open) closeAllActionMenus(menu);
    });
  }
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".action-menu, #mobileMoreButton, #advancedActions")) {
      closeAllActionMenus();
      closeMobileMore();
    }
  });
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) {
        const rectangle = dialog.getBoundingClientRect();
        const inside = (
          event.clientX >= rectangle.left &&
          event.clientX <= rectangle.right &&
          event.clientY >= rectangle.top &&
          event.clientY <= rectangle.bottom
        );
        if (!inside) dialog.close();
      }
    });
  }
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeAllActionMenus();
      closeMobileMore();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n" && !document.querySelector("dialog[open]")) {
      event.preventDefault();
      openActivityDialog({ date: appState.appDocument.settings.currentDate });
    }
  });
  systemThemeQuery?.addEventListener("change", () => {
    if (themePreference() === "system") applyThemePreference();
  });
  compactLayoutQuery?.addEventListener("change", () => {
    if (!compactLayoutQuery.matches && dom.mobileMonthDialog.open) {
      closeMobileMonthPicker({ restoreFocus: false });
    }
    document.body.classList.remove("catalog-mobile-open");
    closeMobileMore();
    applyCatalogPreference();
    renderCalendar();
  });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    stopEditLockHeartbeat();
    stopCloudCalendarRefresh();
    releaseEditLock().catch(() => {});
    editChannel?.close();
  });
}

function bindEvents() {
  bindCloudEvents();
  bindPrimaryActionEvents();
  bindCalendarAndCatalogEvents();
  bindActivityFormEvents();
  bindDataManagementEvents();
  bindGlobalInteractionEvents();
}

async function loadInitialDocument() {
  if (CLOUD_MODE) {
    try {
      appState.cloudPersistence = createSupabasePersistence(SUPABASE_CONFIG, {
        calendarKey: CLOUD_CALENDAR_KEY
      });
      const restored = await appState.cloudPersistence.restoreSession();
      if (!restored) await waitForCloudAuthentication();
      const legacyLocalDocument = await readLegacyStableDocument();
      const initial = legacyLocalDocument
        ? { ...legacyLocalDocument }
        : createDefaultDocument(undefined, undefined, { appVersion: WEB_VERSION });
      const current = await appState.cloudPersistence.initialize({ initialDocument: initial });
      let document = current?.document ? sanitizeDocument(current.document) : initial;
      const shouldMigrate = legacyLocalDocument && !current?.initializedFromInitial &&
        shouldMigrateLocalDocument(legacyLocalDocument, document);
      if (shouldMigrate) {
        const migratedDocument = { ...legacyLocalDocument };
        await appState.cloudPersistence.write(migratedDocument);
        document = sanitizeDocument(migratedDocument);
        cloudMigrationNotice = "Se trasladaron los datos locales de la stable anterior a Supabase. La copia local se conservó.";
      } else if (legacyLocalDocument && current?.initializedFromInitial) {
        document = sanitizeDocument(initial);
        cloudMigrationNotice = "Se trasladaron los datos locales de la stable anterior a Supabase. La copia local se conservó.";
      } else if (legacyLocalDocument) {
        cloudMigrationNotice = "Se conservó el cronograma cloud existente; no se sobrescribieron los datos locales de la stable anterior.";
      }
      markStableLocalMigrationCompleted();
      appState.storageAvailable = true;
      return document;
    } catch (error) {
      appState.storageAvailable = false;
      setSaveIndicator("error", "Sin conexión con Supabase");
      showToast(`No se pudo abrir el cronograma cloud: ${error.message}`, {
        type: "error",
        duration: 15000
      });
      throw error;
    }
  }
  try {
    appState.database = await localDocumentStore.open();
    const stored = await readStoredDocument("current");
    if (stored) {
      try {
        return sanitizeDocument(stored);
      } catch (currentError) {
        const recovery = await readStoredDocument("recovery");
        if (recovery) {
          const recovered = sanitizeDocument(recovery);
          await replaceCurrentDocument(recovered);
          showToast("Se recuperó la copia anterior porque el último guardado no era válido.", {
            duration: 9000
          });
          return recovered;
        }
        throw currentError;
      }
    }
    return createDefaultDocument(undefined, undefined, { appVersion: WEB_VERSION });
  } catch (error) {
    appState.storageAvailable = false;
    setSaveIndicator("error", "Sin guardado local");
    showToast(
      `El navegador no permitió abrir el almacenamiento local. Trabaja sólo si vas a descargar un respaldo: ${error.message}`,
      { type: "error", duration: 12000 }
    );
    return createDefaultDocument(undefined, undefined, { appVersion: WEB_VERSION });
  }
}

async function initialize() {
  initializeStaticOptions();
  applyDesignContract();
  bindEvents();
  applyCatalogPreference();
  applyThemePreference();
  appState.appDocument = await loadInitialDocument();
  if (CLOUD_MODE && appState.storageAvailable) {
    const canEdit = appState.cloudPersistence?.canEdit() ?? false;
    setEditControl(canEdit, canEdit ? "" : "Tu cuenta tiene acceso de solo lectura a este cronograma.");
  } else if (appState.storageAvailable) {
    await initializeEditLock();
  } else {
    setEditControl(true);
  }
  try {
    parseISODate(appState.appDocument.settings.currentDate);
  } catch {
    appState.appDocument.settings.currentDate = todayInBogota();
  }
  renderAll();
  await renderStorageStatus();
  startCloudCalendarRefresh();
  if (appState.storageAvailable) setSaveIndicator("saved", CLOUD_MODE ? "Guardado en Supabase" : "Guardado");
  if (cloudMigrationNotice) {
    showToast(cloudMigrationNotice, { duration: 10000 });
    cloudMigrationNotice = "";
  }
  document.body.dataset.ready = "true";
  window.dispatchEvent(new CustomEvent("calendario-hvac-ready"));
}

initialize().catch((error) => {
  setSaveIndicator("error", "Error al iniciar");
  showToast(`La aplicación no pudo iniciar: ${error.message}`, { type: "error", duration: 15000 });
  console.error(error);
});
