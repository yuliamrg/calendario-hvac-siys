"""Prueba Playwright de flujos de uso reales de SIYS Sync (red de seguridad de refactor).

Uso: python tests/ui_flows_browser.py --html dist/index.html [--artifacts <dir>]
Cada flujo corre en un contexto de navegador nuevo (perfil limpio, sin red externa),
con la misma semilla de catalogo en IndexedDB. Salida: un JSON con el resultado por flujo.
Exit code != 0 si algun flujo falla o hay errores JS inesperados.
"""
from __future__ import annotations

import argparse
import copy
import json
import re
import sys
import tempfile
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import expect, sync_playwright  # noqa: E402

from browser_safety import (  # noqa: E402
    assert_browser_network_guard_clean,
    install_browser_network_guard,
    write_offline_html,
)

T = 15_000  # timeout por condicion (ms)
DB_NAME = "calendario-hvac-siys"

CLIENT_AGUILA = "Águila Tecnología"
CLIENT_SOL = "Distribuciones Sol"
RESP_MARIA = "María Núñez"
RESP_LUIS = "Luis Torres"


def seed_document(app_version: str, activities: list[dict]) -> dict:
    return {
        "schemaVersion": 4,
        "appVersion": app_version,
        "calendarMeta": {
            "id": "ui-flows-fixture",
            "name": "Flujos QA",
            "coordinator": "Coordinador QA",
            "revision": 1,
            "createdAt": "2026-10-01T12:00:00.000Z",
            "updatedAt": "2026-10-01T12:00:00.000Z",
        },
        "catalog": {
            "cities": [
                {"id": "city-pereira", "name": "Pereira", "active": True},
                {"id": "city-cali", "name": "Cali", "active": True},
            ],
            "clients": [
                {"id": "client-aguila", "name": CLIENT_AGUILA, "active": True},
                {"id": "client-sol", "name": CLIENT_SOL, "active": True},
            ],
            "sites": [
                {"id": "site-aguila-norte", "clientId": "client-aguila",
                 "name": "Sede Águila Norte", "city": "Pereira", "active": True},
                {"id": "site-sol-sur", "clientId": "client-sol",
                 "name": "Sede Sol Sur", "city": "Cali", "active": True},
            ],
            "responsibles": [
                {"id": "responsible-maria", "name": RESP_MARIA, "responsibleType": "payroll",
                 "baseCity": "Pereira", "active": True},
                {"id": "responsible-luis", "name": RESP_LUIS, "responsibleType": "contractor",
                 "baseCity": "Cali", "active": True},
            ],
        },
        "activities": activities,
        "series": [],
        "settings": {
            "currentDate": "2026-10-06",
            "filters": {
                "query": "", "cities": [], "clients": [], "sites": [], "responsibles": [],
                "serviceTypes": [], "statuses": [], "planningBuckets": [],
                "dateFrom": None, "dateTo": None,
            },
        },
        "holidayOverrides": [],
        "importMetadata": None,
        "audit": [],
    }


def act(aid, date, who, service="preventive", status="scheduled", obs="", bucket="calendar"):
    client, site, city, resp = {
        "aguila": ("client-aguila", "site-aguila-norte", "Pereira", ["responsible-maria"]),
        "sol": ("client-sol", "site-sol-sur", "Cali", ["responsible-luis"]),
    }[who]
    return {
        "id": aid, "date": date, "clientId": client, "siteId": site, "city": city,
        "responsibleIds": resp, "serviceType": service, "status": status,
        "observations": obs, "planningBucket": bucket, "history": [],
    }


def base_activities() -> list[dict]:
    return [
        act("a1", "2026-10-06", "aguila", "preventive", "scheduled", "Obs A1"),
        act("a2", "2026-10-07", "sol", "corrective", "scheduled", "Obs A2"),
        act("a3", "2026-10-08", "aguila", "diagnostic", "confirmed", "Obs A3"),
        act("a4", "2026-10-09", "sol", "preventive", "scheduled", "Obs A4"),
    ]


