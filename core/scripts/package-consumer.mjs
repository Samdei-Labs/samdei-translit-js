import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const work = fileURLToPath(new URL("../../", import.meta.url));
const artifacts = join(work, "release-artifacts", "npm");
await mkdir(artifacts, { recursive: true });
const consumer = await mkdtemp(join(tmpdir(), "samdei-package-consumer-"));
const source = process.env.SAMDEI_INSTALL_SOURCE ?? "local";
if (!["local", "github", "registry"].includes(source)) throw new Error(`Unsupported installation source: ${source}`);
const npm = (args, cwd, options = {}) => execFileSync("npm", args, { cwd, encoding: "utf8", ...options });
const pack = (folder) => {
  const [metadata] = JSON.parse(npm(["pack", "--json", "--ignore-scripts", "--pack-destination", artifacts], join(work, folder)));
  return { ...metadata, path: join(artifacts, metadata.filename) };
};

const [core, model] = source === "local"
  ? [pack("core"), pack("model")]
  : JSON.parse(await readFile(join(artifacts, "consumer-check.json"), "utf8")).packages;
await cp(join(work, "site-demo"), consumer, { recursive: true });
const dependency = (pkg) => source === "local" ? pkg.path : source === "registry"
  ? `${pkg.name}@${pkg.version}`
  : `https://github.com/Samdei-Labs/samdei-translit-js/releases/download/v0.1.0/${pkg.filename}`;
npm(["install", "--no-audit", "--no-fund", "--save-exact", ...(source === "local" ? [] : ["--prefer-online"]), dependency(core), dependency(model)], consumer, { stdio: "inherit" });
const installedModel = join(consumer, "node_modules", "samdei-translit-model", "dist");
await mkdir(join(consumer, "public"), { recursive: true });
for (const folder of ["model", "ort"]) await cp(join(installedModel, folder), join(consumer, "public", folder), { recursive: true });
for (const [name, files] of [
  ["samdei-translit", ["LICENSE", "LICENSE-SIL.txt", "NOTICE"]],
  ["samdei-translit-model", ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"]]
]) {
  const destination = join(consumer, "public", "licenses", name);
  await mkdir(destination, { recursive: true });
  for (const file of files) await cp(join(consumer, "node_modules", name, file), join(destination, file));
}
const ts = join(work, "model", "node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [ts, "--noEmit", "--strict", "--target", "ES2022", "--module", "ESNext", "--moduleResolution", "Bundler", "--lib", "ES2022,DOM,DOM.Iterable,WebWorker", "--skipLibCheck", "main.ts", "worker.ts"], { cwd: consumer, stdio: "inherit" });
const vite = join(work, "model", "node_modules", "vite", "bin", "vite.js");
execFileSync(process.execPath, [vite, "build", "--base", "./"], { cwd: consumer, stdio: "inherit" });
const output = join(artifacts, source === "local" ? "site-demo-release" : `site-demo-${source}`);
await mkdir(output, { recursive: true });
await cp(join(consumer, "dist"), output, { recursive: true });
const installed = JSON.parse(await readFile(join(consumer, "package-lock.json"), "utf8"));
for (const pkg of [core, model]) {
  if (installed.packages[`node_modules/${pkg.name}`]?.integrity !== pkg.integrity) throw new Error(`Installed ${pkg.name} did not match the verified packed SHA-512`);
}
await writeFile(join(artifacts, source === "local" ? "consumer-check.json" : `consumer-check-${source}.json`), JSON.stringify({
  source,
  packages: [core, model].map(({ name, version, size, unpackedSize, integrity, filename }) => ({ name, version, size, unpackedSize, integrity, filename })),
  installed: Object.fromEntries(Object.entries(installed.packages).filter(([path]) => ["node_modules/samdei-translit", "node_modules/samdei-translit-model", "node_modules/onnxruntime-web"].includes(path)).map(([path, entry]) => [path, entry.version])),
  integrity: "passed", typecheck: "passed", build: "passed", output: resolve(output)
}, null, 2) + "\n");
console.log(`Installed both packages from ${source} and matched verified tarball integrity. Standalone static demo: ${output}`);
