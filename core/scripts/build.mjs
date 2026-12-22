import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, "src");
const output = join(root, "dist");

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

async function copyTree(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const input = join(folder, entry.name);
    if (entry.isDirectory()) {
      await copyTree(input);
      continue;
    }
    const rel = relative(source, input);
    if (entry.name === "types.ts") continue;
    if (entry.name === "index.d.ts") {
      await cp(input, join(output, rel));
      continue;
    }
    if (extname(entry.name) !== ".ts") continue;
    const target = join(output, rel.replace(/\.ts$/, ".js"));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await readFile(input, "utf8"), "utf8");
  }
}

await copyTree(source);
console.log("Built dist/ without network access or runtime dependencies.");
