import {
  compareISODate,
  generateSeriesDates,
  holidayMapForRange,
  normalizeText,
  safeText,
  todayInBogota,
  validateActivity
} from "@siys-sync/platform/core.js";
import {
  createResponsibleCoverageIndex,
  sortResponsiblesByCoverage
} from "@siys-sync/platform/domain/responsible-ranking.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog, showFormErrors } from "../ui/dialogs.js";
import { createElement, formatDisplayDate, option, setChildren } from "../ui/presentation.js";

// Diálogo de crear/editar actividad: selects de cliente y sede, selector de
// responsables, vista previa del rango y envío. forcedRangeDates y el temporizador
// del selector son privados. Los binds del formulario viajan en
// bindActivityFormEvents; app.js aporta la mutación, el cajón y el catálogo.
export function createActivityDialog({
  mutateWithContract,
  openCatalogDialog,
  renderActivityDrawer,
  showToast
}) {
  let responsibleRenderTimer = null;
  let forcedRangeDates = new Set();

  function populateActivitySelects({ clientId = "", siteId = "", responsibleIds = [] } = {}) {
    const clients = appState.appDocument.catalog.clients
      .filter((item) => item.active !== false || item.id === clientId)
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
    setChildren(
      dom.activityClient,
      ...clients.map((item) => option(item.id, item.name))
    );
    dom.activityClient.value = clientId || "";
    setChildren(
      dom.clientSuggestions,
      ...clients.map((item) => option(item.name, item.name))
    );
    dom.activityClientText.value = clients.find((item) => item.id === clientId)?.name ?? "";
    populateSiteSelect(clientId, siteId);

    setChildren(
      dom.citySuggestions,
      ...[...new Set([
        ...appState.appDocument.catalog.cities.map((item) => item.name),
        ...appState.appDocument.catalog.sites.map((item) => item.city),
        ...appState.appDocument.catalog.responsibles.map((item) => item.baseCity)
      ].filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "es"))
        .map((city) => option(city, city))
    );
    renderResponsiblePicker(responsibleIds);
  }

  function populateSiteSelect(clientId, selectedSiteId = "") {
    const sites = appState.appDocument.catalog.sites
      .filter((site) => (!clientId || site.clientId === clientId))
      .filter((site) => site.active !== false || site.id === selectedSiteId)
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
    setChildren(
      dom.activitySite,
      ...sites.map((site) => option(site.id, `${site.name}${site.city ? ` · ${site.city}` : ""}`))
    );
    dom.activitySite.value = sites.some((site) => site.id === selectedSiteId) ? selectedSiteId : "";
    setChildren(
      dom.siteSuggestions,
      ...sites.map((site) => option(site.name, `${site.name}${site.city ? ` · ${site.city}` : ""}`))
    );
    dom.activitySiteText.value = sites.find((site) => site.id === selectedSiteId)?.name ?? "";
  }

  function renderResponsiblePicker(selectedIds = null) {
    const checked = new Set(
      selectedIds ?? [...dom.responsiblePicker.querySelectorAll("input:checked")].map((input) => input.value)
    );
    const city = dom.activityCity.value;
    const query = normalizeText(dom.responsibleSearch?.value || "");
    const coverageIndex = createResponsibleCoverageIndex(appState.appDocument.catalog.responsibles);
    const active = sortResponsiblesByCoverage(
      appState.appDocument.catalog.responsibles
        .filter((item) => item.active !== false || checked.has(item.id))
        .filter((item) => {
          if (!query) return true;
          if (checked.has(item.id)) return true;
          return normalizeText([
            item.name,
            item.baseCity,
            item.group,
            item.company,
            ...(item.coverage ?? []),
            ...(item.responsibleGroups ?? [])
          ].filter(Boolean).join(" ")).includes(query);
        }),
      city,
      coverageIndex
    );
    const groups = [
      ["payroll", "Personal de nómina"],
      ["contractor", "Contratistas"]
    ];
    const fragment = document.createDocumentFragment();
    for (const [type, title] of groups) {
      const group = createElement("section", "responsible-group");
      group.append(createElement("h4", "", title));
      const items = active.filter((item) => item.responsibleType === type);
      if (!items.length) group.append(createElement("p", "field-note", query ? "Sin coincidencias." : "Sin registros activos."));
      for (const responsible of items) {
        const score = coverageIndex.score(responsible, city);
        const label = createElement("label", `responsible-option ${score < 4 ? "recommended" : ""}`.trim());
        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = "responsibleIds";
        input.value = responsible.id;
        input.checked = checked.has(responsible.id);
        const copyBlock = createElement("span");
        copyBlock.append(createElement("strong", "", `${responsible.favorite ? "★ " : ""}${responsible.name}`));
        copyBlock.append(createElement("small", "", [
          responsible.baseCity,
          responsible.group,
          score < 4 ? "Sugerido para esta ciudad" : ""
        ].filter(Boolean).join(" · ")));
        label.append(input, copyBlock);
        group.append(label);
      }
      fragment.append(group);
    }
    dom.responsiblePicker.dataset.filteredCount = String(active.length);
    dom.responsiblePicker.replaceChildren(fragment);
  }

  function scheduleResponsiblePickerRender() {
    if (responsibleRenderTimer != null) clearTimeout(responsibleRenderTimer);
    responsibleRenderTimer = setTimeout(() => {
      responsibleRenderTimer = null;
      renderResponsiblePicker();
    }, 120);
  }

  function syncActivityLocationFromSite() {
    const site = appState.appDocument.catalog.sites.find((item) => item.id === dom.activitySite.value);
    if (site) {
      dom.activityClient.value = site.clientId || dom.activityClient.value;
      dom.activityClientText.value = appState.appDocument.catalog.clients.find((item) => item.id === site.clientId)?.name ?? dom.activityClientText.value;
      dom.activitySiteText.value = site.name;
      dom.activityCity.value = site.city || dom.activityCity.value;
    }
    renderResponsiblePicker();
  }

  function resolveActivityClientText() {
    const value = safeText(dom.activityClientText.value, 160);
    const client = appState.appDocument.catalog.clients.find((item) => normalizeText(item.name) === normalizeText(value));
    dom.activityClient.value = client?.id ?? "";
    populateSiteSelect(client?.id ?? "", "");
    renderResponsiblePicker();
  }

  function resolveActivitySiteText() {
    const value = safeText(dom.activitySiteText.value, 160);
    const clientId = dom.activityClient.value || null;
    const site = appState.appDocument.catalog.sites.find((item) => (
      normalizeText(item.name) === normalizeText(value) && (!clientId || item.clientId === clientId)
    ));
    dom.activitySite.value = site?.id ?? "";
    if (site?.city) dom.activityCity.value = site.city;
    renderResponsiblePicker();
  }

  function setActivityFormMode(mode, planningBucket = "calendar") {
    const editing = mode === "edit";
    dom.activityDialog.dataset.mode = mode;
    dom.activityDialog.dataset.planningBucket = planningBucket;
    dom.activityDialogTitle.textContent = editing ? "Editar tarjeta" : "Nueva actividad";
    dom.activityDialogEyebrow.textContent = planningBucket === "quarantine"
      ? "Bandeja Pendiente"
      : editing
        ? "Edición individual"
        : "Programación";
    const quarantined = planningBucket === "quarantine";
    dom.activityScheduleSection.hidden = quarantined;
    dom.activityDate.required = !quarantined;
    dom.activityDate.disabled = quarantined;
    dom.activityEndDate.disabled = quarantined || editing;
    dom.endDateLabel.hidden = editing || quarantined;
    dom.includeNonWorkingLabel.hidden = editing || quarantined;
    dom.rangePreview.hidden = editing || quarantined;
    dom.activityStatus.value = quarantined ? "to_schedule" : dom.activityStatus.value;
    dom.activityStatus.disabled = quarantined;
    dom.saveActivityButton.textContent = quarantined && !editing
      ? "Guardar pendiente"
      : editing
        ? "Guardar cambios"
        : "Guardar actividad";
  }

  function openActivityDialog({ date = todayInBogota(), clientId = "", siteId = "", activityId = "", duplicateId = "", planningBucket = "calendar" } = {}) {
    if (!appState.hasEditControl) {
      showToast("Este cronograma está disponible únicamente en modo de solo lectura.", { type: "error" });
      return;
    }
    dom.activityForm.reset();
    showFormErrors(dom.activityFormErrors, []);
    forcedRangeDates = new Set();
    const source = activityId
      ? appState.appDocument.activities.find((item) => item.id === activityId)
      : duplicateId
        ? appState.appDocument.activities.find((item) => item.id === duplicateId)
        : null;
    const mode = activityId ? "edit" : "create";
    const bucket = source?.planningBucket ?? planningBucket;
    setActivityFormMode(mode, bucket);
    dom.activityId.value = activityId;
    dom.activityDate.value = source?.date ?? (bucket === "quarantine" ? "" : date);
    dom.activityEndDate.value = "";
    dom.includeNonWorking.checked = false;
    dom.activityServiceType.value = source?.serviceType ?? "preventive";
    dom.activityStatus.value = source?.status ?? (bucket === "quarantine" ? "to_schedule" : "scheduled");
    dom.activityCity.value = source?.city ?? "";
    dom.activityObservations.value = source?.observations ?? "";
    const resolvedClient = source?.clientId ?? clientId;
    const resolvedSite = source?.siteId ?? siteId;
    populateActivitySelects({
      clientId: resolvedClient,
      siteId: resolvedSite,
      responsibleIds: source?.responsibleIds ?? []
    });
    dom.activityClientText.value = appState.appDocument.catalog.clients.find((item) => item.id === resolvedClient)?.name ?? "";
    dom.activitySiteText.value = appState.appDocument.catalog.sites.find((item) => item.id === resolvedSite)?.name ?? "";
    const linked = Boolean(source?.seriesId);
    dom.activityEditScopePanel.hidden = !(mode === "edit" && linked);
    dom.activityEditScope.value = "single";
    dom.activityEditStatusScope.value = "single";
    if (!source && resolvedSite) syncActivityLocationFromSite();
    updateAdministrativeFormState();
    updateRangePreview();
    openDialog("activityDialog");
  }

  function updateAdministrativeFormState() {
    const administrative = dom.activityServiceType.value === "administrative";
    dom.administrativeNote.hidden = !administrative;
    const quarantined = dom.activityDialog.dataset.planningBucket === "quarantine";
    dom.activityStatus.value = quarantined ? "to_schedule" : dom.activityStatus.value;
    dom.activityStatus.disabled = quarantined;
  }

  function updateRangePreview() {
    if (dom.activityDialog.dataset.mode === "edit") return;
    const startDate = dom.activityDate.value;
    const endDate = dom.activityEndDate.value || startDate;
    if (!startDate || !endDate || compareISODate(endDate, startDate) < 0) {
      dom.rangePreview.hidden = true;
      dom.rangePreview.replaceChildren();
      return;
    }
    const holidays = holidayMapForRange(startDate, endDate, appState.appDocument.holidayOverrides);
    const result = generateSeriesDates(startDate, endDate, holidays, {
      includeAllNonWorking: dom.includeNonWorking.checked,
      forceIncludeDates: [...forcedRangeDates]
    });
    const wrapper = createElement("div");
    wrapper.append(createElement("strong", "", `${result.included.length} tarjeta${result.included.length === 1 ? "" : "s"} se crearán.`));
    if (result.omitted.length) {
      wrapper.append(createElement("p", "", `${result.omitted.length} fecha${result.omitted.length === 1 ? "" : "s"} no laborable${result.omitted.length === 1 ? "" : "s"} se omitirán:`));
      for (const item of result.omitted) {
        const label = createElement("label", "check-row");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.dataset.forceDate = item.date;
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) forcedRangeDates.add(item.date);
          else forcedRangeDates.delete(item.date);
          updateRangePreview();
        });
        label.append(
          checkbox,
          createElement("span", "", `${formatDisplayDate(item.date, { weekday: "long" })}: ${item.reason}. Incluir sólo esta fecha`)
        );
        wrapper.append(label);
      }
    }
    dom.rangePreview.replaceChildren(wrapper);
    dom.rangePreview.hidden = startDate === endDate && !result.omitted.length;
  }

  function activityInputFromForm() {
    const responsibleIds = [...dom.responsiblePicker.querySelectorAll("input:checked")].map((input) => input.value);
    const clientName = safeText(dom.activityClientText.value, 160) || null;
    const siteName = safeText(dom.activitySiteText.value, 160) || null;
    const client = appState.appDocument.catalog.clients.find((item) => normalizeText(item.name) === normalizeText(clientName));
    const site = appState.appDocument.catalog.sites.find((item) => (
      normalizeText(item.name) === normalizeText(siteName) && (!client?.id || item.clientId === client.id)
    ));
    return {
      date: dom.activityDialog.dataset.planningBucket === "quarantine" ? null : dom.activityDate.value,
      endDate: dom.activityDialog.dataset.planningBucket === "quarantine"
        ? null
        : dom.activityEndDate.value || dom.activityDate.value,
      planningBucket: dom.activityDialog.dataset.planningBucket || "calendar",
      includeNonWorking: dom.includeNonWorking.checked,
      forceIncludeDates: [...forcedRangeDates],
      clientId: client?.id ?? dom.activityClient.value ?? null,
      siteId: site?.id ?? dom.activitySite.value ?? null,
      clientName,
      siteName,
      city: safeText(dom.activityCity.value, 120) || null,
      responsibleIds,
      serviceType: dom.activityServiceType.value,
      status: dom.activityDialog.dataset.planningBucket === "quarantine" ? "to_schedule" : dom.activityStatus.value,
      observations: safeText(dom.activityObservations.value, 5000)
    };
  }

  function validateActivityInput(input) {
    const candidate = {
      ...input,
      date: input.planningBucket === "quarantine" ? null : input.date,
      planningBucket: input.planningBucket,
      status: input.planningBucket === "quarantine" ? "to_schedule" : input.status,
      clientId: input.clientId || (input.clientName ? "typed-client" : null),
      siteId: input.siteId || (input.siteName ? "typed-site" : null),
      responsibleIds: input.responsibleIds
    };
    const errors = validateActivity(candidate);
    if (input.planningBucket !== "quarantine" && input.endDate && input.date && compareISODate(input.endDate, input.date) < 0) {
      errors.push("La fecha final no puede ser anterior a la inicial.");
    }
    return [...new Set(errors)];
  }

  function handleActivitySubmit(event) {
    event.preventDefault();
    const input = activityInputFromForm();
    const errors = validateActivityInput(input);
    if (errors.length) {
      showFormErrors(dom.activityFormErrors, errors);
      return;
    }
    if (dom.activityDialog.dataset.mode === "edit") {
      const activityId = dom.activityId.value;
      const existing = appState.appDocument.activities.find((item) => item.id === activityId);
      if (!existing) {
        showFormErrors(dom.activityFormErrors, ["La actividad ya no existe."]);
        return;
      }
      try {
        mutateWithContract("activity.edit", {
          activityId,
          commonScope: existing.seriesId ? dom.activityEditScope.value : "single",
          statusScope: existing.seriesId ? dom.activityEditStatusScope.value : "single",
          allowNonWorking: true,
          patch: {
            date: input.date,
            planningBucket: input.planningBucket,
            clientId: input.clientId,
            siteId: input.siteId,
            city: input.city,
            responsibleIds: [...input.responsibleIds],
            serviceType: input.serviceType,
            status: input.status,
            observations: input.observations
          }
        }, "Tarjeta actualizada");
        closeDialog("activityDialog");
        renderActivityDrawer(activityId);
      } catch (error) {
        showFormErrors(dom.activityFormErrors, [error.message]);
      }
      return;
    }

    try {
      const outcome = mutateWithContract("activity.create", input, "Actividad creada");
      closeDialog("activityDialog");
      renderActivityDrawer(outcome.result.activityIds[0]);
    } catch (error) {
      showFormErrors(dom.activityFormErrors, [error.message]);
    }
  }

  function bindActivityFormEvents() {
    dom.activityClient.addEventListener("change", () => {
      populateSiteSelect(dom.activityClient.value);
      dom.activityClientText.value = appState.appDocument.catalog.clients.find((item) => item.id === dom.activityClient.value)?.name ?? "";
      dom.activityCity.value = "";
      renderResponsiblePicker();
    });
    dom.activitySite.addEventListener("change", syncActivityLocationFromSite);
    dom.activityClientText.addEventListener("input", resolveActivityClientText);
    dom.activityClientText.addEventListener("change", resolveActivityClientText);
    dom.activitySiteText.addEventListener("input", resolveActivitySiteText);
    dom.activitySiteText.addEventListener("change", resolveActivitySiteText);
    dom.responsibleSearch.addEventListener("input", scheduleResponsiblePickerRender);
    dom.activityCity.addEventListener("input", scheduleResponsiblePickerRender);
    dom.activityServiceType.addEventListener("change", updateAdministrativeFormState);
    dom.activityDate.addEventListener("change", () => {
      forcedRangeDates.clear();
      if (dom.activityEndDate.value && compareISODate(dom.activityEndDate.value, dom.activityDate.value) < 0) {
        dom.activityEndDate.value = dom.activityDate.value;
      }
      updateRangePreview();
    });
    dom.activityEndDate.addEventListener("change", () => {
      forcedRangeDates.clear();
      updateRangePreview();
    });
    dom.includeNonWorking.addEventListener("change", () => {
      forcedRangeDates.clear();
      updateRangePreview();
    });
    dom.activityForm.addEventListener("submit", handleActivitySubmit);
    dom.quickAddResponsibleButton.addEventListener("click", () => openCatalogDialog("responsible"));
  }

  return {
    renderResponsiblePicker,
    openActivityDialog,
    bindActivityFormEvents
  };
}