SEED_JS = """async (document) => new Promise((resolve, reject) => {
  const request = indexedDB.open('calendario-hvac-siys', 1);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains('documents')) {
      request.result.createObjectStore('documents', { keyPath: 'key' });
    }
  };
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const database = request.result;
    const transaction = database.transaction('documents', 'readwrite');
    transaction.objectStore('documents').put({
      key: 'current', savedAt: '2026-10-01T12:00:00.000Z', document
    });
    transaction.oncomplete = () => { database.close(); resolve(true); };
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  };
})"""

READ_JS = """async () => new Promise((resolve, reject) => {
  const request = indexedDB.open('calendario-hvac-siys', 1);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const db = request.result;
    const get = db.transaction('documents', 'readonly').objectStore('documents').get('current');
    get.onerror = () => reject(get.error);
    get.onsuccess = () => { db.close(); resolve(get.result?.document ?? null); };
  };
})"""


class Flow:
    """Contexto de un flujo: navegador limpio + recolector de errores."""

    def __init__(self, browser, work_dir: Path, html_url: str, seed_url: str, version: str,
                 viewport=None):
        self.version = version
        self.html_url = html_url
        self.seed_url = seed_url
        self.context = browser.new_context(
            viewport=viewport or {"width": 1440, "height": 900},
            locale="es-CO",
            timezone_id="America/Bogota",
            accept_downloads=True,
        )
        self.blocked = install_browser_network_guard(self.context)
        self.page = self.context.new_page()
        self.page.set_default_timeout(T)
        self.page_errors: list[str] = []
        self.console_errors: list[str] = []
        self.page.on("pageerror", lambda e: self.page_errors.append(str(e)))
        self.page.on(
            "console",
            lambda m: self.console_errors.append(m.text) if m.type == "error" else None,
        )
        self.page.on("dialog", lambda d: d.accept())  # confirm() nativos

    def open(self, activities: list[dict] | None):
        page = self.page
        if activities is not None:
            page.goto(self.seed_url, wait_until="load")
            assert page.evaluate(SEED_JS, seed_document(self.version, activities)) is True
        page.goto(self.html_url, wait_until="load")
        self.wait_ready()

    def wait_ready(self):
        self.page.wait_for_selector('body[data-ready="true"]', timeout=20_000)
        expect(self.page.locator("#saveIndicatorText")).to_have_text("Guardado", timeout=T)

    def wait_saved(self):
        expect(self.page.locator("#saveIndicatorText")).to_have_text("Guardado", timeout=T)

    def state(self) -> dict:
        return self.page.evaluate(READ_JS)

    def wait_state(self, predicate, what: str, timeout=T):
        """Espera por condicion sobre el documento persistido en IndexedDB."""
        deadline = time.time() + timeout / 1000
        last = None
        while time.time() < deadline:
            last = self.state()
            if last and predicate(last):
                return last
            self.page.wait_for_timeout(100)
        raise AssertionError(f"Estado persistido no cumplio: {what}")

    def cell(self, date: str):
        return self.page.locator(f'#calendarGrid .day-cell[data-date="{date}"]')

    def card(self, aid: str):
        return self.page.locator(f'#calendarGrid .activity-card[data-activity-id="{aid}"]')

    def cards_in(self, date: str):
        return self.cell(date).locator(".activity-card")

    def visible_ids(self) -> list[str]:
        return self.page.eval_on_selector_all(
            "#calendarGrid .activity-card",
            "els => els.map(e => e.dataset.activityId).sort()",
        )

    def toast_text(self) -> str:
        return self.page.locator("#toastRegion").inner_text()

    def close(self):
        self.context.close()

    def open_menu(self, summary_name: str):
        menu = self.page.locator("details.action-menu").filter(
            has=self.page.locator("summary", has_text=summary_name)
        )
        if menu.get_attribute("open") is None:
            menu.locator("summary").click()
        return menu

    def open_drawer(self, aid: str):
        self.card(aid).locator("button.quick-open").click()
        expect(self.page.locator("#detailDrawer")).to_be_visible(timeout=T)

    def dismiss_drawer(self):
        self.page.wait_for_timeout(150)
        if self.page.locator("#detailDrawer").is_visible():
            self.close_drawer()

    def close_drawer(self):
        btn = self.page.locator("#closeDrawerButton")
        if btn.is_visible():
            btn.click()
        expect(self.page.locator("#detailDrawer")).not_to_be_visible(timeout=T)


