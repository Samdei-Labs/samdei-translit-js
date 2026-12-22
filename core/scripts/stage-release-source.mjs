import { cp, mkdir, mkdtemp, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const work = fileURLToPath(new URL("../../", import.meta.url));
const output = process.env.SAMDEI_RELEASE_SOURCE ?? await mkdtemp(join(work, "release-source-"));
await mkdir(output, { recursive: true });
for (const file of ["README.md", "RELEASE-VERIFICATION.md", "package.json", ".gitignore"]) await cp(join(work, file), join(output, file));
for (const module of ["core", "model", "site-demo"]) {
  const base = join(work, module);
  await mkdir(join(output, module), { recursive: true });
  for (const name of await readdir(base)) {
    if (["node_modules", "dist", ".DS_Store", ".git", "public"].includes(name)) continue;
    await cp(join(base, name), join(output, module, name), { recursive: (await stat(join(base, name))).isDirectory() });
  }
}
await mkdir(join(output, "model", "public", "ort"), { recursive: true });
await cp(join(work, "model", "public", "model"), join(output, "model", "public", "model"), { recursive: true });
for (const file of ["LICENSE", "ThirdPartyNotices.txt"]) await cp(join(work, "model", "public", "ort", file), join(output, "model", "public", "ort", file));
for (const file of ["LICENSE", "LICENSE-SIL.txt", "NOTICE"]) await cp(join(work, "core", file), join(output, file));
console.log(output);
