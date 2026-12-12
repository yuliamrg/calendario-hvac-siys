import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";

import { escapeInertVendorSource } from "../scripts/build.mjs";
import { XLSX_SOURCE_ELEMENT_ID, readXlsxSourceText } from "../apps/web/src/ui/xlsx-loader.js";

const root = resolve(import.meta.dirname, "..");
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const INERT_SOURCE_PATTERN = /<script type="text\/plain" id="xlsxVendorSource">([\s\S]*?)<\/script>/;

async function distInertSource() {
  const html = await readFile(resolve(root, "dist/index.html"), "utf8");
  const match = html.match(INERT_SOURCE_PATTERN);
  assert.ok(match, "dist/index.html debe contener el vendor XLSX inerte");
  return { html, text: match[1] };
}

test("el id del elemento inerte coincide con el que el cargador busca", () => {
  assert.equal(XLSX_SOURCE_ELEMENT_ID, "xlsxVendorSource");
});

test("el HTML embebe SheetJS inerte y su texto cargado es idéntico al vendor", async () => {
  const { html, text } = await distInertSource();
  const vendor = (await readFile(resolve(root, "apps/web/vendor/xlsx.full.min.js"), "utf8")).replaceAll("\r\n", "\n");
  const loaded = readXlsxSourceText({ textContent: text });
  assert.equal(sha256(loaded), sha256(vendor));
  assert.equal(loaded, vendor);
  // Ningún <script> ejecutable conserva la librería: el arranque no la compila.
  const executable = [...html.matchAll(/<script(?![^>]*type="text\/plain")[^>]*>([\s\S]*?)<\/script>/g)];
  assert.ok(executable.length > 0);
  for (const [, body] of executable) assert.equal(body.includes("xlsx.js (C)"), false);
  assert.match(html, /SheetJS Community Edition 0\.20\.3/, "la licencia de SheetJS debe seguir en el HTML");
});

test("el texto inerte evalúa a una librería XLSX funcional", async () => {
  const { text } = await distInertSource();
  const context = vm.createContext({});
  vm.runInContext(readXlsxSourceText({ textContent: text }), context);
  const bytes = vm.runInContext(
    `(() => { const wb = XLSX.utils.book_new();
       XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["a", "b"], [1, 2]]), "Hoja");
       return XLSX.write(wb, { bookType: "xlsx", type: "array" }); })()`,
    context
  );
  assert.ok((bytes.byteLength ?? bytes.length) > 100);
  context.bytes = bytes;
  const roundTrip = vm.runInContext(
    "XLSX.utils.sheet_to_json(XLSX.read(bytes, { type: 'array' }).Sheets.Hoja, { header: 1 })",
    context
  );
  assert.deepEqual(JSON.parse(JSON.stringify(roundTrip)), [["a", "b"], [1, 2]]);
});

test("el escape inerte es reversible y rechaza fuentes ambiguas", () => {
  const source = String.raw`var a="x</script>y";/* </SCRIPT> */ var b="<!-- ok -->";`;
  const escaped = escapeInertVendorSource(source);
  assert.equal(/<\/script/i.test(escaped), false);
  assert.equal(readXlsxSourceText({ textContent: escaped }), source);
  assert.throws(() => escapeInertVendorSource(String.raw`var a="<\/script>";`), /no sería reversible/);
  assert.throws(() => escapeInertVendorSource('var a="<!--<script>";'), /<script/);
});

async function loadFreshLoader() {
  return import(`../apps/web/src/ui/xlsx-loader.js?case=${Math.random()}`);
}

function installFakeDocument({ sourceText, evaluate }) {
  const evaluations = [];
  const element = sourceText === null ? null : { textContent: sourceText, removed: false, remove() { this.removed = true; } };
  globalThis.document = {
    getElementById: (id) => (id === XLSX_SOURCE_ELEMENT_ID && element && !element.removed ? element : null),
    createElement: () => ({ textContent: "", remove() {} }),
    head: { append(script) { evaluations.push(script.textContent); evaluate(script.textContent); } }
  };
  return { element, evaluations };
}

const fakeXlsx = () => ({ read() {}, utils: {} });

test("ensureXlsx evalúa una sola vez aunque se llame en paralelo y es idempotente", async () => {
  const saved = { document: globalThis.document, XLSX: globalThis.XLSX };
  try {
    delete globalThis.XLSX;
    const { element, evaluations } = installFakeDocument({
      sourceText: String.raw`var XLSX={}; /* <\/script> */`,
      evaluate: () => { globalThis.XLSX = fakeXlsx(); }
    });
    const { ensureXlsx } = await loadFreshLoader();
    const [a, b, c] = await Promise.all([ensureXlsx(), ensureXlsx(), ensureXlsx()]);
    assert.equal(a, b);
    assert.equal(b, c);
    assert.equal(evaluations.length, 1);
    assert.equal(evaluations[0], "var XLSX={}; /* </script> */");
    assert.equal(element.removed, true, "libera el texto inerte tras evaluar");
    assert.equal(await ensureXlsx(), a);
    assert.equal(evaluations.length, 1);
  } finally {
    globalThis.document = saved.document;
    if (saved.XLSX === undefined) delete globalThis.XLSX; else globalThis.XLSX = saved.XLSX;
  }
});

test("ensureXlsx informa el fallo con un mensaje claro y reintenta después", async () => {
  const saved = { document: globalThis.document, XLSX: globalThis.XLSX };
  try {
    delete globalThis.XLSX;
    let succeed = false;
    const { evaluations } = installFakeDocument({
      sourceText: "var XLSX={};",
      evaluate: () => { if (succeed) globalThis.XLSX = fakeXlsx(); }
    });
    const { ensureXlsx } = await loadFreshLoader();
    await assert.rejects(ensureXlsx(), /no se pudo cargar el componente de Excel .*vuelve a intentarlo/);
    assert.equal(evaluations.length, 1);
    succeed = true;
    const xlsx = await ensureXlsx();
    assert.equal(typeof xlsx.read, "function");
    assert.equal(evaluations.length, 2, "el reintento vuelve a evaluar la fuente");

    delete globalThis.XLSX;
    installFakeDocument({ sourceText: null, evaluate() {} });
    const missing = await loadFreshLoader();
    await assert.rejects(missing.ensureXlsx(), /falta el código embebido/);
  } finally {
    globalThis.document = saved.document;
    if (saved.XLSX === undefined) delete globalThis.XLSX; else globalThis.XLSX = saved.XLSX;
  }
});