# ---------------------------------------------------------------- flujos

def flow_1_crear_y_persistir(f: Flow):
    p = f.page
    f.open(base_activities()[:0])
    assert f.visible_ids() == []
    target = "2026-10-14"
    f.cell(target).locator("button.day-number").click()  # clic en el numero abre "Nueva actividad"
    expect(p.locator("#activityDialog")).to_be_visible(timeout=T)
    expect(p.locator("#activityDate")).to_have_value(target)
    p.select_option("#activityServiceType", "preventive")
    p.fill("#activityClientText", CLIENT_AGUILA)
    p.fill("#activitySiteText", "Sede Águila Norte")
    p.locator("#responsiblePicker label.responsible-option", has_text=RESP_MARIA).locator("input").check()
    p.fill("#activityObservations", "Creada por flujo 1")
    p.locator("#saveActivityButton").click()
    expect(p.locator("#activityDialog")).not_to_be_visible(timeout=T)
    expect(f.cards_in(target)).to_have_count(1, timeout=T)
    f.wait_saved()
    st = f.wait_state(lambda s: len(s["activities"]) == 1, "1 actividad persistida")
    a = st["activities"][0]
    assert (a["date"], a["serviceType"], a["clientId"], a["siteId"]) == (
        target, "preventive", "client-aguila", "site-aguila-norte"), a
    assert a["responsibleIds"] == ["responsible-maria"], a
    assert a["observations"] == "Creada por flujo 1", a
    # alta tambien desde el boton "Nueva actividad" (fecha por defecto)
    # persistencia: recarga y sigue ahi
    p.reload(wait_until="load")
    f.wait_ready()
    expect(f.cards_in(target)).to_have_count(1, timeout=T)
    expect(f.cards_in(target).first).to_contain_text(CLIENT_AGUILA)
    expect(f.cards_in(target).first).to_have_attribute("data-service-code", "MP")


def flow_2_editar(f: Flow):
    p = f.page
    f.open(base_activities())
    f.open_drawer("a1")
    p.get_by_role("button", name="Editar tarjeta").click()
    expect(p.locator("#activityDialog")).to_be_visible(timeout=T)
    p.select_option("#activityServiceType", "corrective")
    p.select_option("#activityStatus", "confirmed")
    p.fill("#activityObservations", "Observacion editada")
    p.locator("#saveActivityButton").click()
    expect(p.locator("#activityDialog")).not_to_be_visible(timeout=T)
    expect(f.card("a1")).to_have_attribute("data-service-code", "MC", timeout=T)
    f.wait_saved()
    st = f.wait_state(
        lambda s: next(x for x in s["activities"] if x["id"] == "a1")["status"] == "confirmed",
        "a1 confirmada")
    a1 = next(x for x in st["activities"] if x["id"] == "a1")
    assert a1["serviceType"] == "corrective" and a1["observations"] == "Observacion editada", a1
    # cambio de estado desde el panel de detalle
    f.close_drawer()
    f.open_drawer("a2")
    p.select_option("#drawerStatusSelect", "completed")
    p.get_by_role("button", name="Aplicar estado").click()
    st = f.wait_state(
        lambda s: next(x for x in s["activities"] if x["id"] == "a2")["status"] == "completed",
        "a2 terminada")
    expect(f.card("a2")).to_have_class(re.compile(r"completed"), timeout=T)


