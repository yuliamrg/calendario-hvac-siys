import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const exists = (path) => stat(path).then(() => true, () => false);

async function createFixture() {
  const fixture = await mkdtemp(join(tmpdir(), "siys-build-guard-"));
  for (const path of ["apps/web", "packages/platform", "node_modules/three/build"]) {
    await cp(resolve(root, path), join(fixture, path), { recursive: true });
  }
  await mkdir(join(fixture, "scripts"));
  for (const file of ["build.mjs", "workspaces.mjs"]) await cp(join(root, "scripts", file), join(fixture, "scripts", file));
  return fixture;
}

const run = (fixture, args, extraEnv) => {
  const env = { ...process.env, ...extraEnv };
  delete env.SIYS_SUPABASE_URL;
  delete env.SIYS_SUPABASE_PUBLISHABLE_KEY;
  if (!extraEnv?.SIYS_BUILD_ALLOW_NO_CLOUD) delete env.SIYS_BUILD_ALLOW_NO_CLOUD;
  return spawnSync(process.execPath, ["scripts/build.mjs", ...args], { cwd: fixture, env, encoding: "utf8", windowsHide: true });
};

test("build sin variables cloud y sin opt-in falla sin escribir dist/", async () => {
  const fixture = await createFixture();
  try {
    const result = run(fixture, [], {});
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SIYS_SUPABASE_URL/);
    assert.match(result.stderr, /SIYS_SUPABASE_PUBLISHABLE_KEY/);
    assert.match(result.stderr, /--allow-no-cloud/);
    assert.equal(await exists(join(fixture, "dist")), false);
    assert.equal(await exists(join(fixture, "dist-nocloud")), false);
  } finally { await rm(fixture, { recursive: true, force: true }); }
});

test("build con opt-in explícito escribe en dist-nocloud/ y no en dist/", async () => {
  const fixture = await createFixture();
  try {
    for (const [args, env] of [[["--allow-no-cloud"], {}], [[], { SIYS_BUILD_ALLOW_NO_CLOUD: "1" }]]) {
      const result = run(fixture, args, env);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(await exists(join(fixture, "dist")), false);
      const html = await readFile(join(fixture, "dist-nocloud", "index.html"), "utf8");
      assert.match(html, /"enabled":false/);
      assert.equal(await exists(join(fixture, "dist-nocloud", "calendario-hvac-siys.html")), true);
      await rm(join(fixture, "dist-nocloud"), { recursive: true, force: true });
    }
  } finally { await rm(fixture, { recursive: true, force: true }); }
});
