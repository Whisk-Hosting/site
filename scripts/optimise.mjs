import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import sharp from "sharp";
import subsetFont from "subset-font";

const app = join(import.meta.dirname, "..");
const root = join(app, "public");
const server = join(app, "theme");
const content = join(app, "cms", "content");
const cache = join(app, ".cache", "optimise");
const RECIPE = "1";
const TEXT = new Set([".html", ".css", ".js", ".mjs", ".json", ".xml", ".txt", ".svg", ".ico", ".map", ".webmanifest"]);
const PHOTO = new Set([".png", ".jpg", ".jpeg"]);
const MIN_TEXT = 1024;
const MIN_PHOTO = 10 * 1024;
const FONT = new Map([[".woff2", "woff2"], [".woff", "woff"], [".ttf", "sfnt"], [".otf", "sfnt"]]);
const ALWAYS = [[0x20, 0x7e], [0xa0, 0xff], [0x2010, 0x2027], [0x2030, 0x203a], [0x20ac, 0x20ac], [0x2122, 0x2122]]
  .flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)))
  .join("") + "ĀāĒēĪīŌōŪū" + Array.from({ length: 0xf8ff - 0xe000 + 1 }, (_, i) => String.fromCodePoint(0xe000 + i)).join("");
const BROWSER_FEATURES = ["calt", "ccmp", "clig", "curs", "dnom", "frac", "kern", "liga", "locl", "mark", "mkmk", "numr", "rlig", "rvrn"];
const VARIANT_FEATURES = new Map(Object.entries({
  "small-caps": ["smcp"], "all-small-caps": ["smcp", "c2sc"], "petite-caps": ["pcap"], "all-petite-caps": ["pcap", "c2pc"],
  "unicase": ["unic"], "titling-caps": ["titl"], "lining-nums": ["lnum"], "oldstyle-nums": ["onum"],
  "proportional-nums": ["pnum"], "tabular-nums": ["tnum"], "diagonal-fractions": ["frac"], "stacked-fractions": ["afrc"],
  "ordinal": ["ordn"], "slashed-zero": ["zero"], "discretionary-ligatures": ["dlig"], "historical-ligatures": ["hlig"],
  "super": ["sups"], "sub": ["subs"],
}));

const walk = async (dir) =>
  (await Promise.all((await readdir(dir, { withFileTypes: true }).catch(() => [])).map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])))).flat();

const remembered = async (kind, inputs, make) => {
  const hash = createHash("sha256").update(RECIPE);
  for (const input of inputs) hash.update(input).update("\0");
  const file = join(cache, kind, hash.digest("hex"));
  const hit = await readFile(file).catch(() => undefined);
  if (hit) return hit.length > 0 ? hit : undefined;
  const out = await make();
  await mkdir(dirname(file), { recursive: true }).then(() => writeFile(file, out ?? Buffer.alloc(0))).catch(() => {});
  return out;
};

const compress = async (file) => {
  const body = await readFile(file);
  if (body.length < MIN_TEXT) return 0;
  const br = await remembered("br", [body], () => brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }));
  const gz = await remembered("gz", [body], () => gzipSync(body, { level: 9 }));
  if (br.length < body.length) await writeFile(`${file}.br`, br);
  if (gz.length < body.length) await writeFile(`${file}.gz`, gz);
  return body.length - br.length;
};

const char = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");

const charactersIn = (text) =>
  text
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => char(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => char(Number(d)))
    .replace(/\\u\{?([0-9a-f]{4,6})\}?/gi, (_, h) => char(parseInt(h, 16)))
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => char(parseInt(h, 16)));

const featuresIn = (css) => [
  ...[...css.matchAll(/font-feature-settings\s*:([^;}]*)/gi)].flatMap((m) => [...m[1].matchAll(/["']([\x20-\x7e]{4})["']/g)].map((t) => t[1])),
  ...[...css.matchAll(/font-variant[a-z-]*\s*:([^;}]*)/gi)].flatMap((m) => m[1].trim().split(/\s+/).flatMap((k) => VARIANT_FEATURES.get(k.toLowerCase()) ?? [])),
];

const subset = async (file, text, keep) => {
  const body = await readFile(file);
  const format = FONT.get(extname(file).toLowerCase());
  const out = await remembered("font", [body, format, text, keep.join(",")], () => subsetFont(body, text, { targetFormat: format, keepFeatures: keep }).catch(() => undefined));
  if (!out || out.length >= body.length) return 0;
  await writeFile(file, out);
  return body.length - out.length;
};

const webp = async (file) => {
  const body = await readFile(file);
  const size = body.length;
  if (size < MIN_PHOTO) return 0;
  const png = extname(file).toLowerCase() === ".png";
  const tries = png ? [{ lossless: true, effort: 5 }, { quality: 90, alphaQuality: 100, effort: 5 }] : [{ quality: 82, effort: 5 }];
  const out = await remembered("webp", [body, png ? "png" : "photo"], async () => {
    for (const opts of tries) {
      const out = await sharp(body, { animated: false }).webp(opts).toBuffer().catch(() => undefined);
      if (out && out.length <= size * 0.9) return out;
    }
    return undefined;
  });
  if (!out) return 0;
  await writeFile(`${file}.webp`, out);
  return size - out.length;
};

const files = await walk(root);
const saved = { text: 0, images: 0, fonts: 0 };
const elsewhere = [...(await walk(server)), ...(await walk(content))].filter((f) => TEXT.has(extname(f).toLowerCase()));
const texts = await Promise.all([...files.filter((f) => TEXT.has(extname(f).toLowerCase())), ...elsewhere].map((f) => readFile(f, "utf8")));
const drawn = [...new Set([...ALWAYS, ...texts.flatMap((t) => Array.from(charactersIn(t)))])].join("");
const keep = [...new Set([...BROWSER_FEATURES, ...texts.flatMap(featuresIn)])];
for (const f of files.filter((f) => FONT.has(extname(f).toLowerCase()))) saved.fonts += await subset(f, drawn, keep);
for (const f of files) {
  const ext = extname(f).toLowerCase();
  if (TEXT.has(ext)) saved.text += await compress(f);
  else if (PHOTO.has(ext)) saved.images += await webp(f);
}
console.log(JSON.stringify({ level: "info", msg: "optimised", textSavedBytes: saved.text, imageSavedBytes: saved.images, fontSavedBytes: saved.fonts }));
