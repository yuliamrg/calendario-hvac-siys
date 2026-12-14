import {
  createBackupEnvelope,
  mergeBackupDocument,
  normalizeKey,
  parseBackup,
  todayInBogota
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import {
  closeDialog,
  downloadBlob,
  openDialog,
  timestampForFile
} from "../ui/dialogs.js";
import { createElement, timestampLabel } from "../ui/presentation.js";
import { WEB_VERSION } from "../ui/web-version.js";

// Copias de seguridad: descarga, recordatorio, restauración y combinación de
// respaldos JSON, y estado del almacenamiento. pendingRestore y pendingMerge
// viven en la clausura; app.js aporta el canal, el guardado y la auditoría.
export function createBackupRestore({
  CLOUD_MODE,
  RUNTIME_CHANNEL,
  clone,
  appendAudit,
  scheduleSave,
  showToast,
  runtimeMode,
  closeDrawer,
  mutateWithContract,
  detailItem,
  renderCloudCalendarSwitcher
}) {
  let pendingRestore = null;
  let pendingMerge = null;

  function renderBackupReminder() {
    const hasData = appState.appDocument.activities.length > 0;
    if (!hasData) {
      dom.backupBanner.hidden = true;
      return;
    }
    const lastBackup = appState.appDocument.settings.lastBackupAt
      ? new Date(appState.appDocument.settings.lastBackupAt)
      : null;
    const ageDays = lastBackup ? (Date.now() - lastBackup.getTime()) / 86400000 : Infinity;
    const threshold = Number(appState.appDocument.settings.backupReminderDays) || 7;
    dom.backupBanner.hidden = ageDays < threshold || appState.appDocument.settings.backupReminderDismissed === todayInBogota();
    dom.backupBannerText.textContent = lastBackup
      ? `El último respaldo fue el ${timestampLabel(lastBackup.toISOString())}.`
      : "Aún no has descargado un respaldo de tus actividades.";
  }

  async function renderStorageStatus() {
    if (CLOUD_MODE) {
      const user = appState.cloudPersistence?.getUser();
      const role = appState.cloudPersistence?.canEdit() ? " · edición propia" : " · solo lectura";
      dom.storageStatusTitle.textContent = "Datos guardados en Supabase";
      dom.storageStatusText.textContent = user?.email
        ? `Base compartida · ${user.email}${role}`
        : `Base compartida · sesión autenticada${role}`;
      dom.requestPersistenceButton.hidden = true;
      dom.cloudChangePasswordButton.hidden = false;
      dom.cloudSignOutButton.hidden = false;
      renderCloudCalendarSwitcher();
      return;
    }
    dom.storageStatusTitle.textContent = "Datos guardados solamente en este navegador";
    if (!navigator.storage) {
      dom.storageStatusText.textContent = "Guardado en este navegador · Descarga copias periódicas para proteger tus datos.";
      dom.requestPersistenceButton.hidden = true;
      return;
    }
    try {
      const [persisted, estimate] = await Promise.all([
        navigator.storage.persisted?.() ?? false,
        navigator.storage.estimate?.() ?? {}
      ]);
      const used = Number(estimate.usage) || 0;
      const quota = Number(estimate.quota) || 0;
      const usageLabel = quota
        ? ` Uso aproximado: ${(used / 1024 / 1024).toFixed(1)} MB de ${(quota / 1024 / 1024).toFixed(0)} MB.`
        : "";
      dom.storageStatusText.textContent = persisted
        ? `Guardado en este navegador · Protección activa.${usageLabel}`
        : `Guardado en este navegador · Puede borrarse al limpiar datos o por falta de espacio.${usageLabel}`;
      dom.requestPersistenceButton.hidden = Boolean(persisted) || typeof navigator.storage.persist !== "function";
    } catch {
      dom.storageStatusText.textContent = "Guardado en este navegador · No fue posible comprobar la protección.";
      dom.requestPersistenceButton.hidden = true;
    }
  }

  async function requestStoragePersistence() {
    try {
      const granted = await navigator.storage.persist();
      await renderStorageStatus();
      showToast(granted
        ? "El navegador concedió protección al almacenamiento."
        : "El navegador no concedió protección. Usa respaldos JSON frecuentes.");
    } catch (error) {
      showToast(`No se pudo solicitar protección: ${error.message}`, { type: "error" });
    }
  }

  async function createBackup() {
    appState.appDocument.settings.lastBackupAt = new Date().toISOString();
    appendAudit("backup_created", "Respaldo JSON descargado");
    renderBackupReminder();
    const backupSnapshot = clone(appState.appDocument);
    let persistenceFailed = false;
    try {
      await scheduleSave({ immediate: true });
    } catch {
      // The manual backup remains a recovery path; the save queue keeps its failure state.
      persistenceFailed = true;
    }
    const fileIdentity = normalizeKey(backupSnapshot.calendarMeta.coordinator || backupSnapshot.calendarMeta.name) || "cronograma";
    const envelope = createBackupEnvelope(backupSnapshot, {
      exportedAt: backupSnapshot.settings.lastBackupAt,
      origin: `${runtimeMode()} · ${location.origin}`,
      channel: RUNTIME_CHANNEL,
      exporterVersion: WEB_VERSION
    });
    downloadBlob(
      JSON.stringify(envelope, null, 2),
      "application/json;charset=utf-8",
      `${timestampForFile()}_respaldo-cronograma_${fileIdentity}.json`
    );
    showToast(
      persistenceFailed
        ? "No se pudo confirmar el guardado; se descargó una copia de recuperación."
        : "Copia del cronograma descargada.",
      persistenceFailed ? { type: "error", duration: 9000 } : {}
    );
  }

  async function handleRestoreFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      showToast("El respaldo supera el límite de 25 MB.", { type: "error" });
      return;
    }
    try {
      const raw = JSON.parse(await file.text());
      const parsed = parseBackup(raw);
      const restored = parsed.document;
      pendingRestore = restored;
      const summary = createElement("div", "detail-grid");
      summary.append(detailItem("Archivo", file.name));
      summary.append(detailItem("Cronograma", restored.calendarMeta.name));
      summary.append(detailItem("Coordinador", restored.calendarMeta.coordinator || "Sin registrar"));
      summary.append(detailItem("Revisión", String(restored.calendarMeta.revision)));
      summary.append(detailItem("Formato", parsed.envelope ? "Respaldo versionado" : "Respaldo heredado"));
      if (parsed.exportedAt) summary.append(detailItem("Exportado", timestampLabel(parsed.exportedAt)));
      summary.append(detailItem("Actividades", String(restored.activities.length)));
      summary.append(detailItem("Clientes y sedes", `${restored.catalog.clients.length} clientes · ${restored.catalog.sites.length} sedes`));
      summary.append(detailItem("Responsables", String(restored.catalog.responsibles.length)));
      dom.restoreSummary.replaceChildren(summary);
      const difference = restored.calendarMeta.revision - appState.appDocument.calendarMeta.revision;
      dom.restoreWarning.textContent = difference < 0
        ? `Advertencia: el respaldo es ${Math.abs(difference)} revisión(es) más antiguo que el cronograma actual. La restauración reemplazará los datos.`
        : difference === 0
          ? "Advertencia: el respaldo tiene la misma revisión que el cronograma actual. La restauración reemplazará los datos."
          : `El respaldo contiene ${difference} revisión(es) más nuevas. La restauración reemplazará los datos actuales.`;
      openDialog("restoreDialog");
    } catch (error) {
      showToast(`No se pudo leer el respaldo: ${error.message}`, { type: "error", duration: 8000 });
    }
  }

  function handleRestoreSubmit(event) {
    event.preventDefault();
    if (!pendingRestore) return;
    if (!appState.hasEditControl) {
      showToast("Esta pestaña está en modo de solo lectura.", { type: "error" });
      return;
    }
    mutateWithContract("backup.restore", { document: pendingRestore }, "restauración del respaldo", {
      toast: "Respaldo restaurado correctamente."
    });
    pendingRestore = null;
    appState.selectedActivityIds.clear();
    closeDrawer();
    scheduleSave({ immediate: true });
    closeDialog("restoreDialog");
  }

  function renderMergeJsonPreview(parsed, result, file) {
    const summary = createElement("div", "detail-grid");
    summary.append(detailItem("Archivo", file.name));
    summary.append(detailItem("Origen", parsed.channel || parsed.origin || "Desconocido"));
    summary.append(detailItem("Cronograma importado", parsed.document.calendarMeta.name));
    summary.append(detailItem("Revisión importada", String(parsed.document.calendarMeta.revision)));
    dom.mergeJsonSummary.replaceChildren(summary);

    const stats = [
      [result.counts.added, "Nuevos"],
      [result.counts.updated, "Actualizados"],
      [result.counts.skipped, "Sin cambios"],
      [result.counts.conflicts, "Conflictos"]
    ];
    dom.mergeJsonStats.replaceChildren(...stats.map(([value, label]) => {
      const stat = createElement("div", "import-stat");
      stat.append(createElement("strong", "", String(value)), createElement("span", "", label));
      return stat;
    }));

    const messages = [...result.warnings];
    if (parsed.channel && parsed.channel !== RUNTIME_CHANNEL) {
      messages.unshift(`El respaldo proviene del canal ${parsed.channel} y se añadirá al canal ${RUNTIME_CHANNEL}.`);
    }
    dom.mergeJsonWarnings.hidden = messages.length === 0;
    dom.mergeJsonWarnings.replaceChildren(...messages.map((message) => createElement("p", "", message)));
    dom.applyMergeJsonButton.disabled = result.counts.added + result.counts.updated === 0;
  }

  async function handleMergeJsonFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      showToast("El archivo supera el límite de 25 MB.", { type: "error" });
      return;
    }
    try {
      const parsed = parseBackup(JSON.parse(await file.text()));
      const result = mergeBackupDocument(appState.appDocument, parsed.document);
      pendingMerge = { parsed, result };
      renderMergeJsonPreview(parsed, result, file);
      openDialog("mergeJsonDialog");
    } catch (error) {
      pendingMerge = null;
      showToast(`No se pudo preparar la combinación: ${error.message}`, { type: "error", duration: 9000 });
    }
  }

  function handleMergeJsonSubmit(event) {
    event.preventDefault();
    if (!pendingMerge) return;
    const { parsed, result } = pendingMerge;
    try {
      mutateWithContract("backup.merge", { document: parsed.document }, `${result.counts.added} registros añadidos y ${result.counts.updated} actualizados desde JSON`);
      pendingMerge = null;
      closeDialog("mergeJsonDialog");
    } catch (error) {
      showToast(`La combinación no se aplicó: ${error.message}`, { type: "error" });
    }
  }

  return {
    renderBackupReminder,
    renderStorageStatus,
    requestStoragePersistence,
    createBackup,
    handleRestoreFile,
    handleRestoreSubmit,
    handleMergeJsonFile,
    handleMergeJsonSubmit
  };
}