def drag_to_day(f: Flow, aid: str, date: str):
    f.card(aid).drag_to(f.cell(date))
    expect(f.page.locator("#dropActionDialog")).to_be_visible(timeout=T)


def flow_3_mover_duplicar_ampliar(f: Flow):
    p = f.page
    f.open(base_activities())
    # Mover por arrastre
    drag_to_day(f, "a1", "2026-10-14")
    p.locator("#dropMoveButton").click()
    expect(f.cards_in("2026-10-14")).to_have_count(1, timeout=T)
    expect(f.cell("2026-10-06").locator(".activity-card")).to_have_count(0)
    st = f.wait_state(lambda s: next(x for x in s["activities"] if x["id"] == "a1")["date"] == "2026-10-14",
                      "a1 movida por arrastre")
    # Alternativa sin arrastre: detalle > Mover · Duplicar · Ampliar
    f.open_drawer("a1")
    p.get_by_role("button", name="Mover · Duplicar · Ampliar").click()
    expect(p.locator("#activityDateActionDialog")).to_be_visible(timeout=T)
    p.fill("#activityDateActionDate", "2026-10-15")
    p.locator("#touchMoveButton").click()
    expect(f.cards_in("2026-10-15")).to_have_count(1, timeout=T)
    f.wait_state(lambda s: next(x for x in s["activities"] if x["id"] == "a1")["date"] == "2026-10-15",
                 "a1 movida sin arrastre")
    f.close_drawer()
    # Duplicar por arrastre
    n_before = len(f.state()["activities"])
    drag_to_day(f, "a2", "2026-10-16")
    p.locator("#dropDuplicateButton").click()
    expect(f.cards_in("2026-10-16")).to_have_count(1, timeout=T)
    f.dismiss_drawer()  # la app abre el detalle de la copia
    st = f.wait_state(lambda s: len(s["activities"]) == n_before + 1, "duplicado creado")
    dup = [x for x in st["activities"] if x["date"] == "2026-10-16"][0]
    assert dup["id"] != "a2" and dup["status"] == "scheduled" and dup["clientId"] == "client-sol", dup
    assert not dup.get("seriesId"), dup
    expect(f.cards_in("2026-10-07")).to_have_count(1)  # el original sigue
    # Ampliar por arrastre
    drag_to_day(f, "a4", "2026-10-13")
    p.locator("#dropExtendButton").click()
    if p.locator("#seriesRangeDialog").is_visible():
        p.locator("#seriesRangeExtendButton").click()
    expect(f.cards_in("2026-10-13")).to_have_count(1, timeout=T)
    f.dismiss_drawer()
    st = f.wait_state(lambda s: len(s["activities"]) == n_before + 2, "ampliacion creada")
    ext = [x for x in st["activities"] if x["date"] == "2026-10-13"][0]
    orig = next(x for x in st["activities"] if x["id"] == "a4")
    assert orig["date"] == "2026-10-09", orig
    assert ext["seriesId"] and ext["seriesId"] == orig["seriesId"], (ext, orig)
    expect(f.cards_in("2026-10-09")).to_have_count(1)


def flow_4_seleccion_multiple_y_deshacer(f: Flow):
    p = f.page
    f.open(base_activities())
    f.card("a1").locator("input.activity-select").click()
    expect(p.locator("#selectionBar")).to_be_visible(timeout=T)
    # Ctrl+clic sobre otra tarjeta
    f.card("a2").click(modifiers=["Control"])
    expect(p.locator("#selectionCount")).to_contain_text("2", timeout=T)
    expect(f.card("a2")).to_have_class(re.compile(r"selected"))
    p.locator("#bulkStatusButton").click()
    expect(p.locator("#bulkStatusDialog")).to_be_visible(timeout=T)
    p.select_option("#bulkStatusValue", "confirmed")
    p.locator("#bulkStatusForm button[type=submit]").click()
    st = f.wait_state(
        lambda s: {x["id"]: x["status"] for x in s["activities"]}.get("a1") == "confirmed"
        and {x["id"]: x["status"] for x in s["activities"]}.get("a2") == "confirmed",
        "a1 y a2 confirmadas")
    others = {x["id"]: x["status"] for x in st["activities"]}
    assert others["a4"] == "scheduled", others
    undo = p.locator("#toastRegion button", has_text="Deshacer")
    expect(undo).to_be_visible(timeout=T)
    undo.click()
    st = f.wait_state(
        lambda s: {x["id"]: x["status"] for x in s["activities"]}.get("a1") == "scheduled"
        and {x["id"]: x["status"] for x in s["activities"]}.get("a2") == "scheduled",
        "estados revertidos por Deshacer")


