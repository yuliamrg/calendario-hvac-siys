import { parseISODate } from "@siys-sync/platform/domain/dates.js";
import { safeText } from "@siys-sync/platform/domain/text.js";

export function createElement(tagName, className = "", text = "") {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== "") element.textContent = text;
  return element;
}

export function setChildren(parent, ...children) {
  parent.replaceChildren(...children.filter(Boolean));
  return parent;
}

export function option(value, label) {
  const element = document.createElement("option");
  element.value = value;
  element.textContent = label;
  return element;
}

// Construir un Intl.DateTimeFormat es caro y el calendario formatea fechas por celda y por
// tarjeta en cada render: se crea una sola vez por combinación de opciones.
const displayDateFormatters = new Map();
let monthTitleFormatter = null;
let timestampFormatter = null;

function displayDateFormatter(day, month, year, weekday) {
  const key = `${day}|${month}|${year}|${weekday ?? ""}`;
  let formatter = displayDateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", day, month, year, weekday });
    displayDateFormatters.set(key, formatter);
  }
  return formatter;
}

export function formatDisplayDate(value, options = {}) {
  const date = parseISODate(value);
  return displayDateFormatter(
    options.day ?? "numeric",
    options.month ?? "long",
    options.year ?? "numeric",
    options.weekday
  ).format(date);
}

export function formatMonthTitle(year, month) {
  monthTitleFormatter ??= new Intl.DateTimeFormat("es-CO", {
    timeZone: "UTC",
    month: "long",
    year: "numeric"
  });
  const label = monthTitleFormatter.format(new Date(Date.UTC(year, month - 1, 1)));
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

export function timestampLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return safeText(value, 80);
  timestampFormatter ??= new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "medium",
    timeStyle: "short"
  });
  return timestampFormatter.format(date);
}

export function displayInitialsFor(name) {
  return safeText(name, 160)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}
