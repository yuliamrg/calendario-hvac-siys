import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const namedPath = resolve(root, "dist", "calendario-hvac-siys.html");
const pagesPath = resolve(root, "dist", "index.html");
const [named, pages, cloudSource, transportSource, packageSource] = await Promise.all([
  readFile(namedPath, "utf8"),
  readFile(pagesPath, "utf8"),
  readFile(resolve(root, "apps", "web", "src", "cloud.js"), "utf8"),
  readFile(resolve(root, "packages", "platform", "src", "supabase", "transport.js"), "utf8"),
  readFile(resolve(root, "package.json"), "utf8")
]);

// APIs de red prohibidas en cualquier módulo del producto. La única excepción es el
// transporte Supabase compartido, que concentra el cliente de red autorizado
// (fetchImpl inyectable) y se valida aparte más abajo.
const networkSourceRoots = ["apps/web/src", "apps/cli/src", "packages/platform/src"];
const authorizedNetworkModules = new Set(["packages/platform/src/supabase/transport.js"]);
const listSources = async (directory) => (await Promise.all(
  (await readdir(directory, { withFileTypes: true })).map(async (entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return listSources(path);
    return entry.name.endsWith(".js") ? [path] : [];
  })
)).flat();
const networkScanned = (await Promise.all(networkSourceRoots.map((dir) => listSources(resolve(root, dir)))))
  .flat()
  .map((path) => relative(root, path).replaceAll("\\", "/"))
  .filter((path) => !authorizedNetworkModules.has(path))
  .sort();
const networkSources = await Promise.all(networkScanned.map(async (path) => ({
  path,
  source: await readFile(resolve(root, path), "utf8")
})));

const failures = [];
if (named !== pages) failures.push("dist/index.html no coincide con el HTML descargable.");
for (const marker of ["/*__APP_CSS__*/", "/*__SHEETJS__*/", "/*__APP_JS__*/", "<!--__LICENSE__-->"]) {
  if (named.includes(marker)) failures.push(`El HTML conserva el marcador ${marker}.`);
}
if (/<script[^>]+src=|<link[^>]+rel=["']stylesheet["'][^>]+href=/i.test(named)) {
  failures.push("El HTML conserva recursos ejecutables externos.");
}
for (const api of [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\bEventSource\b/]) {
  for (const { path, source } of networkSources) {
    if (api.test(source)) failures.push(`El módulo ${path} contiene una API de red no autorizada: ${api}.`);
  }
}
if (!/\bfetchImpl\s*\(/.test(transportSource)) failures.push("El transporte Supabase compartido no contiene su cliente de red esperado.");
if (!/createSupabaseTransport\s*\(/.test(cloudSource)) failures.push("El adaptador Supabase no compone el transporte compartido.");
if (/sb_secret_|service_role/i.test(named)) failures.push("El HTML parece contener una credencial administrativa de Supabase.");
const packageJson = JSON.parse(packageSource);
if (packageJson.bin?.calendary !== "./apps/cli/bin/calendary.js") failures.push("package.json no publica el ejecutable calendary esperado.");
if (/gh[opusr]_[A-Za-z0-9_]{20,}/.test(named)) failures.push("El HTML parece contener un token de GitHub.");

const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
  .split(/\r?\n/)
  .filter(Boolean);
const forbiddenTracked = tracked.filter((path) =>
  /^(qa|calendarios muestra)\//i.test(path) ||
  /\.(?:xlsx|xls|csv|png|backup\.json)$/i.test(path)
);
if (forbiddenTracked.length) {
  failures.push(`Hay artefactos operativos o QA versionados: ${forbiddenTracked.join(", ")}`);
}

if (failures.length) {
  throw new Error(`Auditoría de distribución fallida:\n- ${failures.join("\n- ")}`);
}

console.log(JSON.stringify({
  status: "ok",
  selfContained: true,
  pagesMatchesDownload: true,
  trackedFiles: tracked.length,
  networkApis: "supabase-auth-rest",
  networkScannedModules: networkScanned.length,
  forbiddenTracked: 0
}, null, 2));