def flow_5_pendiente(f: Flow):
    p = f.page
    f.open(base_activities())
    f.open_drawer("a1")
    p.get_by_role("button", name="Enviar a Pendiente").click()
    expect(p.locator("#quarantineDialog")).to_be_visible(timeout=T)
    p.locator("#confirmQuarantineButton").click()
    st = f.wait_state(
        lambda s: next(x for x in s["activities"] if x["id"] == "a1")["planningBucket"] == "quarantine",
        "a1 en Pendiente")
    a1 = next(x for x in st["activities"] if x["id"] == "a1")
    assert a1["date"] is None and a1["status"] == "to_schedule", a1
    expect(f.card("a1")).to_have_count(0)
    expect(p.locator("#quarantineCount")).to_have_text("1", timeout=T)
    f.close_drawer()
    p.locator("#quarantineTab").click()
    qcard = p.locator('#catalogList .quarantine-card[data-activity-id="a1"]')
    expect(qcard).to_have_count(1, timeout=T)
    qcard.locator("button.quick-open").click()
    expect(p.locator("#detailDrawer")).to_be_visible(timeout=T)
    p.locator("#drawerBody").get_by_role("button", name="Asignar fecha").click()
    expect(p.locator("#quarantineAssignDialog")).to_be_visible(timeout=T)
    p.fill("#quarantineAssignDate", "2026-10-14")
    p.locator("#confirmQuarantineAssignButton").click()
    st = f.wait_state(
        lambda s: next(x for x in s["activities"] if x["id"] == "a1")["date"] == "2026-10-14",
        "a1 con fecha de vuelta")
    a1 = next(x for x in st["activities"] if x["id"] == "a1")
    assert a1["planningBucket"] == "calendar" and a1["status"] == "scheduled", a1
    expect(f.cards_in("2026-10-14")).to_have_count(1, timeout=T)
    expect(p.locator("#quarantineCount")).to_have_text("0", timeout=T)


def flow_6_filtros(f: Flow):
    p = f.page
    f.open(base_activities())
    assert f.visible_ids() == ["a1", "a2", "a3", "a4"], f.visible_ids()
    # responsable
    p.locator("#filterButton").click()
    expect(p.locator("#filterDialog")).to_be_visible(timeout=T)
    p.locator('input[name="filter-responsibles"][value="responsible-maria"]').check()
    p.locator("#filterForm button[type=submit]").click()
    expect(p.locator("#filterDialog")).not_to_be_visible(timeout=T)
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(2, timeout=T)
    assert f.visible_ids() == ["a1", "a3"], f.visible_ids()
    expect(p.locator("#filterChips")).to_contain_text(RESP_MARIA)
    p.locator("#clearFiltersButton").click()
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(4, timeout=T)
    # cliente
    p.locator("#filterButton").click()
    expect(p.locator("#filterDialog")).to_be_visible(timeout=T)
    p.locator('input[name="filter-clients"][value="client-sol"]').check()
    p.locator("#filterForm button[type=submit]").click()
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(2, timeout=T)
    assert f.visible_ids() == ["a2", "a4"], f.visible_ids()
    p.locator("#clearFiltersButton").click()
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(4, timeout=T)
    assert p.locator("#filterCount").inner_text().strip() in ("0", ""), p.locator("#filterCount").inner_text()
    expect(p.locator("#filterChips .chip, #filterChips button")).to_have_count(0, timeout=T)


