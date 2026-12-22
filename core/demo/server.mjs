import { createReadStream, existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = normalize(join(fileURLToPath(new URL(".", import.meta.url)), ".."));
const modelRoot = normalize(join(root, "../model"));
const types = new Map([
  [".html", "text/html; charset=utf-8"], [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"], [".json", "application/json; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"], [".wasm", "application/wasm"],
  [".onnx", "application/octet-stream"], [".gz", "application/gzip"]
]);

function resolvePath(pathname) {
  if (pathname === "/model-runtime/samdei-translit-model.js") {
    return { path: join(modelRoot, "dist/samdei-translit-model.js"), transformModel: true };
  }
  if (pathname === "/model-runtime/ort.wasm.bundle.min.mjs") {
    const bundled = join(modelRoot, "dist/runtime/ort.wasm.bundle.min.mjs");
    return {
      path: existsSync(bundled)
        ? bundled
        : join(modelRoot, "node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs")
    };
  }
  if (pathname.startsWith("/model-files/")) {
    const path = normalize(join(modelRoot, "dist", pathname.slice("/model-files/".length)));
    if (!relative(join(modelRoot, "dist"), path).startsWith("..")) return { path };
  }
  const path = normalize(join(root, pathname === "/" ? "/demo/index.html" : pathname));
  if (!relative(root, path).startsWith("..")) return { path };
  return null;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  const resolved = resolvePath(url.pathname);
  if (!resolved) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  const { path, transformModel = false } = resolved;
  try {
    if (!(await stat(path)).isFile()) throw new Error("not a file");
    response.writeHead(200, {
      "content-type": types.get(extname(path)) ?? "application/octet-stream",
      "cache-control": "no-store",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-embedder-policy": "require-corp",
      "cross-origin-resource-policy": "same-origin"
    });
    if (transformModel) {
      const source = await readFile(path, "utf8");
      response.end(source.replace(/from "onnxruntime-web(?:\/wasm)?";/u, 'from "/model-runtime/ort.wasm.bundle.min.mjs";'));
      return;
    }
    createReadStream(path).pipe(response);
  } catch {
    response.writeHead(404).end("Not found");
  }
});

const port = Number(process.env.SAMDEI_DEMO_PORT ?? 4173);
server.listen(port, "127.0.0.1", () => {
  console.log(`Samdei Translit demo: http://127.0.0.1:${port}`);
});
