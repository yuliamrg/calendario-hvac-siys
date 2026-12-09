import { executeCalendarOperation } from "@siys-sync/platform/calendar-contract.js";
import {
  buildQuarantineCsv,
  dayOfWeek,
  holidayMapForYears,
  isQuarantineActivity,
  monthGridDates,
  normalizeKey,
  parseISODate,
  safeText,
  todayInBogota
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import {
  closeAllActionMenus,
  closeDialog,
  closeMobileMore,
  downloadBlob,
  openDialog,
  showFormErrors
} from "../ui/dialogs.js";
import {
  buildExportActivityRow,
  layoutExportActivityRow
} from "../ui/export-layout.js";
import {
  formatDisplayDate,
  formatMonthTitle,
  timestampLabel
} from "../ui/presentation.js";
import {
  cardColorExportColors,
  cardColorLegendSwatchColors,
  cardColorListAccent,
  cardColorSplitSwatches
} from "../ui/card-colors.js";

// Exportaciones: CSV mensual y de pendientes, e imágenes PNG por canvas (mes,
// día y pendientes). No guarda estado propio; app.js aporta el mes visible, los
// filtros activos, la auditoría y el guardado.
export function createExports({
  currentMonthParts,
  resolveActivityColor,
  exportLegend,
  lookupMaps,
  matchesActivityFilters,
  calendarActivitiesForDate,
  appendAudit,
  scheduleSave,
  showToast
}) {
  function openDayExportDialog() {
    closeAllActionMenus();
    closeMobileMore();
    dom.dayExportDate.value = appState.mobileAgendaDate || appState.appDocument.settings.currentDate || todayInBogota();
    showFormErrors(dom.dayExportErrors, []);
    openDialog("dayExportDialog");
    window.requestAnimationFrame(() => dom.dayExportDate.focus());
  }

  function handleDayExportSubmit(event) {
    event.preventDefault();
    const date = dom.dayExportDate.value;
    try {
      parseISODate(date);
    } catch {
      showFormErrors(dom.dayExportErrors, ["Selecciona una fecha válida."]);
      dom.dayExportDate.focus();
      return;
    }
    closeDialog("dayExportDialog");
    exportDayImage(date).catch((error) => showToast(error.message, { type: "error" }));
  }

  function exportCurrentMonthCsv() {
    const { year, month } = currentMonthParts();
    const csv = executeCalendarOperation(appState.appDocument, {
      operation: "calendar.export-csv",
      payload: { year, month }
    }).result.content;
    const fileMonth = `${year}-${String(month).padStart(2, "0")}`;
    const identity = normalizeKey(appState.appDocument.calendarMeta.name) || "cronograma";
    downloadBlob(csv, "text/csv;charset=utf-8", `${fileMonth}_programacion_${identity}.csv`);
    appendAudit("csv_exported", `Mes exportado: ${fileMonth}`);
    scheduleSave();
    showToast(`Listado de ${formatMonthTitle(year, month)} descargado.`);
  }

  function exportQuarantineCsv() {
    const csv = buildQuarantineCsv(appState.appDocument);
    const identity = normalizeKey(appState.appDocument.calendarMeta.name) || "cronograma";
    downloadBlob(csv, "text/csv;charset=utf-8", `pendientes_${identity}.csv`);
    appendAudit("quarantine_csv_exported", "Listado de pendientes descargado");
    scheduleSave();
    showToast("Listado de pendientes descargado.");
  }

  function drawExportLines(context, lines, x, y, {
    font,
    color,
    lineHeight,
    bold = false
  }) {
    context.font = `${bold ? "700 " : ""}${font}`;
    context.fillStyle = color;
    lines.forEach((line, index) => context.fillText(line, x, y + index * lineHeight));
  }

  function activityListExportRows(activities, maps, measureContext, logicalWidth, accentFor) {
    const textWidth = logicalWidth - 56;
    return activities.map((activity) => {
      const client = maps.clients.get(activity.clientId);
      const site = maps.sites.get(activity.siteId);
      const row = buildExportActivityRow(activity, {
        client,
        site,
        responsibles: maps.responsibles
      });
      const laidOut = layoutExportActivityRow(row, measureContext, {
        maxWidth: textWidth,
        minHeight: 122,
        topPadding: 18
      });
      return {
        ...laidOut,
        ...accentFor(activity, laidOut)
      };
    });
  }

  async function exportActivityListImage({
    title,
    subtitle,
    activities,
    fileName,
    emptyMessage,
    auditAction,
    auditDetail,
    successMessage,
    pending = false
  }) {
    const darkExport = document.documentElement.dataset.theme === "dark";
    const palette = darkExport
      ? { page: "#111111", header: "#2b5a22", headerText: "#ffffff", text: "#f2f2f2", secondary: "#b4b4b4", row: "#202020", grid: "#444444" }
      : { page: "#f5f7f3", header: "#4f7d32", headerText: "#ffffff", text: "#1e2a21", secondary: "#566057", row: "#ffffff", grid: "#cfd8cf" };
    const maps = lookupMaps();
    const logicalWidth = 1320;
    const headerHeight = 176;
    const measureCanvas = document.createElement("canvas");
    const measureContext = measureCanvas.getContext("2d");
    // Las filas de Pendiente con el aspecto de siempre llevan la franja ámbar de
    // "pendiente" (no el color del tipo), así que ahí no hay leyenda de color.
    const colorLegend = exportLegend(activities, maps);
    const showColorLegend = !(pending && colorLegend.legacy);
    const legendLines = showColorLegend ? layoutColorLegend(measureContext, colorLegend, 28, logicalWidth - 28) : [];
    const legendHeight = showColorLegend ? 82 + legendLines.length * LEGEND_LINE_HEIGHT : 72;
    const pendingAccent = darkExport ? "#ffbf8c" : "#b85f2d";
    const rows = activityListExportRows(
      activities,
      maps,
      measureContext,
      logicalWidth,
      (activity) => {
        if (!showColorLegend) return { accent: pendingAccent, accentB: null };
        const color = resolveActivityColor(activity, maps);
        const [first, second] = cardColorSplitSwatches(color).length > 1
          ? cardColorSplitSwatches(color).map((id) => cardColorExportColors({ variant: null, swatches: [id] }, darkExport).accent)
          : [cardColorListAccent(color, darkExport), null];
        return { accent: first, accentB: second };
      }
    );
    const rowsHeight = rows.reduce((sum, row) => sum + row.height, 0);
    const logicalHeight = headerHeight + rowsHeight + legendHeight;
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = logicalWidth * scale;
    canvas.height = logicalHeight * scale;
    const context = canvas.getContext("2d");
    context.scale(scale, scale);
    context.fillStyle = palette.page;
    context.fillRect(0, 0, logicalWidth, logicalHeight);
    context.fillStyle = palette.header;
    context.fillRect(0, 0, logicalWidth, headerHeight);
    canvasText(context, title, 32, 48, 850, { font: "30px Arial", color: palette.headerText, bold: true });
    canvasText(context, subtitle, 32, 82, 980, { font: "18px Arial", color: palette.headerText });
    canvasText(context, `${activities.length} actividad${activities.length === 1 ? "" : "es"}`, 1050, 52, 230, { font: "24px Arial", color: palette.headerText, bold: true });
    canvasText(context, `Generado ${timestampLabel(new Date().toISOString())}`, 32, 132, 1220, { font: "15px Arial", color: palette.headerText });
    if (!rows.length) {
      canvasText(context, emptyMessage, 36, headerHeight + 48, logicalWidth - 72, { font: "20px Arial", color: palette.text });
    }
    let y = headerHeight;
    rows.forEach((row) => {
      const { height: rowHeight } = row;
      context.fillStyle = palette.row;
      context.fillRect(0, y, logicalWidth, rowHeight);
      context.strokeStyle = palette.grid;
      context.strokeRect(0, y, logicalWidth, rowHeight);
      context.fillStyle = row.accent;
      context.fillRect(0, y, 8, row.accentB ? Math.ceil(rowHeight / 2) : rowHeight);
      if (row.accentB) {
        context.fillStyle = row.accentB;
        context.fillRect(0, y + Math.ceil(rowHeight / 2), 8, Math.floor(rowHeight / 2));
      }
      let baseline = y + 25;
      drawExportLines(context, row.lines.title, 28, baseline, { font: "17px Arial", color: palette.text, bold: true, lineHeight: 21 });
      baseline += row.lines.title.length * 21;
      drawExportLines(context, row.lines.location, 28, baseline, { font: "14px Arial", color: palette.secondary, lineHeight: 19 });
      baseline += row.lines.location.length * 19;
      drawExportLines(context, row.lines.responsible, 28, baseline, { font: "14px Arial", color: palette.secondary, lineHeight: 19 });
      baseline += row.lines.responsible.length * 19;
      drawExportLines(context, row.lines.status, 28, baseline, { font: "12px Arial", color: palette.secondary, lineHeight: 17 });
      y += rowHeight;
    });
    const legendY = headerHeight + rowsHeight;
    context.fillStyle = darkExport ? "#1b1b1b" : "#e8eee5";
    context.fillRect(0, legendY, logicalWidth, legendHeight);
    canvasText(context, pending
      ? "Convención: las tarjetas están sin fecha; los técnicos se muestran con nombre completo."
      : "Los técnicos se muestran con nombre completo y las actividades respetan los filtros activos.", 28, legendY + 29, logicalWidth - 56, { font: "14px Arial", color: palette.text });
    canvasText(context, "Servicios: MP · MC · EM · DG · GA · AD   |   Estados: ○ Programada · ● Confirmada · ▶ En ejecución · ✓ Terminada · ! No ejecutada · × Cancelada", 28, legendY + 54, logicalWidth - 56, { font: "13px Arial", color: palette.secondary });
    if (showColorLegend) {
      drawColorLegend(context, colorLegend, legendLines, 28, legendY + 82, palette, (entry) => ({
        ...cardColorLegendSwatchColors(entry.color, darkExport),
        accent: cardColorListAccent(entry.color, darkExport)
      }));
    }
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error("El navegador no generó la imagen.")), "image/png")
    );
    downloadBlob(blob, "image/png", fileName);
    appendAudit(auditAction, auditDetail);
    scheduleSave();
    showToast(successMessage);
  }

  async function exportQuarantineImage() {
    const maps = lookupMaps();
    const pending = appState.appDocument.activities
      .filter((activity) => isQuarantineActivity(activity) && matchesActivityFilters(activity, maps))
      .sort((a, b) => (a.updatedAt ?? "").localeCompare(b.updatedAt ?? "") || a.id.localeCompare(b.id));
    const identity = normalizeKey(appState.appDocument.calendarMeta.name) || "cronograma";
    await exportActivityListImage({
      title: "Pendientes de programación",
      subtitle: appState.appDocument.calendarMeta.coordinator || "Sin coordinador registrado",
      activities: pending,
      fileName: `pendientes_${identity}.png`,
      emptyMessage: "No hay pendientes visibles con los filtros actuales.",
      auditAction: "quarantine_png_exported",
      auditDetail: `${pending.length} pendiente(s) exportado(s)`,
      successMessage: "Imagen de pendientes descargada.",
      pending: true
    });
  }

  async function exportDayImage(date) {
    const maps = lookupMaps();
    const activities = calendarActivitiesForDate(date, maps)
      .filter((activity) => matchesActivityFilters(activity, maps));
    const identity = normalizeKey(appState.appDocument.calendarMeta.name) || "cronograma";
    await exportActivityListImage({
      title: "Actividades del día",
      subtitle: `${formatDisplayDate(date, { weekday: "long" })} · ${appState.appDocument.calendarMeta.coordinator || "Sin coordinador registrado"}`,
      activities,
      fileName: `${date}_actividades_${identity}.png`,
      emptyMessage: "No hay actividades visibles con los filtros actuales.",
      auditAction: "day_png_exported",
      auditDetail: `${activities.length} actividad(es) exportada(s) del ${date}`,
      successMessage: "Imagen del día descargada."
    });
  }

  // Fondo de la tarjeta: con dos colores se parte en diagonal (como el equipo mixto).
  function fillExportCard(context, x, y, width, height, bg, bgB) {
    context.fillStyle = bg;
    context.fillRect(x, y, width, height);
    if (!bgB) return;
    const tilt = height * 0.09;
    const middle = x + width / 2;
    context.fillStyle = bgB;
    context.beginPath();
    context.moveTo(middle + tilt, y);
    context.lineTo(x + width, y);
    context.lineTo(x + width, y + height);
    context.lineTo(middle - tilt, y + height);
    context.closePath();
    context.fill();
  }

  const LEGEND_LINE_HEIGHT = 24;

  // Reparte las muestras de la leyenda de color en las líneas que hagan falta (la
  // primera empieza tras el título; las demás, en el margen). Nunca se trunca.
  function layoutColorLegend(context, legend, x, maxRight) {
    context.font = "700 13px Arial";
    const titleWidth = context.measureText(`${legend.title}:`).width;
    context.font = "12px Arial";
    const lines = [[]];
    let cursor = x + titleWidth + 14;
    for (const entry of legend.entries) {
      const label = safeText(entry.label, 40);
      const width = 28 + context.measureText(label).width + 18;
      if (cursor + width > maxRight && lines.at(-1).length) {
        lines.push([]);
        cursor = x;
      }
      lines.at(-1).push({ entry, label, x: cursor });
      cursor += width;
    }
    return lines;
  }

  function drawColorLegend(context, legend, lines, x, y, palette, colorsFor) {
    canvasText(context, `${legend.title}:`, x, y, 900, { font: "13px Arial", color: palette.text, bold: true });
    lines.forEach((line, index) => {
      const baseline = y + index * LEGEND_LINE_HEIGHT;
      for (const item of line) {
        const colors = colorsFor(item.entry);
        fillExportCard(context, item.x, baseline - 11, 22, 14, colors.bg, colors.bgB);
        context.strokeStyle = palette.grid;
        context.strokeRect(item.x, baseline - 11, 22, 14);
        context.fillStyle = colors.accent;
        context.fillRect(item.x, baseline - 11, 5, 14);
        canvasText(context, item.label, item.x + 28, baseline, 600, { font: "12px Arial", color: palette.text });
      }
    });
  }

  function canvasText(context, text, x, y, maxWidth, { font = "24px Arial", color = "#1e2a21", bold = false } = {}) {
    context.font = `${bold ? "700 " : ""}${font}`;
    context.fillStyle = color;
    const value = safeText(text, 500);
    if (context.measureText(value).width <= maxWidth) {
      context.fillText(value, x, y);
      return value;
    }
    let shortened = value;
    while (shortened.length > 1 && context.measureText(`${shortened}…`).width > maxWidth) {
      shortened = shortened.slice(0, -1);
    }
    context.fillText(`${shortened}…`, x, y);
    return shortened;
  }

  async function exportCurrentMonthImage() {
    const { year, month } = currentMonthParts();
    const darkExport = document.documentElement.dataset.theme === "dark";
    const palette = darkExport
      ? {
          page: "#111111", header: "#2b5a22", headerText: "#ffffff", headerSubtle: "#e6f3dc",
          meta: "#b4b4b4", weekday: "#244c1d", day: "#1b1b1b", nonWorking: "#262626",
          outside: "#131313", grid: "#444444", text: "#f2f2f2", secondary: "#b4b4b4", holiday: "#ffc766"
        }
      : {
          page: "#f5f7f3", header: "#4f7d32", headerText: "#ffffff", headerSubtle: "#eaf2e6",
          meta: "#465148", weekday: "#e4ebe0", day: "#ffffff", nonWorking: "#fff0e7",
          outside: "#eef1ed", grid: "#cfd8cf", text: "#1e2a21", secondary: "#566057", holiday: "#9a4e1e"
        };
    const dates = monthGridDates(year, month);
    const maps = lookupMaps();
    const filtered = appState.appDocument.activities.filter((activity) =>
      dates.includes(activity.date) && matchesActivityFilters(activity, maps)
    );
    const byDate = new Map();
    for (const activity of filtered) {
      const list = byDate.get(activity.date) ?? [];
      list.push(activity);
      byDate.set(activity.date, list);
    }
    const exportRows = new Map(filtered.map((activity) => [
      activity.id,
      buildExportActivityRow(activity, {
        client: maps.clients.get(activity.clientId),
        site: maps.sites.get(activity.siteId),
        responsibles: maps.responsibles
      })
    ]));
    const weekHeights = Array.from({ length: 6 }, (_, week) => {
      const maxCards = Math.max(...dates.slice(week * 7, week * 7 + 7).map((date) => byDate.get(date)?.length ?? 0));
      return Math.max(160, 68 + maxCards * 66);
    });
    const logicalWidth = 1680;
    const headerHeight = 180;
    const weekdayHeight = 48;
    const legend = exportLegend(filtered, maps);
    const legendLines = layoutColorLegend(document.createElement("canvas").getContext("2d"), legend, 24, logicalWidth - 24);
    const legendHeight = 132 + legendLines.length * LEGEND_LINE_HEIGHT;
    const logicalHeight = headerHeight + weekdayHeight + weekHeights.reduce((sum, value) => sum + value, 0) + legendHeight;
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = logicalWidth * scale;
    canvas.height = logicalHeight * scale;
    const context = canvas.getContext("2d");
    context.scale(scale, scale);
    context.fillStyle = palette.page;
    context.fillRect(0, 0, logicalWidth, logicalHeight);
    context.fillStyle = palette.header;
    context.fillRect(0, 0, logicalWidth, 112);
    canvasText(context, appState.appDocument.calendarMeta.name, 34, 48, 1050, { font: "30px Arial", color: palette.headerText, bold: true });
    canvasText(context, appState.appDocument.calendarMeta.coordinator || "Sin coordinador registrado", 34, 82, 1050, { font: "18px Arial", color: palette.headerSubtle });
    canvasText(context, formatMonthTitle(year, month), 1250, 60, 390, { font: "28px Arial", color: palette.headerText, bold: true });
    const filterLabels = [...dom.filterChips.querySelectorAll(".filter-chip")].map((chip) => chip.textContent.replace(/ ×$/, ""));
    if (appState.appDocument.settings.filters.query) filterLabels.unshift(`Búsqueda: ${appState.appDocument.settings.filters.query}`);
    canvasText(context, filterLabels.length ? `Filtros: ${filterLabels.join(" · ")}` : "Vista completa", 34, 142, 1250, { font: "17px Arial", color: palette.meta });
    canvasText(context, `Generado ${timestampLabel(new Date().toISOString())}`, 1290, 142, 350, { font: "15px Arial", color: palette.meta });

    const columnWidth = logicalWidth / 7;
    const weekdays = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
    context.fillStyle = palette.weekday;
    context.fillRect(0, headerHeight, logicalWidth, weekdayHeight);
    weekdays.forEach((label, index) => {
      canvasText(context, label, index * columnWidth + 14, headerHeight + 31, columnWidth - 28, { font: "18px Arial", color: palette.text, bold: true });
    });
    const holidayMap = holidayMapForYears([...new Set(dates.map((date) => Number(date.slice(0, 4))))], appState.appDocument.holidayOverrides);
    let y = headerHeight + weekdayHeight;
    for (let week = 0; week < 6; week += 1) {
      const height = weekHeights[week];
      for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
        const date = dates[week * 7 + dayIndex];
        const x = dayIndex * columnWidth;
        const holiday = holidayMap.get(date);
        context.fillStyle = dayOfWeek(date) === 0 || holiday ? palette.nonWorking : palette.day;
        if (Number(date.slice(5, 7)) !== month) context.fillStyle = palette.outside;
        context.fillRect(x, y, columnWidth, height);
        context.strokeStyle = palette.grid;
        context.strokeRect(x, y, columnWidth, height);
        canvasText(context, String(Number(date.slice(8, 10))), x + 12, y + 28, 40, { font: "18px Arial", color: palette.text, bold: true });
        if (holiday) canvasText(context, holiday.name, x + 48, y + 27, columnWidth - 60, { font: "13px Arial", color: palette.holiday });
        let cardY = y + 42;
        for (const activity of byDate.get(date) ?? []) {
          const row = exportRows.get(activity.id);
          const colors = cardColorExportColors(resolveActivityColor(activity, maps), darkExport);
          context.globalAlpha = ["completed", "cancelled"].includes(activity.status) ? 0.55 : 1;
          fillExportCard(context, x + 8, cardY, columnWidth - 16, 56, colors.bg, colors.bgB);
          context.fillStyle = colors.accent;
          context.fillRect(x + 8, cardY, 5, 56);
          canvasText(context, row.title, x + 20, cardY + 17, columnWidth - 36, { font: "13px Arial", color: palette.text, bold: true });
          canvasText(context, [row.location, row.responsibleNames.join(" · ") || "Sin responsable"].filter(Boolean).join(" · "), x + 20, cardY + 35, columnWidth - 36, { font: "11px Arial", color: palette.secondary });
          canvasText(context, `${row.statusPresentation.icon} ${row.statusPresentation.label}`, x + 20, cardY + 51, columnWidth - 36, { font: "10px Arial", color: palette.secondary });
          context.globalAlpha = 1;
          cardY += 66;
        }
      }
      y += height;
    }
    context.fillStyle = darkExport ? "#1b1b1b" : "#e8eee5";
    context.fillRect(0, y, logicalWidth, legendHeight);
    context.strokeStyle = palette.grid;
    context.strokeRect(0, y, logicalWidth, legendHeight);
    canvasText(context, "Convenciones", 24, y + 28, 220, { font: "18px Arial", color: palette.text, bold: true });
    canvasText(context, "Servicios: MP Preventivo · MC Correctivo · EM Emergencia · DG Diagnóstico · GA Garantía · AD Administrativo", 24, y + 55, logicalWidth - 48, { font: "13px Arial", color: palette.text });
    canvasText(context, "Estados: ○ Programada · ● Confirmada · ▶ En ejecución · ✓ Terminada · ! No ejecutada · × Cancelada", 24, y + 80, logicalWidth - 48, { font: "13px Arial", color: palette.text });
    drawColorLegend(context, legend, legendLines, 24, y + 105, palette, (entry) => cardColorLegendSwatchColors(entry.color, darkExport));
    canvasText(context, "Domingo y festivo: fondo distinto · ↪: reprogramada", 24, y + 105 + legendLines.length * LEGEND_LINE_HEIGHT, logicalWidth - 48, { font: "13px Arial", color: palette.text });
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error("El navegador no generó la imagen.")), "image/png")
    );
    const fileMonth = `${year}-${String(month).padStart(2, "0")}`;
    const identity = normalizeKey(appState.appDocument.calendarMeta.name) || "cronograma";
    downloadBlob(blob, "image/png", `${fileMonth}_cronograma_${identity}.png`);
    appendAudit("png_exported", `Vista filtrada exportada: ${fileMonth}`);
    scheduleSave();
    showToast(`Imagen de ${formatMonthTitle(year, month)} descargada.`);
  }

  return {
    openDayExportDialog,
    handleDayExportSubmit,
    exportCurrentMonthCsv,
    exportQuarantineCsv,
    exportQuarantineImage,
    exportDayImage,
    exportCurrentMonthImage
  };
}
