import {
  ACTIVITY_STATUSES,
  PLANNING_BUCKETS,
  RESPONSIBLE_TYPES,
  SERVICE_TYPES,
  todayInBogota
} from "@siys-sync/platform/core.js";
import {
  PROGRAMMING_COLUMNS,
  buildImportPreview,
  parseBaseWorkbook,
  parseProgrammingWorkbook
} from "../importer.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import {
  closeDialog,
  downloadBlob,
  openDialog,
  sha256Hex,
  showFormErrors
} from "../ui/dialogs.js";
import { ensureXlsx } from "../ui/xlsx-loader.js";
import { createElement } from "../ui/presentation.js";

// Plantillas Excel e importación de programación y de Base Operativa con sus
// vistas previas. Las importaciones pendientes viven en la clausura; app.js
// aporta el modo cloud, el indicador de guardado y la mutación de importación.
export function createImportUi({
  CLOUD_MODE,
  detailItem,
  mutateWithImport,
  setSaveIndicator,
  showToast
}) {
  let pendingImport = null;
  let pendingProgrammingImport = null;

  // SheetJS se evalúa la primera vez que se necesita; si no carga se avisa y la
  // acción se cancela (el siguiente intento vuelve a probar).
  async function loadXlsxForTemplate() {
    try {
      return await ensureXlsx();
    } catch (error) {
      showToast(`No se pudo generar la plantilla: ${error.message}.`, { type: "error", duration: 9000 });
      return null;
    }
  }

  async function downloadBaseTemplate() {
    const XLSX = await loadXlsxForTemplate();
    if (!XLSX) return;
    const workbook = XLSX.utils.book_new();
    const sheets = {
      dm_ciudad: [["id", "Zona", "Ciudad"]],
      dm_clientes: [["id", "Nombre"]],
      dm_sede: [["id", "Cliente", "Zona", "Ciudad", "Centro comercial", "Nombre", "Dirección", "Ingresos", "Requiere App"]],
      dm_directorio_siys: [["Nombre", "Empresa", "Tipo", "Ciudad base", "Grupo", "Cobertura", "Alturas", "Cursos"]],
      dm_equipo_cronograma: [[
        "_id", "subsidiary._id", "subsidiary.name", "responsable ejecucion", "Frecuencia",
        "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
      ]]
    };
    const instructions = [
      ["Plantilla de Base Operativa HVAC SI&S"],
      ["Diligencia las hojas con datos operativos; no agregues cédulas, teléfonos, correos ni fotografías."],
      ["Las hojas obligatorias son dm_ciudad, dm_clientes, dm_sede y dm_directorio_siys."],
      ["dm_equipo_cronograma es opcional y contiene sólo pistas agregadas de equipos y frecuencias."],
      ["Conserva los nombres exactos de las hojas y de las columnas; no cambies los encabezados."],
      ["Usa identificadores estables y evita duplicar el mismo id o la misma combinación de identidad."],
      ["dm_sede.Cliente debe coincidir exactamente con dm_clientes.Nombre; Ciudad debe coincidir con dm_ciudad.Ciudad."],
      ["dm_sede requiere id, Cliente, Zona, Ciudad, Centro comercial y Nombre. Dirección e Ingresos son opcionales."],
      ["Requiere App acepta: Necesita App, No necesita App o vacío si está pendiente de confirmar."],
      ["dm_directorio_siys requiere Nombre, Empresa, Tipo, Ciudad base y Grupo. Tipo sólo puede ser Nómina o Contratista."],
      ["Cobertura es opcional: escribe ciudades separadas por coma; se usa para ordenar responsables por zona del grupo."],
      ["Alturas y Cursos son opcionales; registra únicamente requisitos operativos, sin documentos personales."],
      ["La aplicación muestra una vista previa y no elimina registros ausentes de una actualización."],
      ["Esta plantilla está vacía: no reemplaza una copia vigente de la Base Operativa ni contiene datos actuales."]
    ];
    for (const [name, rows] of Object.entries(sheets)) {
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      sheet["!cols"] = rows[0].map((header) => ({ wch: Math.max(14, Math.min(32, String(header).length + 4)) }));
      XLSX.utils.book_append_sheet(workbook, sheet, name);
    }
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(instructions), "Instrucciones");
    const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    downloadBlob(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "plantilla_base_operativa_HVAC_SIYS.xlsx");
    showToast("Plantilla de Base Operativa descargada.");
  }

  async function downloadProgrammingTemplate() {
    const XLSX = await loadXlsxForTemplate();
    if (!XLSX) return;
    const workbook = XLSX.utils.book_new();
    const example = [
      PROGRAMMING_COLUMNS,
      [
        todayInBogota(), todayInBogota(), PLANNING_BUCKETS.calendar, "Ejemplo Cliente", "Ejemplo Sede", "Pereira",
        "Responsable Uno; Responsable Dos", SERVICE_TYPES.preventive,
        ACTIVITY_STATUSES.scheduled, "Fila de ejemplo: reemplazar o eliminar", "No"
      ]
    ];
    const catalogRows = [
      ["Tipo", "Cliente", "Sede", "Ciudad", "Responsable", "Clasificación"],
      ...appState.appDocument.catalog.sites.map((site) => {
        const client = appState.appDocument.catalog.clients.find((item) => item.id === site.clientId);
        return ["Sede", client?.name ?? "", site.name, site.city ?? "", "", ""];
      }),
      ...appState.appDocument.catalog.responsibles.map((responsible) => [
        "Responsable", "", "", responsible.baseCity ?? "", responsible.name,
        RESPONSIBLE_TYPES[responsible.responsibleType] ?? responsible.responsibleType
      ])
    ];
    const instructions = [
      ["Plantilla de programación HVAC SI&S"],
      ["Una fila crea una actividad; un rango crea tarjetas independientes enlazadas."],
      ["Los nombres de cliente, sede y responsables deben coincidir exactamente con Catalogos."],
      ["Separe varios responsables con punto y coma (;)."],
      [`Bandeja: ${Object.values(PLANNING_BUCKETS).join(" | ")}. Si se omite, se interpreta como Calendario.`],
      [`TipoServicio: ${Object.values(SERVICE_TYPES).join(" | ")}`],
      [`Estado: ${Object.values(ACTIVITY_STATUSES).join(" | ")}`],
      ["Las filas Pendiente deben venir sin fechas y con estado Por programar."],
      ["Las filas Calendario deben tener fecha y no pueden usar Por programar."],
      ["Cliente y Sede pueden quedar vacíos solamente para Administrativo."],
      ["IncluirNoLaborables acepta Sí/No. Por defecto domingos y festivos se omiten."],
      ["La importación no crea registros faltantes del catálogo."]
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(example), "Programacion");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(catalogRows), "Catalogos");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(instructions), "Instrucciones");
    const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    downloadBlob(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "plantilla_programacion_SIYS-Sync.xlsx");
    showToast("Plantilla Excel descargada.");
  }

  function renderProgrammingImportPreview(preview, file) {
    dom.programmingImportSummary.textContent = `${file.name} · ${(file.size / 1024).toFixed(1)} KB`;
    const stats = [
      [preview.counts.valid, "Filas válidas"],
      [preview.counts.errors, "Filas con error"],
      [preview.counts.duplicates, "Duplicadas"],
      [preview.counts.omitted, "Fechas no laborables omitidas"]
    ];
    dom.programmingImportStats.replaceChildren(...stats.map(([count, label]) => {
      const element = createElement("div", "import-stat");
      element.append(createElement("strong", "", String(count)), createElement("span", "", label));
      return element;
    }));
    const messages = [
      ...preview.warnings.map((item) => item.message),
      ...preview.rows.flatMap((row) => [
        ...row.errors.map((message) => `Fila ${row.rowNumber}: ${message}`),
        ...row.warnings.map((message) => `Fila ${row.rowNumber}: ${message}`)
      ])
    ];
    dom.programmingImportWarnings.hidden = messages.length === 0;
    dom.programmingImportWarnings.replaceChildren(...messages.map((message) => createElement("p", "", message)));
    showFormErrors(dom.programmingImportErrors, preview.structuralErrors);
    dom.includeDuplicatesLabel.hidden = preview.counts.duplicates === 0;
    dom.includeProgrammingDuplicates.checked = false;
    dom.applyProgrammingImportButton.disabled = preview.structuralErrors.length > 0 || preview.counts.valid === 0;
  }

  async function handleProgrammingFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const XLSX = await ensureXlsx();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", raw: true, cellDates: true });
      const preview = parseProgrammingWorkbook(workbook, appState.appDocument);
      pendingProgrammingImport = preview;
      renderProgrammingImportPreview(preview, file);
      openDialog("programmingImportDialog");
    } catch (error) {
      showToast(`No se pudo analizar la programación: ${error.message}`, { type: "error", duration: 9000 });
    }
  }

  function handleProgrammingImportSubmit(event) {
    event.preventDefault();
    if (!pendingProgrammingImport) return;
    try {
      const includeDuplicates = dom.includeProgrammingDuplicates.checked;
      const count = pendingProgrammingImport.rows.filter((row) =>
        !row.errors.length && (includeDuplicates || !row.duplicate)
      ).length;
      mutateWithImport(
        "programacion",
        { preview: pendingProgrammingImport },
        `${count} filas de programación importadas`,
        { includeDuplicates, auditAction: "programming_imported" }
      );
      pendingProgrammingImport = null;
      closeDialog("programmingImportDialog");
    } catch (error) {
      showFormErrors(dom.programmingImportErrors, [error.message]);
    }
  }

  function renderImportPreview(preview, parsed, file) {
    const fileSummary = createElement("div");
    fileSummary.append(createElement("strong", "", file.name));
    fileSummary.append(createElement("p", "field-note", `${(file.size / 1024).toFixed(1)} KB · sólo lectura · ${parsed.fileMetadata?.sha256 ? `SHA-256 ${parsed.fileMetadata.sha256.slice(0, 12)}…` : "hash no disponible"}`));
    dom.importFileSummary.replaceChildren(fileSummary);

    const entityNames = {
      cities: "Ciudades",
      clients: "Clientes",
      sites: "Sedes",
      responsibles: "Responsables"
    };
    const statFragment = document.createDocumentFragment();
    let totalNew = 0;
    let totalUpdated = 0;
    let totalUnchanged = 0;
    let totalMissing = 0;
    for (const key of Object.keys(entityNames)) {
      const diff = preview.diffs?.[key] ?? {};
      totalNew += diff.newItems?.length ?? 0;
      totalUpdated += diff.updated?.length ?? 0;
      totalUnchanged += diff.unchanged?.length ?? 0;
      totalMissing += diff.missing?.length ?? 0;
    }
    const stats = [
      [totalNew, "Nuevos"],
      [totalUpdated, "Actualizados"],
      [totalUnchanged, "Sin cambios"],
      [totalMissing, "Ausentes (no se borran)"]
    ];
    for (const [value, label] of stats) {
      const stat = createElement("div", "import-stat");
      stat.append(createElement("strong", "", String(value)));
      stat.append(createElement("span", "", label));
      statFragment.append(stat);
    }
    dom.importStatGrid.replaceChildren(statFragment);

    const warnings = parsed.warnings ?? preview.warnings ?? [];
    if (warnings.length) {
      const list = createElement("ul");
      for (const warning of warnings) {
        list.append(createElement("li", "", typeof warning === "string" ? warning : warning.message));
      }
      dom.importWarnings.replaceChildren(list);
      dom.importWarnings.hidden = false;
    } else {
      dom.importWarnings.hidden = true;
      dom.importWarnings.replaceChildren();
    }

    const details = createElement("div", "detail-grid");
    for (const [key, label] of Object.entries(entityNames)) {
      const diff = preview.diffs?.[key] ?? {};
      details.append(detailItem(label, [
        `${diff.newItems?.length ?? 0} nuevos`,
        `${diff.updated?.length ?? 0} actualizados`,
        `${diff.unchanged?.length ?? 0} sin cambios`,
        `${diff.missing?.length ?? 0} ausentes`
      ].join(" · ")));
    }
    if (parsed.equipmentHints?.length) {
      details.append(detailItem(
        "Pistas de equipos",
        `${preview.equipmentHints?.exact ?? 0} coincidencias exactas de ${parsed.equipmentHints.length} subsidiarias. No se asignará ninguna persona automáticamente.`
      ));
    }
    dom.importDetails.replaceChildren(details);
  }

  async function handleBaseFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      showToast("Selecciona un archivo Excel .xlsx o .xls.", { type: "error" });
      return;
    }
    try {
      setSaveIndicator("saving", "Leyendo Excel…");
      const arrayBuffer = await file.arrayBuffer();
      const hash = await sha256Hex(arrayBuffer.slice(0));
      const XLSX = await ensureXlsx();
      const workbook = XLSX.read(arrayBuffer, {
        type: "array",
        raw: false,
        cellDates: false,
        cellFormula: false,
        dense: false
      });
      const metadata = {
        fileName: file.name,
        fileSize: file.size,
        lastModified: file.lastModified ? new Date(file.lastModified).toISOString() : null,
        sha256: hash,
        importedAt: new Date().toISOString()
      };
      const parsed = parseBaseWorkbook(workbook, metadata);
      const preview = buildImportPreview(appState.appDocument, parsed);
      pendingImport = { parsed, preview };
      renderImportPreview(preview, parsed, file);
      setSaveIndicator("saved", "Guardado");
      openDialog("importDialog");
    } catch (error) {
      setSaveIndicator(
        appState.storageAvailable ? "saved" : "error",
        appState.storageAvailable ? (CLOUD_MODE ? "Guardado en Supabase" : "Guardado") : (CLOUD_MODE ? "Sin conexión con Supabase" : "Sin guardado local")
      );
      showToast(`No se pudo importar el Excel: ${error.message}`, { type: "error", duration: 9000 });
    }
  }

  function handleImportSubmit(event) {
    event.preventDefault();
    if (!pendingImport) return;
    try {
      mutateWithImport(
        "base-operativa",
        { parsed: pendingImport.parsed },
        "Base Operativa importada",
        { auditAction: "base_imported" }
      );
      pendingImport = null;
      closeDialog("importDialog");
    } catch (error) {
      showToast(`La importación no se aplicó: ${error.message}`, { type: "error" });
    }
  }

  return {
    downloadBaseTemplate,
    downloadProgrammingTemplate,
    handleProgrammingFile,
    handleProgrammingImportSubmit,
    handleBaseFile,
    handleImportSubmit
  };
}
