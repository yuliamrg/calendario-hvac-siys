import { dom } from "./dom-refs.js";
import { createElement, setChildren } from "./presentation.js";

export function updateMotionSuspension() {
  const modalOpen = Boolean(document.querySelector("dialog[open]"));
  globalThis.calendaryThreeMotion?.setSuspended(modalOpen || document.hidden);
}

export function showFormErrors(container, errors) {
  if (!errors.length) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }
  const list = createElement("ul");
  for (const error of errors) list.append(createElement("li", "", error));
  setChildren(container, list);
  container.hidden = false;
}

export function downloadBlob(content, mimeType, fileName) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function timestampForFile(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(value);
  const part = (type) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}_${part("hour")}-${part("minute")}-${part("second")}`;
}

export async function sha256Hex(arrayBuffer) {
  if (!crypto?.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", arrayBuffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function closeDialog(id) {
  const dialog = dom[id];
  if (dialog?.open) dialog.close();
  updateMotionSuspension();
}

export function openDialog(id) {
  const dialog = dom[id];
  if (!dialog.open) dialog.showModal();
  updateMotionSuspension();
}

export function focusReferenceFor(element) {
  if (!(element instanceof HTMLElement) || element === document.body) return null;
  return {
    element,
    id: element.id || null,
    activityId: element.closest("[data-activity-id]")?.dataset.activityId || null
  };
}

export function resolveFocusReference(reference) {
  if (!reference) return null;
  if (reference.element?.isConnected) return reference.element;
  if (reference.id) return document.getElementById(reference.id);
  if (reference.activityId) {
    const card = [...document.querySelectorAll("[data-activity-id]")]
      .find((element) => element.dataset.activityId === reference.activityId);
    return card?.querySelector(".quick-open") ?? card ?? null;
  }
  return null;
}

export function closeAllActionMenus(except = null) {
  for (const menu of document.querySelectorAll(".action-menu[open]")) {
    if (menu !== except) menu.removeAttribute("open");
  }
}

export function closeMobileMore() {
  document.body.classList.remove("mobile-more-open");
  dom.mobileMoreButton.setAttribute("aria-expanded", "false");
}

export function toggleMobileMore() {
  const open = !document.body.classList.contains("mobile-more-open");
  document.body.classList.toggle("mobile-more-open", open);
  dom.mobileMoreButton.setAttribute("aria-expanded", String(open));
  if (!open) closeAllActionMenus();
}

export function openMobileMonthPicker() {
  closeMobileMore();
  dom.mobileMonthGridHost.append(dom.monthGridWrap);
  dom.mobileMonthTitle.textContent = dom.monthTitle.textContent;
  if (!dom.mobileMonthDialog.open) dom.mobileMonthDialog.showModal();
  updateMotionSuspension();
}

export function closeMobileMonthPicker({ restoreFocus = true } = {}) {
  if (dom.monthGridWrap.parentElement === dom.mobileMonthGridHost) {
    dom.calendarPanel.insertBefore(dom.monthGridWrap, dom.mobileAgenda);
  }
  if (dom.mobileMonthDialog.open) dom.mobileMonthDialog.close();
  updateMotionSuspension();
  if (restoreFocus) dom.mobileMonthButton.focus();
}
