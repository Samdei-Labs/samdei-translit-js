import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const work = fileURLToPath(new URL("../../", import.meta.url));
const source = process.env.SAMDEI_PRODUCT_SOURCE;
if (!source) throw new Error("Set SAMDEI_PRODUCT_SOURCE to a checkout of the public Samdei Labs website");
const artifact = join(work, "release-artifacts", "product-site-release-preview");
const staticDemo = join(work, "release-artifacts", "npm", "site-demo-release");
await mkdir(join(artifact, "translit", "km"), { recursive: true });
await cp(join(source, "assets"), join(artifact, "assets"), { recursive: true });
await cp(join(source, "translit", "icon.svg"), join(artifact, "translit", "icon.svg"));
await cp(staticDemo, join(artifact, "translit", "demo"), { recursive: true });
await cp(join(work, "site-demo", "embed.css"), join(artifact, "translit", "demo-embed.css"));

for (const lang of ["en", "km"]) {
  const file = lang === "en" ? "translit/index.html" : "translit/km/index.html";
  const page = await readFile(join(source, file), "utf8");
  if (page.includes('id="browser-demo"') || !page.includes('<div class="sections"><section class="sec">')) {
    throw new Error(`Unexpected product page structure in ${file}`);
  }
  const title = lang === "km" ? "សាកល្បងក្នុងកម្មវិធីរុករក" : "Try in your browser";
  const lead = lang === "km" ? "បញ្ចូលស៊ីងខ្មែរ ដើម្បីទទួលបានជម្រើសជាអក្សរខ្មែរ។ អត្ថបទរបស់អ្នកនៅតែលើឧបករណ៍នេះ។" : "Type romanized Khmer to try the browser library. Suggestions are generated on your device.";
  const open = lang === "km" ? "បើកការសាកល្បង" : "Open the demo in its own page";
  const demoUrl = `/translit/demo/${lang === "km" ? "?lang=km" : ""}`;
  const section = `<div class="sections"><section class="sec" id="browser-demo">\n<h2>${title}</h2>\n<p>${lead}</p>\n<iframe class="translit-demo-frame" src="${demoUrl}" title="${title}" loading="lazy" referrerpolicy="no-referrer"></iframe>\n<p><a href="${demoUrl}">${open}</a></p>\n</section><section class="sec">`;
  const html = page.replace("default-src 'none';", "default-src 'none'; frame-src 'self';")
    .replace("</head>", '<link rel="stylesheet" href="/translit/demo-embed.css">\n</head>')
    .replace('<div class="sections"><section class="sec">', section);
  await writeFile(join(artifact, file), html);
}

console.log(`Staged public-site preview at ${artifact}. Only product-page HTML, demo, and demo CSS are integration changes.`);