def flow_7_busqueda(f: Flow):
    p = f.page
    f.open(base_activities())
    p.fill("#globalSearch", "Sol Sur")
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(2, timeout=T)
    assert f.visible_ids() == ["a2", "a4"], f.visible_ids()
    p.fill("#globalSearch", "Obs A3")  # busca en observaciones
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(1, timeout=T)
    assert f.visible_ids() == ["a3"], f.visible_ids()
    p.fill("#globalSearch", "zzz-sin-resultados")
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(0, timeout=T)
    p.fill("#globalSearch", "")
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(4, timeout=T)


def flow_8_respaldo(f: Flow):
    p = f.page
    f.open(base_activities())
    f.open_menu("Gestionar")
    with p.expect_download(timeout=T) as dl:
        p.locator("#backupButton").click()
    download = dl.value
    assert download.suggested_filename.endswith(".json"), download.suggested_filename
    assert "respaldo-cronograma" in download.suggested_filename, download.suggested_filename
    backup_path = Path(download.path())
    envelope = json.loads(backup_path.read_text(encoding="utf-8"))
    assert envelope["format"] == "calendario-hvac-siys-backup", envelope.get("format")
    assert envelope["formatVersion"] == 1 and envelope["channel"] == "local"
    assert len(envelope["document"]["activities"]) == 4
    saved_copy = backup_path.with_name("respaldo-flujo8.json")
    saved_copy.write_bytes(backup_path.read_bytes())
    # Borrar y empezar de cero (exige REINICIAR; descarga otra copia)
    f.open_menu("Gestionar")
    p.locator("#resetDataButton").click()
    expect(p.locator("#resetDataDialog")).to_be_visible(timeout=T)
    p.fill("#resetConfirmation", "REINICIAR")
    with p.expect_download(timeout=T) as dl2:
        p.locator("#resetDataForm button[type=submit]").click()
    assert dl2.value.suggested_filename.endswith(".json")
    expect(p.locator("#resetDataDialog")).not_to_be_visible(timeout=T)
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(0, timeout=T)
    f.wait_state(lambda s: len(s["activities"]) == 0 and s["catalog"]["clients"] == [], "datos borrados")
    # Recuperar la copia
    f.open_menu("Gestionar")
    p.locator("#restoreButton").click()
    p.locator("#restoreFileInput").set_input_files(str(saved_copy))
    expect(p.locator("#restoreDialog")).to_be_visible(timeout=T)
    expect(p.locator("#restoreSummary")).to_contain_text("Respaldo versionado")
    p.locator("#restoreForm button[type=submit]").click()
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(4, timeout=T)
    f.wait_saved()
    st = f.wait_state(lambda s: len(s["activities"]) == 4, "datos restaurados")
    assert len(st["catalog"]["clients"]) == 2 and len(st["catalog"]["responsibles"]) == 2
    assert st["calendarMeta"]["name"] == "Flujos QA"
    p.reload(wait_until="load")
    f.wait_ready()
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(4, timeout=T)


def flow_9_tema(f: Flow):
    p = f.page
    f.open(base_activities())
    html = p.locator("html")
    seen = {}
    for _ in range(3):  # ciclo: Sistema -> Claro -> Oscuro -> Sistema
        f.open_menu("Configuración")
        p.locator("#themeButton").click()
        label = p.locator("#themeButton strong").inner_text().strip()
        seen[label] = html.get_attribute("data-theme")
    assert seen.get("Tema: Claro") == "light", seen
    assert seen.get("Tema: Oscuro") == "dark", seen
    assert "Tema: Sistema" in seen, seen
    # tras el ciclo completo esta en Sistema; Sistema -> Claro -> Oscuro y persiste al recargar
    for _ in range(2):
        f.open_menu("Configuración")
        p.locator("#themeButton").click()
    expect(p.locator("#themeButton strong")).to_have_text("Tema: Oscuro", timeout=T)
    expect(html).to_have_attribute("data-theme", "dark", timeout=T)
    p.reload(wait_until="load")
    f.wait_ready()
    expect(html).to_have_attribute("data-theme", "dark", timeout=T)


