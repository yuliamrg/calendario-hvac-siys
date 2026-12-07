import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "..");
const webSourceRoot = join(root, "apps", "web", "src");

const listJavaScript = (directory) => readdirSync(directory, { withFileTypes: true })
  .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  .flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listJavaScript(path);
    return entry.name.endsWith(".js") ? [path] : [];
  });

/** Rutas absolutas de todos los .js de apps/web/src: app.js primero, el resto en orden determinista. */
export const webSourcePaths = () => {
  const entry = join(webSourceRoot, "app.js");
  return [entry, ...listJavaScript(webSourceRoot).filter((path) => path !== entry)];
};

/**
 * Concatena app.js y todos los módulos de apps/web/src para que las pruebas de
 * texto sobre la Web sigan siendo válidas cuando el código se reparte en módulos.
 */
export const readWebSources = () => webSourcePaths()
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
