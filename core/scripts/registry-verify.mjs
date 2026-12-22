import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const expected = JSON.parse(await readFile(new URL("../../release-artifacts/npm/consumer-check.json", import.meta.url), "utf8")).packages;
const found = new Map();
const deadline = Date.now() + 300_000;
while (found.size < expected.length && Date.now() < deadline) {
  for (const pkg of expected) {
    if (found.has(pkg.name)) continue;
    const response = await fetch(`https://registry.npmjs.org/${pkg.name}/${pkg.version}`, { cache: "no-store" });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`Registry HTTP ${response.status} for ${pkg.name}`);
    const metadata = await response.json();
    if (metadata.version !== pkg.version || metadata.dist?.integrity !== pkg.integrity) throw new Error(`Registry integrity mismatch for ${pkg.name}`);
    found.set(pkg.name, { name: pkg.name, version: metadata.version, integrity: metadata.dist.integrity, tarball: metadata.dist.tarball });
    console.log(`Registry verified ${pkg.name}@${pkg.version}`);
  }
  if (found.size < expected.length) {
    console.log(`Waiting for npm registry processing (${found.size}/${expected.length})`);
    await delay(10_000);
  }
}
if (found.size !== expected.length) throw new Error("The published package versions are not yet visible on the public registry");
console.log(JSON.stringify([...found.values()], null, 2));