def flow_10_navegacion_y_pila(f: Flow):
    p = f.page
    acts = base_activities() + [
        act(f"o{i}", "2026-10-13", "aguila" if i % 2 else "sol", "preventive", "scheduled", f"Overflow {i}")
        for i in range(5)
    ]
    f.open(acts)
    title = p.locator("#monthTitle")
    expect(title).to_contain_text("octubre", ignore_case=True, timeout=T)
    expect(title).to_contain_text("2026")
    p.locator("#nextMonthButton").click()
    expect(title).to_contain_text("noviembre", ignore_case=True, timeout=T)
    expect(p.locator('#calendarGrid .day-cell[data-date="2026-11-10"]')).to_have_count(1)
    p.locator("#previousMonthButton").click()
    p.locator("#previousMonthButton").click()
    expect(title).to_contain_text("septiembre", ignore_case=True, timeout=T)
    p.locator("#nextMonthButton").click()
    expect(title).to_contain_text("octubre", ignore_case=True, timeout=T)
    # Hoy: mes actual segun el reloj del navegador en Bogota
    today = p.evaluate(
        "() => new Date().toLocaleDateString('en-CA', {timeZone: 'America/Bogota'})")
    p.locator("#todayButton").click()
    expect(p.locator(f'#calendarGrid .day-cell[data-date="{today}"]')).to_have_count(1, timeout=T)
    # volver a octubre para la pila de desborde
    while "octubre" not in title.inner_text().lower():
        (p.locator("#previousMonthButton") if today > "2026-10-31" else p.locator("#nextMonthButton")).click()
        p.wait_for_timeout(50)
    day = "2026-10-13"
    expect(f.cards_in(day)).to_have_count(3, timeout=T)
    overflow = f.cell(day).locator("button.day-overflow")
    expect(overflow).to_have_attribute("data-additional-count", "2")
    overflow.click()
    expect(p.locator("#detailDrawer")).to_be_visible(timeout=T)
    expect(p.locator("#drawerBody .activity-card")).to_have_count(5, timeout=T)


def flow_11_movil(f: Flow):
    p = f.page
    f.open(base_activities())  # desktop-size load then resize is not representative: reload below
    p.set_viewport_size({"width": 390, "height": 844})
    p.reload(wait_until="load")
    f.wait_ready()
    expect(p.locator("#mobileAgenda")).to_be_visible(timeout=T)
    expect(p.locator("#mobileAgendaTitle")).to_contain_text("octubre", ignore_case=True)
    expect(p.locator("#mobileAgendaList .activity-card")).to_have_count(1, timeout=T)  # a1 (06-oct)
    expect(p.locator("#mobileAgendaList .activity-card").first).to_contain_text(CLIENT_AGUILA)
    p.locator("#mobileNextDayButton").click()
    expect(p.locator("#mobileAgendaList .activity-card")).to_have_count(1, timeout=T)
    expect(p.locator("#mobileAgendaList .activity-card").first).to_contain_text(CLIENT_SOL)
    p.locator("#mobileMoreButton").click()
    expect(p.locator("#mobileMoreButton")).to_have_attribute("aria-expanded", "true", timeout=T)
    expect(p.locator("#advancedActions")).to_be_visible()
    expect(p.locator("#toggleCatalogButton")).to_be_visible()
    expect(p.locator("details.action-menu summary", has_text="Gestionar")).to_be_visible()
    expect(p.locator("details.action-menu summary", has_text="Compartir")).to_be_visible()
    p.locator("#toggleCatalogButton").click()
    expect(p.locator("#catalogPanel")).to_be_visible(timeout=T)
    dims = p.evaluate("() => ({v: document.documentElement.clientWidth, d: document.documentElement.scrollWidth})")
    assert dims["d"] <= dims["v"], dims


