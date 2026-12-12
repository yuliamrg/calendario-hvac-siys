// Carga bajo demanda de SheetJS. El HTML conserva el código de la librería
// dentro de un <script type="text/plain"> inerte (el navegador no lo compila);
// aquí se evalúa una sola vez, la primera vez que se necesita Excel, inyectando
// un <script> clásico con su texto. Es el mismo mecanismo (script en línea) que
// ya usa la página, de modo que no exige red, Blob URL, eval ni new Function.
export const XLSX_SOURCE_ELEMENT_ID = "xlsxVendorSource";
const XLSX_SOURCE_ESCAPED_END = /<\\\/(script)/gi;

let xlsxLoading = null;

function readyXlsx() {
  const candidate = globalThis.XLSX;
  return candidate && typeof candidate.read === "function" && candidate.utils ? candidate : null;
}

export function readXlsxSourceText(element) {
  // El build escribe "</script" como "<\/script" para no cerrar el elemento.
  return element.textContent.replace(XLSX_SOURCE_ESCAPED_END, "</$1");
}

function evaluateXlsxSource() {
  const element = document.getElementById(XLSX_SOURCE_ELEMENT_ID);
  if (!element) throw new Error("falta el código embebido de la librería");
  const script = document.createElement("script");
  script.textContent = readXlsxSourceText(element);
  document.head.append(script);
  script.remove();
  const loaded = readyXlsx();
  if (!loaded) throw new Error("la librería no se inicializó");
  // Libera ~1 MB de texto: ya no se necesita una vez evaluado.
  element.remove();
  return loaded;
}

// Devuelve el objeto XLSX. Idempotente: una sola evaluación aunque se llame
// varias veces a la vez; si falla, la siguiente llamada reintenta.
export function ensureXlsx() {
  const loaded = readyXlsx();
  if (loaded) return Promise.resolve(loaded);
  if (!xlsxLoading) {
    xlsxLoading = Promise.resolve()
      .then(evaluateXlsxSource)
      .catch((error) => {
        xlsxLoading = null;
        throw new Error(`no se pudo cargar el componente de Excel (${error.message}); vuelve a intentarlo`);
      });
  }
  return xlsxLoading;
}
