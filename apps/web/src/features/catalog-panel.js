import {
  RESPONSIBLE_TYPES,
  isQuarantineActivity,
  normalizeText,
  safeText
} from "@siys-sync/platform/core.js";
import { dom } from "../ui/dom-refs.js";
import { appState } from "../ui/app-state.js";
import { closeDialog, openDialog, showFormErrors } from "../ui/dialogs.js";
import { createElement, displayInitialsFor, option, setChildren } from "../ui/presentation.js";

// Panel de catálogo: pestañas Sedes, Responsables y Pendiente, búsqueda,
// arrastre desde el catálogo hacia el calendario, zona de soltado de Pendiente
// y diálogo de alta/edición de clientes, sedes y responsables. El contexto de
// arrastre vive en appState.dragContext (compartido con las tarjetas); app.js
// aporta las tarjetas, las reglas de filtro y las acciones de Pendiente.
export function createCatalogPanel({
  activitySearchText,
  buildActivityCard,
  lookupMaps,
  matchesActivityFilters,
  mutateWithContract,
  openQuarantineAssignDialog,
  openQuarantineDialog,
  renderResponsiblePicker,
  showToast,
  valueBadgeSwatch,
  cardColorPreferences
}) {
  function updateCatalogSemantics() {
    const activeTab = appState.catalogTab === "sites"
      ? dom.sitesTab
      : appState.catalogTab === "responsibles"
        ? dom.responsiblesTab
        : dom.quarantineTab;
    dom.catalogList.setAttribute("aria-labelledby", activeTab.id);
  }

  function updateCatalogPanelState() {
    for (const [tabName, tabElement] of [
      ["sites", dom.sitesTab],
      ["responsibles", dom.responsiblesTab],
      ["quarantine", dom.quarantineTab]
    ]) {
      const selected = appState.catalogTab === tabName;
      tabElement.classList.toggle("active", selected);
      tabElement.setAttribute("aria-selected", String(selected));
    }
    const quarantineCount = appState.appDocument.activities.filter((activity) => isQuarantineActivity(activity)).length;
    dom.quarantineCount.textContent = String(quarantineCount);
    updateCatalogSemantics();
    dom.catalogList.classList.toggle("pending-drop-zone", appState.catalogTab === "quarantine");
    dom.dragHint.textContent = appState.catalogTab === "sites"
      ? "Arrastra un cliente o una sede hasta un día."
      : appState.catalogTab === "responsibles"
        ? cardColorPreferences().category === "responsible"
          ? "Cada responsable tiene su color (Configuración › Colores de tarjetas)."
          : "Los colores distinguen nómina y contratistas."
        : "Arrastra una tarjeta del calendario hasta la zona Pendiente o un pendiente hasta una fecha.";
    dom.newQuarantineButton.hidden = appState.catalogTab !== "quarantine";
    dom.newCatalogButton.hidden = appState.catalogTab === "quarantine";
  }

  function renderQuarantineCatalog(query) {
    const fragment = document.createDocumentFragment();
    const maps = lookupMaps();
    const items = appState.appDocument.activities
      .filter((activity) => isQuarantineActivity(activity))
      .filter((activity) => matchesActivityFilters(activity, maps))
      .filter((activity) => !query || activitySearchText(activity, maps).includes(query))
      .sort((left, right) => (
        (left.updatedAt ?? "").localeCompare(right.updatedAt ?? "") || left.id.localeCompare(right.id)
      ));
    for (const activity of items) {
      const card = buildActivityCard(activity, maps, { quarantine: true });
      const assign = createElement("button", "button small quarantine-assign", "Asignar fecha");
      assign.type = "button";
      assign.disabled = !appState.hasEditControl;
      assign.addEventListener("click", (event) => {
        event.stopPropagation();
        openQuarantineAssignDialog(activity.id);
      });
      card.append(assign);
      fragment.append(card);
    }
    if (!items.length) {
      const placeholder = createElement("div", "pending-drop-placeholder");
      placeholder.append(
        createElement("strong", "", "No hay pendientes"),
        createElement("span", "", "Arrastra aquí una tarjeta del calendario para enviarla a actividades por programar.")
      );
      fragment.append(placeholder);
    }
    dom.catalogList.replaceChildren(fragment);
    dom.emptyCatalog.hidden = true;
    dom.catalogList.hidden = false;
    dom.emptyImportButton.hidden = true;
  }

  function appendSiteCatalog(fragment, query) {
    const activeClients = appState.appDocument.catalog.clients
      .filter((client) => client.active !== false)
      .sort((left, right) => left.name.localeCompare(right.name, "es"));
    for (const client of activeClients) {
      const clientSites = appState.appDocument.catalog.sites
        .filter((site) => site.clientId === client.id && site.active !== false)
        .filter((site) => !query || normalizeText(client.name + " " + site.name + " " + site.city).includes(query))
        .sort((left, right) => left.name.localeCompare(right.name, "es"));
      if (query && !normalizeText(client.name).includes(query) && !clientSites.length) continue;

      const group = createElement("section", "catalog-client-group");
      const clientRow = createElement("div", "catalog-client");
      clientRow.draggable = appState.hasEditControl;
      clientRow.dataset.dragType = "client";
      clientRow.dataset.clientId = client.id;
      clientRow.title = "Arrastrar cliente al calendario";
      clientRow.append(createElement("span", "drag-grip", "⋮⋮"));
      const clientSwatch = valueBadgeSwatch("client", String(client.id));
      if (clientSwatch) {
        const swatch = createElement("i", "catalog-client-swatch");
        swatch.dataset.swatch = clientSwatch;
        swatch.setAttribute("aria-hidden", "true");
        clientRow.append(swatch);
      }
      clientRow.append(createElement("span", "", client.name));
      const editClient = createElement("button", "mini-edit", "✎");
      editClient.type = "button";
      editClient.disabled = !appState.hasEditControl;
      editClient.title = "Editar " + client.name;
      editClient.setAttribute("aria-label", "Editar cliente " + client.name);
      editClient.addEventListener("click", (event) => {
        event.stopPropagation();
        openCatalogDialog("client", client.id);
      });
      clientRow.append(editClient);
      clientRow.addEventListener("dragstart", handleCatalogDragStart);
      group.append(clientRow);

      for (const site of clientSites) {
        const row = createElement("div", "catalog-site");
        row.draggable = appState.hasEditControl;
        row.dataset.dragType = "site";
        row.dataset.siteId = site.id;
        row.title = "Arrastrar sede al calendario";
        row.append(createElement("span", "drag-grip", "⋮⋮"));
        const main = createElement("span", "catalog-main");
        main.append(createElement("strong", "", site.name));
        main.append(createElement("small", "", [site.city, site.zone].filter(Boolean).join(" · ") || "Sin ciudad"));
        row.append(main);
        const edit = createElement("button", "mini-edit", "✎");
        edit.type = "button";
        edit.disabled = !appState.hasEditControl;
        edit.title = "Editar " + site.name;
        edit.setAttribute("aria-label", "Editar sede " + site.name);
        edit.addEventListener("click", (event) => {
          event.stopPropagation();
          openCatalogDialog("site", site.id);
        });
        row.append(edit);
        row.addEventListener("dragstart", handleCatalogDragStart);
        group.append(row);
      }
      fragment.append(group);
    }
  }

  function appendResponsibleCatalog(fragment, query) {
    const responsibles = appState.appDocument.catalog.responsibles
      .filter((item) => item.active !== false)
      .filter((item) => !query || normalizeText(
        item.name + " " + item.company + " " + item.baseCity + " " + item.group
      ).includes(query))
      .sort((left, right) => {
        if (Boolean(left.favorite) !== Boolean(right.favorite)) return left.favorite ? -1 : 1;
        if (left.responsibleType !== right.responsibleType) {
          return left.responsibleType === "payroll" ? -1 : 1;
        }
        return left.name.localeCompare(right.name, "es");
      });
    for (const responsible of responsibles) {
      const row = createElement("div", "responsible-row");
      const contractorClass = responsible.responsibleType === "contractor" ? "contractor" : "";
      const dot = createElement("span", ("responsible-type-dot " + contractorClass).trim());
      const dotSwatch = valueBadgeSwatch("responsible", String(responsible.id));
      if (dotSwatch) dot.dataset.swatch = dotSwatch;
      row.append(dot);
      const main = createElement("span", "catalog-main");
      main.append(createElement("strong", "", (responsible.favorite ? "★ " : "") + responsible.name));
      main.append(createElement("small", "", [
        RESPONSIBLE_TYPES[responsible.responsibleType] ?? responsible.responsibleType,
        responsible.baseCity
      ].filter(Boolean).join(" · ")));
      row.append(main);
      const edit = createElement("button", "mini-edit", "✎");
      edit.type = "button";
      edit.title = "Editar " + responsible.name;
      edit.setAttribute("aria-label", "Editar responsable " + responsible.name);
      edit.addEventListener("click", () => openCatalogDialog("responsible", responsible.id));
      row.append(edit);
      fragment.append(row);
    }
  }

  function renderCatalog() {
    updateCatalogPanelState();
    const query = normalizeText(dom.catalogSearch.value);
    if (appState.catalogTab === "quarantine") {
      renderQuarantineCatalog(query);
      return;
    }

    dom.emptyImportButton.hidden = false;
    dom.emptyCatalog.querySelector("strong").textContent = "Aún no hay catálogo";
    dom.emptyCatalog.querySelector("p").textContent = "Importa la Base Operativa o crea tus primeros registros manualmente.";
    const fragment = document.createDocumentFragment();
    if (appState.catalogTab === "sites") appendSiteCatalog(fragment, query);
    else appendResponsibleCatalog(fragment, query);

    dom.catalogList.replaceChildren(fragment);
    const count = dom.catalogList.childElementCount;
    dom.emptyCatalog.hidden = count > 0;
    dom.catalogList.hidden = count === 0;
  }

  function handleCatalogDragStart(event) {
    const row = event.currentTarget;
    const payload = row.dataset.dragType === "site"
      ? { type: "site", siteId: row.dataset.siteId }
      : { type: "client", clientId: row.dataset.clientId };
    appState.dragContext = payload;
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("application/x-calendario-hvac", JSON.stringify(payload));
  }

  function dragPayloadFromEvent(event) {
    if (appState.dragContext) return appState.dragContext;
    try {
      const raw = event.dataTransfer?.getData("application/x-calendario-hvac");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function clearPlanningBucketDropState() {
    dom.catalogList.classList.remove("drag-over");
  }

  function handlePlanningBucketDragOver(event) {
    if (!appState.hasEditControl || appState.catalogTab !== "quarantine") return;
    const payload = dragPayloadFromEvent(event);
    if (payload?.type !== "activity") return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    dom.catalogList.classList.add("drag-over");
  }

  function handlePlanningBucketDragLeave(event) {
    if (!dom.catalogList.contains(event.relatedTarget)) clearPlanningBucketDropState();
  }

  function handlePlanningBucketDrop(event) {
    event.preventDefault();
    clearPlanningBucketDropState();
    if (!appState.hasEditControl || appState.catalogTab !== "quarantine") return;
    const payload = dragPayloadFromEvent(event);
    appState.dragContext = null;
    if (payload?.type !== "activity") return;
    if (payload.activityIds?.length !== 1) {
      showToast("Pendiente se maneja una tarjeta a la vez.", { type: "error" });
      return;
    }
    const activity = appState.appDocument.activities.find((item) => item.id === payload.anchorId);
    if (!activity || isQuarantineActivity(activity)) return;
    openQuarantineDialog(activity.id);
  }

  function populateCatalogClientSelect(selected = "") {
    setChildren(
      dom.catalogSiteClient,
      option("", "Selecciona un cliente"),
      ...appState.appDocument.catalog.clients
        .filter((item) => item.active !== false || item.id === selected)
        .sort((a, b) => a.name.localeCompare(b.name, "es"))
        .map((item) => option(item.id, item.name))
    );
    dom.catalogSiteClient.value = selected;
  }

  function setCatalogFieldVisibility(type) {
    dom.clientFields.hidden = type !== "client";
    dom.siteFields.hidden = type !== "site";
    dom.responsibleFields.hidden = type !== "responsible";
  }

  function openCatalogDialog(type = "client", itemId = "") {
    dom.catalogForm.reset();
    dom.catalogActive.checked = true;
    dom.catalogItemId.value = itemId;
    dom.catalogType.value = type;
    dom.catalogType.disabled = Boolean(itemId);
    setCatalogFieldVisibility(type);
    showFormErrors(dom.catalogFormErrors, []);
    let item = null;
    if (type === "client") item = appState.appDocument.catalog.clients.find((candidate) => candidate.id === itemId);
    if (type === "site") item = appState.appDocument.catalog.sites.find((candidate) => candidate.id === itemId);
    if (type === "responsible") item = appState.appDocument.catalog.responsibles.find((candidate) => candidate.id === itemId);
    dom.catalogDialogTitle.textContent = item ? "Editar registro" : "Nuevo registro";

    if (type === "client") {
      dom.catalogClientName.value = item?.name ?? "";
    } else if (type === "site") {
      populateCatalogClientSelect(item?.clientId ?? "");
      dom.catalogSiteName.value = item?.name ?? "";
      dom.catalogSiteCity.value = item?.city ?? "";
      dom.catalogSiteZone.value = item?.zone ?? "";
      dom.catalogSiteCenter.value = item?.shoppingCenter ?? "";
      dom.catalogSiteAddress.value = item?.address ?? "";
      dom.catalogSiteEntry.value = item?.entryConditions ?? "";
      dom.catalogSiteApp.checked = item?.requiresApp === true;
    } else {
      dom.catalogResponsibleName.value = item?.name ?? "";
      dom.catalogResponsibleType.value = item?.responsibleType ?? "payroll";
      dom.catalogResponsibleCompany.value = item?.company ?? "";
      dom.catalogResponsibleCity.value = item?.baseCity ?? "";
      dom.catalogResponsibleGroup.value = item?.group ?? "";
      dom.catalogResponsibleInitials.value = item?.initials ?? "";
      dom.catalogResponsibleCoverage.value = (item?.coverage ?? []).join(", ");
      dom.catalogResponsibleFavorite.checked = Boolean(item?.favorite);
    }
    dom.catalogActive.checked = item?.active !== false;
    openDialog("catalogDialog");
  }

  function handleCatalogSubmit(event) {
    event.preventDefault();
    const type = dom.catalogType.value;
    const itemId = dom.catalogItemId.value;
    const errors = [];
    if (type === "client" && !safeText(dom.catalogClientName.value, 160)) errors.push("Escribe el nombre del cliente.");
    if (type === "site") {
      if (!dom.catalogSiteClient.value) errors.push("Selecciona el cliente de la sede.");
      if (!safeText(dom.catalogSiteName.value, 160)) errors.push("Escribe el nombre de la sede.");
    }
    if (type === "responsible" && !safeText(dom.catalogResponsibleName.value, 160)) {
      errors.push("Escribe el nombre del responsable.");
    }
    if (errors.length) {
      showFormErrors(dom.catalogFormErrors, errors);
      return;
    }

    let values;
    if (type === "client") {
      values = { name: safeText(dom.catalogClientName.value, 160), active: dom.catalogActive.checked };
    } else if (type === "site") {
      values = {
        clientId: dom.catalogSiteClient.value,
        name: safeText(dom.catalogSiteName.value, 160),
        city: safeText(dom.catalogSiteCity.value, 120) || null,
        zone: safeText(dom.catalogSiteZone.value, 120) || null,
        shoppingCenter: safeText(dom.catalogSiteCenter.value, 160) || null,
        address: safeText(dom.catalogSiteAddress.value, 240) || null,
        entryConditions: safeText(dom.catalogSiteEntry.value, 1000) || null,
        requiresApp: dom.catalogSiteApp.checked,
        active: dom.catalogActive.checked
      };
    } else {
      values = {
        name: safeText(dom.catalogResponsibleName.value, 160),
        responsibleType: dom.catalogResponsibleType.value,
        company: safeText(dom.catalogResponsibleCompany.value, 160) || null,
        baseCity: safeText(dom.catalogResponsibleCity.value, 120) || null,
        group: safeText(dom.catalogResponsibleGroup.value, 120) || null,
        initials: safeText(dom.catalogResponsibleInitials.value, 5).toUpperCase() || displayInitialsFor(dom.catalogResponsibleName.value),
        coverage: safeText(dom.catalogResponsibleCoverage.value, 500)
          .split(",")
          .map((value) => safeText(value, 120))
          .filter(Boolean),
        favorite: dom.catalogResponsibleFavorite.checked,
        active: dom.catalogActive.checked
      };
    }
    mutateWithContract("catalog.upsert", { type, ...(itemId ? { id: itemId } : {}), values }, itemId ? "Registro del catálogo actualizado" : "Registro agregado al catálogo");
    closeDialog("catalogDialog");
    if (type === "responsible" && dom.activityDialog.open) {
      renderResponsiblePicker([...dom.responsiblePicker.querySelectorAll("input:checked")].map((input) => input.value));
    }
  }

  return {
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
  };
}
