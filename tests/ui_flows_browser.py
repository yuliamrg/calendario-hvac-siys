"""Prueba Playwright de flujos de uso reales de SIYS Sync (red de seguridad de refactor).

Uso: python tests/ui_flows_browser.py --html dist/index.html [--artifacts <dir>]
Cada flujo corre en un contexto de navegador nuevo (perfil limpio, sin red externa),
con la misma semilla de catalogo en IndexedDB. Salida: un JSON con el resultado por flujo.
Exit code != 0 si algun flujo falla o hay errores JS inesperados.

Flujos 12+ (exportaciones, importaciones, respaldos) fijan el reloj del navegador
(2026-10-06T15:00:00Z) para que sus artefactos sean comparables entre ejecuciones:
  --compare-artifacts <dir>   guarda CSV, PNG (+ pixeles), xlsx (+ celdas), JSON normalizado
  --diff-artifacts <A> <B>    compara dos carpetas generadas con lo anterior (sin navegador)
Un flujo puede lanzar Skip("motivo") y queda como SKIP (no cuenta como fallo).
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
    # el debounce no pierde lo escrito: Enter y salir del campo aplican la consulta
    p.fill("#globalSearch", "Obs A3")
    p.press("#globalSearch", "Enter")
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(1, timeout=T)
    p.fill("#globalSearch", "Sol Sur")
    p.locator("#todayButton").focus()
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(2, timeout=T)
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


# ---------------------------------------------------------------- flujos 12+
# Cobertura de exportaciones, importaciones y respaldos (equivalencia de refactor).
# Reloj fijo del navegador para que los artefactos sean comparables entre ejecuciones.

FIXED_NOW = "2026-10-06T15:00:00Z"  # 10:00 en Bogota
FIXED_TODAY = "2026-10-06"
CSV_MONTH_HEADER = [
    "Fecha", "Cliente", "Sede", "Ciudad", "Responsables nómina", "Responsables contratistas",
    "Tipo de servicio", "Estado", "Observaciones", "ID actividad", "ID serie",
]
CSV_PENDING_HEADER = [
    "Fecha", "Bandeja", "Cliente", "Sede", "Ciudad", "Responsables nómina",
    "Responsables contratistas", "Tipo de servicio", "Estado", "Observaciones", "ID actividad",
]
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
VOLATILE_KEYS = {
    "at", "updatedAt", "createdAt", "savedAt", "exportedAt", "lastBackupAt", "importedAt",
    "lastModified", "sha256", "fileSize",
}
UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
TEAL, ORANGE = (0x58, 0xA2, 0x9A), (0xED, 0x7D, 0x31)  # acentos de nomina / contratista


class Skip(Exception):
    """Flujo no automatizable de forma fiable (el mensaje lleva el motivo concreto)."""


def rich_activities() -> list[dict]:
    """Semilla de los flujos 12+: octubre, un mixto, uno fuera de mes y 2 pendientes."""
    a5 = act("a5", "2026-10-20", "aguila", "preventive", "scheduled", 'Obs, "A5" con coma y comillas')
    a5["responsibleIds"] = ["responsible-maria", "responsible-luis"]
    n1 = act("n1", "2026-11-03", "sol", "corrective", "scheduled", "Obs N1 noviembre")
    q1 = act("q1", None, "aguila", "preventive", "to_schedule", "Pend Q1", bucket="quarantine")
    q2 = act("q2", None, "sol", "corrective", "to_schedule", "Pend Q2", bucket="quarantine")
    q1["updatedAt"] = "2026-10-02T10:00:00.000Z"
    q2["updatedAt"] = "2026-10-03T10:00:00.000Z"
    return base_activities() + [a5, n1, q1, q2]


def fix_clock(f: Flow):
    f.context.clock.set_fixed_time(FIXED_NOW)


def normalize_json(value) -> str:
    """Quita campos volatiles (timestamps, hashes) y numera los UUID por orden de aparicion."""
    def strip(node):
        if isinstance(node, dict):
            return {k: strip(v) for k, v in node.items() if k not in VOLATILE_KEYS}
        if isinstance(node, list):
            return [strip(v) for v in node]
        return node
    text = json.dumps(strip(value), ensure_ascii=False, indent=2, sort_keys=True)
    seen: dict[str, str] = {}
    return UUID_RE.sub(lambda m: seen.setdefault(m.group(0), f"<uuid-{len(seen) + 1}>"), text)


def normalized_state(f: Flow) -> bytes:
    return normalize_json(f.state()).encode("utf-8")


def png_info(data: bytes) -> dict:
    import hashlib
    import io

    from PIL import Image
    assert data[:8] == PNG_SIGNATURE, "firma PNG invalida"
    assert data[12:16] == b"IHDR", "falta IHDR"
    width = int.from_bytes(data[16:20], "big")
    height = int.from_bytes(data[20:24], "big")
    assert width > 0 and height > 0, (width, height)
    image = Image.open(io.BytesIO(data))
    image.load()  # decodificacion completa: PNG realmente valido
    assert image.size == (width, height), (image.size, width, height)
    rgba = image.convert("RGBA")
    return {
        "width": width, "height": height,
        "pixel_sha256": hashlib.sha256(rgba.tobytes()).hexdigest(),
        "image": rgba,
    }


def png_meta(info: dict) -> dict:
    return {k: v for k, v in info.items() if k != "image"}


def count_color(image, rgb: tuple[int, int, int]) -> int:
    return sum(1 for px in image.getdata() if px[:3] == rgb and px[3] == 255)


def xlsx_dump(path: Path) -> dict:
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=False)
    return {
        ws.title: [[("" if c.value is None else str(c.value)) for c in row] for row in ws.iter_rows()]
        for ws in wb.worksheets
    }


def save_artifact(f: Flow, filename: str, data: bytes, sidecar=None):
    """Guarda el artefacto (solo con --compare-artifacts) bajo <dir>/<flujo>/."""
    directory = getattr(f, "artifact_dir", None)
    if not directory:
        return
    target = Path(directory) / f.flow_name
    target.mkdir(parents=True, exist_ok=True)
    (target / filename).write_bytes(data)
    if sidecar is not None:
        (target / f"{filename}.meta.json").write_text(
            json.dumps(sidecar, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")


def save_json_artifact(f: Flow, filename: str, value):
    save_artifact(f, filename, json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8"))


def grab(f: Flow, trigger):
    """Dispara una descarga y devuelve (nombre sugerido, bytes)."""
    with f.page.expect_download(timeout=T) as dl:
        trigger()
    download = dl.value
    return download.suggested_filename, Path(download.path()).read_bytes()


def share(f: Flow, button_id: str):
    """Compartir > <boton>."""
    def _click():
        f.open_menu("Compartir")
        f.page.locator(f"#{button_id}").click()
    return _click


def parse_csv(data: bytes) -> list[list[str]]:
    import csv
    import io
    assert data.startswith(b"\xef\xbb\xbf"), "falta BOM UTF-8"
    return list(csv.reader(io.StringIO(data.decode("utf-8-sig"), newline="")))


def wait_audit(f: Flow, action: str):
    return f.wait_state(lambda s: any(a.get("action") == action for a in s.get("audit", [])),
                        f"auditoria {action}")


def import_stats(page, container: str) -> dict[str, int]:
    pairs = page.eval_on_selector_all(
        f"{container} .import-stat",
        "els => els.map(e => [e.querySelector('span').textContent.trim(),"
        " e.querySelector('strong').textContent.trim()])")
    return {label: int(value) for label, value in pairs}


def click_undo(f: Flow):
    undo = f.page.locator("#toastRegion button", has_text="Deshacer").last
    expect(undo).to_be_visible(timeout=T)
    undo.click()


def flow_12_csv_mes(f: Flow):
    p = f.page
    fix_clock(f)
    f.open(rich_activities())
    name, data = grab(f, share(f, "exportCsvButton"))
    assert re.fullmatch(r"2026-10_programacion_.+\.csv", name), name
    rows = parse_csv(data)
    assert rows[0] == CSV_MONTH_HEADER, rows[0]
    sede_a = ["Sede Águila Norte", "Pereira"]
    sol = [CLIENT_SOL, "Sede Sol Sur", "Cali"]
    expected = [
        ["2026-10-06", CLIENT_AGUILA, *sede_a, RESP_MARIA, "",
         "Mantenimiento preventivo", "Programada", "Obs A1", "a1", ""],
        ["2026-10-07", *sol, "", RESP_LUIS, "Mantenimiento correctivo", "Programada", "Obs A2", "a2", ""],
        ["2026-10-08", CLIENT_AGUILA, *sede_a, RESP_MARIA, "",
         "Diagnóstico", "Confirmada", "Obs A3", "a3", ""],
        ["2026-10-09", *sol, "", RESP_LUIS, "Mantenimiento preventivo", "Programada", "Obs A4", "a4", ""],
        ["2026-10-20", CLIENT_AGUILA, *sede_a, RESP_MARIA, RESP_LUIS,
         "Mantenimiento preventivo", "Programada", 'Obs, "A5" con coma y comillas', "a5", ""],
    ]
    assert rows[1:] == expected, f"filas CSV distintas:\n{rows[1:]}\n{expected}"
    save_artifact(f, name, data)
    wait_audit(f, "csv_exported")
    # contrato documentado: el CSV NO aplica los filtros visibles
    p.fill("#globalSearch", "Sol Sur")
    # la cuadricula de octubre muestra tambien 1-8 nov: n1 (3-nov) es visible
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(3, timeout=T)
    assert f.visible_ids() == ["a2", "a4", "n1"], f.visible_ids()
    name2, data2 = grab(f, share(f, "exportCsvButton"))
    assert name2 == name and data2 == data, "el CSV con busqueda activa difiere del CSV completo"
    p.fill("#globalSearch", "")
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(6, timeout=T)
    p.locator("#filterButton").click()
    expect(p.locator("#filterDialog")).to_be_visible(timeout=T)
    p.locator('input[name="filter-responsibles"][value="responsible-maria"]').check()
    p.locator("#filterForm button[type=submit]").click()
    expect(p.locator("#filterDialog")).not_to_be_visible(timeout=T)
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(3, timeout=T)
    name3, data3 = grab(f, share(f, "exportCsvButton"))
    assert data3 == data, "el CSV con filtro de responsable difiere del CSV completo"
    expect(p.locator("#toastRegion")).to_contain_text("descargado", timeout=T)


def flow_13_csv_pendientes(f: Flow):
    p = f.page
    fix_clock(f)
    f.open(rich_activities())
    name, data = grab(f, share(f, "exportQuarantineCsvButton"))
    assert re.fullmatch(r"pendientes_.+\.csv", name), name
    rows = parse_csv(data)
    assert rows[0] == CSV_PENDING_HEADER, rows[0]
    expected = [
        ["", "Pendiente", CLIENT_AGUILA, "Sede Águila Norte", "Pereira", RESP_MARIA, "",
         "Mantenimiento preventivo", "Por programar", "Pend Q1", "q1"],
        ["", "Pendiente", CLIENT_SOL, "Sede Sol Sur", "Cali", "", RESP_LUIS,
         "Mantenimiento correctivo", "Por programar", "Pend Q2", "q2"],
    ]
    assert rows[1:] == expected, f"filas CSV pendientes distintas:\n{rows[1:]}\n{expected}"
    save_artifact(f, name, data)
    wait_audit(f, "quarantine_csv_exported")
    expect(p.locator("#toastRegion")).to_contain_text("pendientes descargado", timeout=T)
    # buildQuarantineCsv tampoco aplica la busqueda activa
    p.fill("#globalSearch", "Pend Q1")
    p.press("#globalSearch", "Enter")  # Enter aplica la busqueda sin esperar al debounce
    _, data2 = grab(f, share(f, "exportQuarantineCsvButton"))
    assert data2 == data, "el CSV de pendientes cambia con la busqueda activa"


def flow_14_png(f: Flow):
    p = f.page
    fix_clock(f)
    f.open(rich_activities())
    # --- imagen del mes
    name, month_full = grab(f, share(f, "exportImageButton"))
    assert re.fullmatch(r"2026-10_cronograma_.+\.png", name), name
    info_full = png_info(month_full)
    assert info_full["width"] == 1680 * 2, info_full["width"]
    assert count_color(info_full["image"], TEAL) > 0 and count_color(info_full["image"], ORANGE) > 0
    assert info_full["image"].getpixel((10, 10))[:3] == (0x4F, 0x7D, 0x32)  # cabecera tema claro
    save_artifact(f, name, month_full, png_meta(info_full))
    wait_audit(f, "png_exported")
    p.fill("#globalSearch", "Sol Sur")  # respeta filtros: sin tarjetas de nomina
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(3, timeout=T)
    name_f, month_filt = grab(f, share(f, "exportImageButton"))
    info_filt = png_info(month_filt)
    assert info_filt["pixel_sha256"] != info_full["pixel_sha256"]
    assert count_color(info_filt["image"], TEAL) == 0, "la imagen filtrada aun trae tarjetas de nomina"
    assert count_color(info_filt["image"], ORANGE) > 0
    save_artifact(f, "filtrado_" + name_f, month_filt, png_meta(info_filt))
    # --- imagen del dia (dialogo que pide fecha)
    p.fill("#globalSearch", "")
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(6, timeout=T)
    f.open_menu("Compartir")
    p.locator("#exportDayImageButton").click()
    expect(p.locator("#dayExportDialog")).to_be_visible(timeout=T)
    expect(p.locator("#dayExportDate")).to_have_value(FIXED_TODAY)
    p.fill("#dayExportDate", "2026-10-07")
    name_d, day_full = grab(f, lambda: p.locator("#dayExportForm button[type=submit]").click())
    assert re.fullmatch(r"2026-10-07_actividades_.+\.png", name_d), name_d
    expect(p.locator("#dayExportDialog")).not_to_be_visible(timeout=T)
    info_day = png_info(day_full)
    assert info_day["width"] == 1320 * 2, info_day["width"]
    assert count_color(info_day["image"], ORANGE) > 0  # a2 (contratista)
    save_artifact(f, name_d, day_full, png_meta(info_day))
    wait_audit(f, "day_png_exported")
    p.fill("#globalSearch", "Obs A1")  # el dia respeta la busqueda: 7-oct queda vacio
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(1, timeout=T)
    f.open_menu("Compartir")
    p.locator("#exportDayImageButton").click()
    expect(p.locator("#dayExportDialog")).to_be_visible(timeout=T)
    p.fill("#dayExportDate", "2026-10-07")
    _, day_filt = grab(f, lambda: p.locator("#dayExportForm button[type=submit]").click())
    info_day_f = png_info(day_filt)
    assert info_day_f["height"] < info_day["height"], (info_day_f["height"], info_day["height"])
    assert count_color(info_day_f["image"], ORANGE) == 0
    save_artifact(f, "filtrado_" + name_d, day_filt, png_meta(info_day_f))
    # --- imagen de pendientes
    p.fill("#globalSearch", "")
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(6, timeout=T)
    name_q, pend_full = grab(f, share(f, "exportQuarantineImageButton"))
    assert re.fullmatch(r"pendientes_.+\.png", name_q), name_q
    info_q = png_info(pend_full)
    assert info_q["width"] == 1320 * 2
    save_artifact(f, name_q, pend_full, png_meta(info_q))
    wait_audit(f, "quarantine_png_exported")
    p.fill("#globalSearch", "Pend Q1")
    expect(p.locator("#calendarGrid .activity-card")).to_have_count(0, timeout=T)
    _, pend_filt = grab(f, share(f, "exportQuarantineImageButton"))
    info_qf = png_info(pend_filt)
    assert info_qf["height"] < info_q["height"], (info_qf["height"], info_q["height"])
    save_artifact(f, "filtrado_" + name_q, pend_filt, png_meta(info_qf))


def programming_rows():
    import datetime as dt
    CAL, PEN = "Calendario", "Pendiente"
    return [
        # FechaInicio, FechaFin, Bandeja, Cliente, Sede, Ciudad, Responsables, TipoServicio, Estado, Obs, IncluirNoLaborables
        [dt.datetime(2026, 10, 20), None, CAL, CLIENT_AGUILA, "Sede Águila Norte", "Pereira",
         RESP_MARIA, "preventive", "scheduled", "Import fila 1", "No"],
        ["2026-10-21", "2026-10-22", CAL, CLIENT_SOL, "Sede Sol Sur", "Cali",
         RESP_LUIS, "Mantenimiento correctivo", "Programada", "Import rango 2", "No"],
        [None, None, PEN, CLIENT_AGUILA, "Sede Águila Norte", "Pereira",
         RESP_MARIA, "diagnostic", "to_schedule", "Import pendiente 3", "No"],
        ["2026-10-23", None, CAL, "Cliente Inexistente", "Sede Sol Sur", "Cali",
         RESP_LUIS, "preventive", "scheduled", "Import invalida 4", "No"],
        ["2026-10-06", None, CAL, CLIENT_AGUILA, "Sede Águila Norte", "Pereira",
         RESP_MARIA, "preventive", "scheduled", "Obs A1", "No"],  # duplica a1
    ]


def flow_15_plantilla_e_importacion(f: Flow):
    import openpyxl
    p = f.page
    fix_clock(f)
    f.open(rich_activities())
    n_before = len(f.state()["activities"])
    name, data = grab(f, lambda: (f.open_menu("Gestionar"), p.locator("#programmingTemplateButton").click()))
    assert name == "plantilla_programacion_SIYS-Sync.xlsx", name
    tmp = Path(tempfile.mkdtemp(prefix="siys-flow15-"))
    template = tmp / name
    template.write_bytes(data)
    dump = xlsx_dump(template)
    save_artifact(f, name, data, dump)
    assert list(dump) == ["Programacion", "Catalogos", "Instrucciones"], list(dump)
    assert dump["Programacion"][0] == [
        "FechaInicio", "FechaFin", "Bandeja", "Cliente", "Sede", "Ciudad", "Responsables",
        "TipoServicio", "Estado", "Observaciones", "IncluirNoLaborables"], dump["Programacion"][0]
    assert dump["Programacion"][1][0] == FIXED_TODAY and dump["Programacion"][1][2] == "Calendario"
    cat = dump["Catalogos"]
    assert cat[0] == ["Tipo", "Cliente", "Sede", "Ciudad", "Responsable", "Clasificación"], cat[0]
    assert ["Sede", CLIENT_AGUILA, "Sede Águila Norte", "Pereira", "", ""] in cat, cat
    assert ["Responsable", "", "", "Cali", RESP_LUIS, "Contratista"] in cat, cat
    assert ["Responsable", "", "", "Pereira", RESP_MARIA, "Personal de nómina"] in cat, cat
    assert len(cat) == 1 + 2 + 2, len(cat)
    assert dump["Instrucciones"][0] == ["Plantilla de programación HVAC SI&S"]
    # rellenar a partir de la plantilla descargada
    wb = openpyxl.load_workbook(template)
    ws = wb["Programacion"]
    ws.delete_rows(2, ws.max_row)
    for row in programming_rows():
        ws.append(row)
    filled = tmp / "programacion_qa.xlsx"
    wb.save(filled)
    # importar por la UI
    f.open_menu("Gestionar")
    p.locator("#importProgrammingButton").click()
    p.locator("#programmingFileInput").set_input_files(str(filled))
    expect(p.locator("#programmingImportDialog")).to_be_visible(timeout=T)
    expect(p.locator("#programmingImportSummary")).to_contain_text("programacion_qa.xlsx")
    stats = import_stats(p, "#programmingImportStats")
    assert stats == {"Filas válidas": 3, "Filas con error": 1, "Duplicadas": 1,
                     "Fechas no laborables omitidas": 0}, stats
    warnings = p.locator("#programmingImportWarnings").inner_text()
    assert "Cliente no existe en el catálogo" in warnings, warnings
    assert "duplica programación existente" in warnings, warnings
    expect(p.locator("#includeDuplicatesLabel")).to_be_visible()
    expect(p.locator("#applyProgrammingImportButton")).to_be_enabled()
    save_json_artifact(f, "vista_previa_programacion.json", {"stats": stats, "warnings": warnings})
    p.locator("#applyProgrammingImportButton").click()
    expect(p.locator("#programmingImportDialog")).not_to_be_visible(timeout=T)
    st = f.wait_state(lambda s: len(s["activities"]) == n_before + 4, "4 actividades importadas")
    new = [a for a in st["activities"] if str(a["observations"]).startswith("Import ")]
    assert sorted(a["observations"] for a in new) == [
        "Import fila 1", "Import pendiente 3", "Import rango 2", "Import rango 2"], new
    assert len([a for a in st["activities"] if a["observations"] == "Obs A1"]) == 1  # duplicada omitida
    rango = [a for a in new if a["observations"] == "Import rango 2"]
    assert sorted(a["date"] for a in rango) == ["2026-10-21", "2026-10-22"], rango
    assert rango[0]["seriesId"] and rango[0]["seriesId"] == rango[1]["seriesId"], rango
    pend = next(a for a in new if a["observations"] == "Import pendiente 3")
    assert pend["planningBucket"] == "quarantine" and pend["date"] is None, pend
    expect(f.cards_in("2026-10-20")).to_have_count(2, timeout=T)  # a5 + importada
    expect(f.cards_in("2026-10-21")).to_have_count(1, timeout=T)
    expect(f.cards_in("2026-10-22")).to_have_count(1, timeout=T)
    expect(p.locator("#quarantineCount")).to_have_text("3", timeout=T)
    f.wait_saved()
    save_artifact(f, "estado_tras_importar.json", normalized_state(f))
    click_undo(f)  # una sola operacion revierte las 4 tarjetas
    st = f.wait_state(lambda s: len(s["activities"]) == n_before, "importacion deshecha")
    assert st["series"] == [], st["series"]
    assert not any(str(a["observations"]).startswith("Import ") for a in st["activities"])
    expect(f.cards_in("2026-10-21")).to_have_count(0, timeout=T)
    expect(p.locator("#quarantineCount")).to_have_text("2", timeout=T)


def flow_16_combinar_copia(f: Flow):
    p = f.page
    fix_clock(f)
    seeded = base_activities()
    seeded[2]["updatedAt"] = "2026-10-05T10:00:00.000Z"  # a3 con marca: permite el conflicto
    f.open(seeded)
    n_before = len(f.state()["activities"])
    name, data = grab(f, lambda: (f.open_menu("Gestionar"), p.locator("#backupButton").click()))
    envelope = json.loads(data.decode("utf-8"))
    assert envelope["format"] == "calendario-hvac-siys-backup"
    norm_env = json.loads(data.decode("utf-8"))
    norm_env["origin"] = "<origin>"
    save_artifact(f, name, normalize_json(norm_env).encode("utf-8"))
    doc = envelope["document"]
    acts = {a["id"]: a for a in doc["activities"]}
    # a1 mas reciente -> Actualizado; a3 distinto y mas antiguo -> Conflicto;
    # a2, a4 iguales -> Sin cambios; m1 -> Nuevo
    acts["a1"]["observations"] = "Obs A1 desde otra copia"
    acts["a1"]["updatedAt"] = "2099-01-01T00:00:00.000Z"
    acts["a3"]["observations"] = "Obs A3 antigua"
    acts["a3"]["updatedAt"] = "2026-10-01T00:00:00.000Z"
    m1 = json.loads(json.dumps(acts["a4"]))
    m1.update({"id": "m1", "date": "2026-10-22", "observations": "Obs M1 nueva", "history": [],
               "updatedAt": "2099-01-01T00:00:00.000Z"})
    doc["activities"].append(m1)
    other = Path(tempfile.mkdtemp(prefix="siys-flow16-")) / "otra-copia.json"
    other.write_text(json.dumps(envelope, ensure_ascii=False), encoding="utf-8")
    f.open_menu("Gestionar")
    p.locator("#mergeJsonButton").click()
    p.locator("#mergeJsonFileInput").set_input_files(str(other))
    expect(p.locator("#mergeJsonDialog")).to_be_visible(timeout=T)
    expect(p.locator("#mergeJsonSummary")).to_contain_text("otra-copia.json")
    stats = import_stats(p, "#mergeJsonStats")
    assert stats["Nuevos"] == 1 and stats["Actualizados"] == 1 and stats["Conflictos"] == 1, stats
    assert stats["Sin cambios"] >= 2, stats
    warnings = p.locator("#mergeJsonWarnings").inner_text()
    save_json_artifact(f, "vista_previa_combinar.json", {"stats": stats, "warnings": warnings})
    expect(p.locator("#applyMergeJsonButton")).to_be_enabled()
    p.locator("#applyMergeJsonButton").click()
    expect(p.locator("#mergeJsonDialog")).not_to_be_visible(timeout=T)
    st = f.wait_state(lambda s: len(s["activities"]) == n_before + 1, "m1 anadida")
    by = {a["id"]: a for a in st["activities"]}
    assert by["a1"]["observations"] == "Obs A1 desde otra copia", by["a1"]
    assert by["a3"]["observations"] == "Obs A3", by["a3"]  # conflicto: se conserva la actual
    assert by["m1"]["date"] == "2026-10-22"
    expect(f.cards_in("2026-10-22")).to_have_count(1, timeout=T)
    f.wait_saved()
    save_artifact(f, "estado_tras_combinar.json", normalized_state(f))
    click_undo(f)
    st = f.wait_state(lambda s: len(s["activities"]) == n_before, "combinacion deshecha")
    assert {a["id"]: a for a in st["activities"]}["a1"]["observations"] == "Obs A1"


BASE_SHEETS_V1 = {
    "dm_ciudad": [["id", "Zona", "Ciudad"], ["c1", "Eje Cafetero", "Pereira"], ["c2", "Valle", "Cali"]],
    "dm_clientes": [["id", "Nombre"], ["k1", "Cliente Uno SA"], ["k2", "Cliente Dos SA"]],
    "dm_sede": [
        ["id", "Cliente", "Zona", "Ciudad", "Centro comercial", "Nombre", "Dirección", "Ingresos", "Requiere App"],
        ["s1", "Cliente Uno SA", "Eje Cafetero", "Pereira", "CC Uno", "Sede Uno Centro", "Calle 1 # 2-3",
         "Ingreso por porteria", "Necesita App"],
        ["s2", "Cliente Dos SA", "Valle", "Cali", "CC Dos", "Sede Dos Sur", "Carrera 2 # 3-4", "", "No necesita App"],
    ],
    "dm_directorio_siys": [
        ["Nombre", "Empresa", "Tipo", "Ciudad base", "Grupo", "Cobertura", "Alturas", "Cursos"],
        ["Ana Prueba", "SIYS", "Nómina", "Pereira", "Grupo A", "Pereira, Cali", "Si", "Curso X"],
        ["Beto Ejemplo", "Contratista SAS", "Contratista", "Cali", "Grupo B", "Cali", "", ""],
    ],
}


def build_base_workbook(path: Path, sheets: dict):
    import datetime as dt

    import openpyxl
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for title, rows in sheets.items():
        ws = wb.create_sheet(title)
        for row in rows:
            ws.append(row)
    wb.properties.created = dt.datetime(2026, 1, 1)
    wb.properties.modified = dt.datetime(2026, 1, 1)
    wb.save(path)


def import_base_via_ui(f: Flow, path: Path) -> tuple[dict, str]:
    p = f.page
    f.open_menu("Gestionar")
    p.locator("#importBaseButton").click()
    p.locator("#baseFileInput").set_input_files(str(path))
    expect(p.locator("#importDialog")).to_be_visible(timeout=T)
    expect(p.locator("#importFileSummary")).to_contain_text(path.name)
    return import_stats(p, "#importStatGrid"), p.locator("#importDetails").text_content()


def flow_17_base_operativa(f: Flow):
    p = f.page
    fix_clock(f)
    f.open(base_activities())
    name, data = grab(f, lambda: (f.open_menu("Gestionar"), p.locator("#baseTemplateButton").click()))
    assert name == "plantilla_base_operativa_HVAC_SIYS.xlsx", name
    tmp = Path(tempfile.mkdtemp(prefix="siys-flow17-"))
    tpl = tmp / name
    tpl.write_bytes(data)
    dump = xlsx_dump(tpl)
    save_artifact(f, name, data, dump)
    assert list(dump) == ["dm_ciudad", "dm_clientes", "dm_sede", "dm_directorio_siys",
                          "dm_equipo_cronograma", "Instrucciones"], list(dump)
    assert dump["dm_ciudad"][0] == ["id", "Zona", "Ciudad"]
    assert dump["dm_sede"][0] == ["id", "Cliente", "Zona", "Ciudad", "Centro comercial", "Nombre",
                                  "Dirección", "Ingresos", "Requiere App"]
    assert dump["dm_directorio_siys"][0] == ["Nombre", "Empresa", "Tipo", "Ciudad base", "Grupo",
                                             "Cobertura", "Alturas", "Cursos"]
    # importacion 1: todo nuevo
    v1 = tmp / "base_v1.xlsx"
    build_base_workbook(v1, BASE_SHEETS_V1)
    stats, details = import_base_via_ui(f, v1)
    assert stats == {"Nuevos": 8, "Actualizados": 0, "Sin cambios": 0, "Ausentes (no se borran)": 0}, stats
    assert "Sedes" in details and "2 nuevos" in details, details
    p.locator("#applyImportButton").click()
    expect(p.locator("#importDialog")).not_to_be_visible(timeout=T)
    st = f.wait_state(lambda s: any(c["name"] == "Cliente Uno SA" for c in s["catalog"]["clients"]),
                      "base v1 aplicada")
    cat = st["catalog"]
    assert (len(cat["cities"]), len(cat["clients"]), len(cat["sites"]), len(cat["responsibles"])) == (4, 4, 4, 4), cat
    ana = next(r for r in cat["responsibles"] if r["name"] == "Ana Prueba")
    assert ana["responsibleType"] == "payroll" and ana["baseCity"] == "Pereira", ana
    beto = next(r for r in cat["responsibles"] if r["name"] == "Beto Ejemplo")
    assert beto["responsibleType"] == "contractor", beto
    f.wait_saved()
    save_artifact(f, "estado_tras_base_v1.json", normalized_state(f))
    # importacion 2: actualizados / sin cambios / ausentes / nuevos
    v2 = {k: [list(r) for r in rows] for k, rows in BASE_SHEETS_V1.items()}
    v2["dm_clientes"] = [["id", "Nombre"], ["k1", "Cliente Uno SAS"], ["k2", "Cliente Dos SA"],
                         ["k3", "Cliente Tres"]]
    v2["dm_sede"] = [
        v2["dm_sede"][0],
        ["s1", "Cliente Uno SAS", "Eje Cafetero", "Pereira", "CC Uno", "Sede Uno Centro", "Calle 1 # 2-3",
         "Ingreso por porteria", "Necesita App"],
        ["s3", "Cliente Tres", "Valle", "Cali", "CC Tres", "Sede Tres Norte", "Av 3 # 4-5", "", "No necesita App"],
    ]
    v2["dm_directorio_siys"] = [
        v2["dm_directorio_siys"][0],
        ["Ana Prueba", "SIYS", "Nómina", "Pereira", "Grupo A", "Pereira", "Si", "Curso X"],
        ["Carla Nueva", "SIYS", "Nómina", "Cali", "Grupo B", "Cali", "", ""],
    ]
    v2p = tmp / "base_v2.xlsx"
    build_base_workbook(v2p, v2)
    stats, details = import_base_via_ui(f, v2p)
    assert stats == {"Nuevos": 3, "Actualizados": 2, "Sin cambios": 4, "Ausentes (no se borran)": 2}, stats
    save_json_artifact(f, "vista_previa_base_v2.json", {"stats": stats, "details": details})
    p.locator("#applyImportButton").click()
    expect(p.locator("#importDialog")).not_to_be_visible(timeout=T)
    st = f.wait_state(lambda s: any(c["name"] == "Cliente Uno SAS" for c in s["catalog"]["clients"]),
                      "base v2 aplicada")
    names = {r["name"] for r in st["catalog"]["responsibles"]}
    assert {"Carla Nueva", "Beto Ejemplo", "Ana Prueba"} <= names, names  # ausentes NO se borran
    assert any(s["name"] == "Sede Dos Sur" for s in st["catalog"]["sites"])
    ana = next(r for r in st["catalog"]["responsibles"] if r["name"] == "Ana Prueba")
    assert ana.get("coverage") == ["Pereira"], ana
    f.wait_saved()
    save_artifact(f, "estado_tras_base_v2.json", normalized_state(f))
    click_undo(f)  # Deshacer revierte la segunda importacion
    f.wait_state(lambda s: any(c["name"] == "Cliente Uno SA" for c in s["catalog"]["clients"])
                 and not any(r["name"] == "Carla Nueva" for r in s["catalog"]["responsibles"]),
                 "base v2 deshecha")


def computed_background(page, selector: str) -> str:
    return page.eval_on_selector(selector, "e => getComputedStyle(e).backgroundColor")


def rgb_text(hex_color: str) -> str:
    return "rgb(%d, %d, %d)" % tuple(int(hex_color[i:i + 2], 16) for i in (1, 3, 5))


def stored_card_colors(page):
    return page.evaluate(
        """() => {
          const key = Object.keys(localStorage).find((k) => k.startsWith('siys-sync-ui:'));
          return key ? (JSON.parse(localStorage.getItem(key)).cardColors ?? null) : null;
        }""")


def open_card_colors(f: Flow):
    f.open_menu("Configuración")
    f.page.locator("#cardColorsButton").click()
    expect(f.page.locator("#cardColorsDialog")).to_be_visible(timeout=T)


def close_card_colors(f: Flow):
    f.page.locator('#cardColorsForm button[data-close-dialog="cardColorsDialog"]').last.click()
    expect(f.page.locator("#cardColorsDialog")).not_to_be_visible(timeout=T)


def flow_18_colores_de_tarjetas(f: Flow):
    p = f.page
    fix_clock(f)
    f.open(rich_activities())
    a1, a2, a5 = "#calendarGrid .activity-card[data-activity-id=%s]" % "a1", \
        "#calendarGrid .activity-card[data-activity-id=%s]" % "a2", \
        "#calendarGrid .activity-card[data-activity-id=%s]" % "a5"
    # --- modo predeterminado: variantes historicas, sin atributos de gama
    assert "payroll" in f.card("a1").get_attribute("class")
    assert "contractor" in f.card("a2").get_attribute("class")
    assert "mixed" in f.card("a5").get_attribute("class")
    assert f.card("a1").get_attribute("data-swatch") is None
    assert computed_background(p, a1) == rgb_text("#9bc1bc")
    assert computed_background(p, a2) == rgb_text("#f5aa77")
    assert stored_card_colors(p) is None
    # --- cambiar a Tipo de servicio
    open_card_colors(f)
    expect(p.locator("#cardColorCategory")).to_have_value("responsibleType")
    p.select_option("#cardColorCategory", "serviceType")
    expect(p.locator("#cardColorValues .card-color-row")).to_have_count(6, timeout=T)
    expect(f.card("a1")).to_have_attribute("data-swatch", "blue", timeout=T)        # preventivo
    expect(f.card("a2")).to_have_attribute("data-swatch", "orange", timeout=T)      # correctivo
    expect(f.card("a3")).to_have_attribute("data-swatch", "teal", timeout=T)        # diagnostico
    expect(f.card("a5")).to_have_attribute("data-swatch", "blue", timeout=T)
    assert f.card("a5").get_attribute("data-swatch-b") is None
    assert computed_background(p, a1) == rgb_text("#75aef5")
    assert "payroll" not in f.card("a1").get_attribute("class")
    assert stored_card_colors(p)["category"] == "serviceType"
    # --- cambiar el color de un valor (correctivo -> Violeta) desde el selector de colores
    row = p.locator('#cardColorValues .card-color-row[data-value-key="corrective"]')
    group = row.get_by_role("radiogroup")
    expect(group).to_have_attribute("aria-label", "Color de Mantenimiento correctivo")
    row.get_by_label("Violeta", exact=True).check()
    expect(f.card("a2")).to_have_attribute("data-swatch", "violet", timeout=T)
    assert computed_background(p, a2) == rgb_text("#b9a2ee")
    expect(row.locator(".card-color-sample")).to_have_attribute("data-swatch", "violet")
    expect(f.card("a1")).to_have_attribute("data-swatch", "blue")  # los demas valores no cambian
    assert stored_card_colors(p)["overrides"] == {"serviceType": {"corrective": "violet"}}
    # teclado: desde Violeta, la flecha derecha elige el siguiente color
    row.get_by_label("Violeta", exact=True).focus()
    p.keyboard.press("ArrowRight")
    expect(f.card("a2")).to_have_attribute("data-swatch", "lilac", timeout=T)
    row.get_by_label("Violeta", exact=True).check()
    expect(f.card("a2")).to_have_attribute("data-swatch", "violet", timeout=T)
    close_card_colors(f)
    # --- persiste al recargar
    p.reload(wait_until="load")
    f.wait_ready()
    expect(f.card("a2")).to_have_attribute("data-swatch", "violet", timeout=T)
    expect(f.card("a1")).to_have_attribute("data-swatch", "blue", timeout=T)
    open_card_colors(f)
    expect(p.locator("#cardColorCategory")).to_have_value("serviceType")
    expect(p.locator('#cardColorValues .card-color-row[data-value-key="corrective"] input:checked')).to_have_attribute("value", "violet")
    close_card_colors(f)
    # --- detalle: la etiqueta de servicio lleva el color
    f.open_drawer("a2")
    expect(p.locator("#drawerBody .service-badge")).to_have_attribute("data-swatch", "violet")
    f.close_drawer()
    # --- tema oscuro: mismas gamas con su variante oscura
    p.evaluate("() => { document.documentElement.dataset.theme = 'dark'; }")
    assert computed_background(p, a1) == rgb_text("#5fa1f3")
    assert computed_background(p, a2) == rgb_text("#af92eb")
    # impresion: aunque la pantalla este en oscuro, las tarjetas salen con la variante clara
    p.emulate_media(media="print")
    assert computed_background(p, a1) == rgb_text("#75aef5"), "impresion: la tarjeta no usa la variante clara"
    assert computed_background(p, a2) == rgb_text("#b9a2ee")
    p.emulate_media(media="screen")
    # el PNG sigue al tema: en oscuro usa los rellenos oscuros de la gama
    _, month_dark = grab(f, share(f, "exportImageButton"))
    image_dark = png_info(month_dark)["image"]
    assert count_color(image_dark, (0x1C, 0x2F, 0x46)) > 0, "PNG oscuro sin relleno azul oscuro"
    assert count_color(image_dark, (0xE1, 0xED, 0xFD)) == 0, "PNG oscuro con relleno claro"
    p.evaluate("() => { document.documentElement.dataset.theme = 'light'; }")
    # --- PNG del mes, del dia y de pendientes con los colores del usuario
    _, month = grab(f, share(f, "exportImageButton"))
    image = png_info(month)["image"]
    assert count_color(image, (0xE1, 0xED, 0xFD)) > 0, "falta el relleno azul (preventivo)"
    assert count_color(image, (0xF0, 0xEB, 0xFB)) > 0, "falta el relleno violeta (correctivo)"
    assert count_color(image, (0xE6, 0xF1, 0xEF)) > 0, "falta el relleno verde azulado (diagnostico)"
    assert count_color(image, ORANGE) == 0, "el PNG conserva el naranja de contratista"
    assert count_color(image, (0xE1, 0xED, 0xFD)) != count_color(image_dark, (0xE1, 0xED, 0xFD))
    f.open_menu("Compartir")
    p.locator("#exportDayImageButton").click()
    expect(p.locator("#dayExportDialog")).to_be_visible(timeout=T)
    p.fill("#dayExportDate", "2026-10-07")
    _, day = grab(f, lambda: p.locator("#dayExportForm button[type=submit]").click())
    assert count_color(png_info(day)["image"], (0x81, 0x5A, 0xC4)) > 0, "la franja del dia no es violeta"
    _, pending = grab(f, share(f, "exportQuarantineImageButton"))
    pending_image = png_info(pending)["image"]
    assert count_color(pending_image, (0x24, 0x74, 0xCF)) > 0, "pendiente preventivo sin franja azul"
    assert count_color(pending_image, (0xB8, 0x5F, 0x2D)) == 0, "pendiente conserva la franja ambar"
    # --- responsable: la tarjeta con dos responsables se parte con los dos primeros colores
    open_card_colors(f)
    p.select_option("#cardColorCategory", "responsible")
    expect(p.locator("#cardColorValues .card-color-row")).to_have_count(2, timeout=T)
    expect(f.card("a5")).to_have_attribute("data-swatch-b", re.compile(r".+"), timeout=T)
    assert "linear-gradient" in p.eval_on_selector(a5, "e => getComputedStyle(e).backgroundImage")
    # catalogo: el punto de cada persona usa su color asignado y distinto
    close_card_colors(f)
    p.locator("#responsiblesTab").click()
    dots = p.eval_on_selector_all("#catalogList .responsible-type-dot", "els => els.map(e => e.dataset.swatch)")
    assert len(dots) == 2 and all(dots) and len(set(dots)) == 2, dots
    expect(p.locator("#dragHint")).to_have_text("Cada responsable tiene su color (Configuración › Colores de tarjetas).")
    # Ayuda: leyenda con las muestras del cronograma, ordenadas por nombre
    f.open_menu("Configuración")
    p.locator("#helpButton").click()
    expect(p.locator("#helpDialog")).to_be_visible(timeout=T)
    legend_text = p.locator("#cardColorLegend").inner_text()
    assert legend_text.index("Luis Torres") < legend_text.index("María Núñez"), legend_text
    assert p.locator("#cardColorLegend .legend-color[data-swatch]").count() == 2
    p.locator('#helpDialog [data-close-dialog="helpDialog"]').last.click()
    open_card_colors(f)
    # cliente: muestra de color en cada cliente de la pestaña Clientes y sedes
    p.select_option("#cardColorCategory", "client")
    close_card_colors(f)
    p.locator("#sitesTab").click()
    swatches = p.eval_on_selector_all("#catalogList .catalog-client-swatch", "els => els.map(e => e.dataset.swatch)")
    assert len(swatches) == 2 and len(set(swatches)) == 2, swatches
    open_card_colors(f)
    p.select_option("#cardColorCategory", "responsible")
    expect(f.card("a1")).to_have_attribute("data-swatch", re.compile(r".+"))
    assert f.card("a1").get_attribute("data-swatch-b") is None
    # --- restablecer: vuelve exactamente al estado de hoy
    p.locator("#cardColorResetButton").click()
    expect(p.locator("#cardColorCategory")).to_have_value("responsibleType", timeout=T)
    expect(f.card("a1")).to_have_class(re.compile(r"payroll"), timeout=T)
    expect(f.card("a2")).to_have_class(re.compile(r"contractor"))
    expect(f.card("a5")).to_have_class(re.compile(r"mixed"))
    close_card_colors(f)
    p.locator("#responsiblesTab").click()
    expect(p.locator("#dragHint")).to_have_text("Los colores distinguen nómina y contratistas.")
    open_card_colors(f)
    assert f.card("a1").get_attribute("data-swatch") is None
    assert computed_background(p, a1) == rgb_text("#9bc1bc")
    assert stored_card_colors(p) is None
    close_card_colors(f)
    p.reload(wait_until="load")
    f.wait_ready()
    expect(f.card("a2")).to_have_class(re.compile(r"contractor"), timeout=T)
    _, month_default = grab(f, share(f, "exportImageButton"))
    image_default = png_info(month_default)["image"]
    assert count_color(image_default, TEAL) > 0 and count_color(image_default, ORANGE) > 0
    # --- "Borrar datos" con preferencias visuales: los colores vuelven al predeterminado,
    # y la copia de respaldo no lleva la preferencia (es por navegador)
    open_card_colors(f)
    p.select_option("#cardColorCategory", "serviceType")
    close_card_colors(f)
    assert stored_card_colors(p)["category"] == "serviceType"
    if p.locator("#accessBanner").is_visible():  # tras recargar, otra pestana aun figura como editora
        p.locator("#takeControlButton").click()
        expect(p.locator("#accessBanner")).not_to_be_visible(timeout=T)
    f.open_menu("Gestionar")
    p.locator("#resetDataButton").click()
    expect(p.locator("#resetDataDialog")).to_be_visible(timeout=T)
    p.fill("#resetConfirmation", "REINICIAR")
    if not p.locator("#resetPreferences").is_checked():
        p.locator("#resetPreferences").check()
    with p.expect_download(timeout=T) as dl:
        p.locator("#resetDataForm button[type=submit]").click()
    assert b"cardColors" not in Path(dl.value.path()).read_bytes(), "la copia de respaldo lleva la preferencia"
    expect(p.locator("#resetDataDialog")).not_to_be_visible(timeout=T)
    assert stored_card_colors(p) is None
    open_card_colors(f)
    expect(p.locator("#cardColorCategory")).to_have_value("responsibleType")


def diff_artifact_dirs(dir_a: Path, dir_b: Path) -> dict:
    """Compara dos carpetas de --compare-artifacts. Devuelve el informe por archivo."""
    files_a = {p.relative_to(dir_a).as_posix(): p for p in dir_a.rglob("*") if p.is_file()}
    files_b = {p.relative_to(dir_b).as_posix(): p for p in dir_b.rglob("*") if p.is_file()}
    report = {}
    for rel in sorted(set(files_a) | set(files_b)):
        if rel not in files_a:
            report[rel] = "SOLO_EN_B"
        elif rel not in files_b:
            report[rel] = "SOLO_EN_A"
        elif files_a[rel].read_bytes() == files_b[rel].read_bytes():
            report[rel] = "IDENTICO"
        else:
            sidecar = f"{rel}.meta.json"
            if sidecar in files_a and sidecar in files_b and \
                    files_a[sidecar].read_bytes() == files_b[sidecar].read_bytes():
                report[rel] = "EQUIVALENTE (bytes distintos, contenido/pixeles iguales)"
            else:
                report[rel] = "DIFERENTE"
    return {
        "dir_a": str(dir_a), "dir_b": str(dir_b), "files": report,
        "different": [k for k, v in report.items() if v in ("DIFERENTE", "SOLO_EN_A", "SOLO_EN_B")],
    }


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
    ("12_csv_listado_del_mes", flow_12_csv_mes),
    ("13_csv_pendientes", flow_13_csv_pendientes),
    ("14_png_mes_dia_pendientes", flow_14_png),
    ("15_plantilla_excel_e_importar_programacion", flow_15_plantilla_e_importacion),
    ("16_combinar_otra_copia_json", flow_16_combinar_copia),
    ("17_importar_base_operativa", flow_17_base_operativa),
    ("18_colores_de_tarjetas", flow_18_colores_de_tarjetas),
]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--html", type=Path)
    parser.add_argument("--artifacts", type=Path, default=None)
    parser.add_argument("--compare-artifacts", type=Path, default=None,
                        help="carpeta donde guardar los artefactos descargados (normalizados)")
    parser.add_argument("--diff-artifacts", nargs=2, type=Path, metavar=("A", "B"), default=None,
                        help="compara dos carpetas de --compare-artifacts y sale")
    parser.add_argument("--only", default=None, help="prefijo de flujo, p.ej. 03")
    args = parser.parse_args()
    if args.diff_artifacts:
        report = diff_artifact_dirs(*args.diff_artifacts)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 1 if report["different"] else 0
    if not args.html:
        parser.error("--html es obligatorio")
    if args.compare_artifacts:
        args.compare_artifacts.mkdir(parents=True, exist_ok=True)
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
                flow.flow_name = name
                flow.artifact_dir = args.compare_artifacts
                status, detail = "PASS", ""
                try:
                    fn(flow)
                except Skip as exc:
                    status, detail = "SKIP", str(exc)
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