FLOWS = [
    ("01_crear_actividad_y_persistencia", flow_1_crear_y_persistir),
    ("02_editar_actividad", flow_2_editar),
    ("03_mover_duplicar_ampliar", flow_3_mover_duplicar_ampliar),
    ("04_seleccion_multiple_estado_deshacer", flow_4_seleccion_multiple_y_deshacer),
    ("05_bandeja_pendiente", flow_5_pendiente),
    ("06_filtros", flow_6_filtros),
    ("07_busqueda_global", flow_7_busqueda),
    ("08_respaldo_borrar_restaurar", flow_8_respaldo),
    ("09_tema", flow_9_tema),
    ("10_navegacion_meses_y_pila", flow_10_navegacion_y_pila),
    ("11_vista_movil", flow_11_movil),
]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--html", required=True, type=Path)
    parser.add_argument("--artifacts", type=Path, default=None)
    parser.add_argument("--only", default=None, help="prefijo de flujo, p.ej. 03")
    args = parser.parse_args()
    if args.artifacts:
        args.artifacts.mkdir(parents=True, exist_ok=True)

    results = []
    all_page_errors: list[str] = []
    all_console_errors: list[str] = []
    started = time.time()
    with tempfile.TemporaryDirectory(prefix="siys-ui-flows-") as tmp:
        tmp_dir = Path(tmp)
        html_path = write_offline_html(args.html, tmp_dir / "index.html")
        version_match = re.search(r'export const WEB_VERSION = "([^"]+)"', html_path.read_text(encoding="utf-8"))
        version = version_match.group(1) if version_match else "0.0.0"
        (tmp_dir / "seed.html").write_text("<!doctype html><title>seed</title>", encoding="utf-8")
        with sync_playwright() as pw:
            try:
                browser = pw.chromium.launch(channel="chrome", headless=True)
            except Exception:
                browser = pw.chromium.launch(headless=True)
            for name, fn in FLOWS:
                if args.only and not name.startswith(args.only):
                    continue
                t0 = time.time()
                flow = Flow(browser, tmp_dir, html_path.as_uri(), (tmp_dir / "seed.html").as_uri(), version)
                status, detail = "PASS", ""
                try:
                    fn(flow)
                except Exception as exc:  # noqa: BLE001
                    status = "FAIL"
                    detail = f"{type(exc).__name__}: {str(exc).splitlines()[0] if str(exc) else ''}"
                    if args.artifacts:
                        try:
                            flow.page.screenshot(path=str(args.artifacts / f"{name}.png"))
                            (args.artifacts / f"{name}.trace.txt").write_text(traceback.format_exc(), encoding="utf-8")
                        except Exception:  # noqa: BLE001
                            pass
                    else:
                        detail += " | " + traceback.format_exc().strip().splitlines()[-3].strip()
                try:
                    assert_browser_network_guard_clean(flow.blocked)
                except AssertionError as exc:
                    status, detail = "FAIL", f"{detail} red: {exc}".strip()
                if flow.page_errors or flow.console_errors:
                    all_page_errors += [f"[{name}] {e}" for e in flow.page_errors]
                    all_console_errors += [f"[{name}] {e}" for e in flow.console_errors]
                results.append({
                    "flow": name, "status": status, "detail": detail,
                    "seconds": round(time.time() - t0, 1),
                    "page_errors": flow.page_errors, "console_errors": flow.console_errors,
                })
                flow.close()
            browser.close()

    failed = [r for r in results if r["status"] == "FAIL"]
    summary = {
        "html": str(args.html),
        "web_version": version,
        "result": "FAIL" if failed or all_page_errors or all_console_errors else "PASS",
        "flows": results,
        "page_errors": all_page_errors,
        "console_errors": all_console_errors,
        "total_seconds": round(time.time() - started, 1),
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 1 if summary["result"] == "FAIL" else 0


if __name__ == "__main__":
    sys.exit(main())
