// The page's libraries for the desktop app. In a browser the workspace loads its PDF, Word, zip, photo-data, OCR, QR
// and map libraries from public CDNs (cached after the first visit). The installer carries its own copies, so a
// first run with no internet still reads a PDF: prepare.js copies them from desktop/node_modules into
// app/page-libs, the server serves that folder, and main.js sends each CDN request there. The development setup
// and the web app are unchanged. test/e2e/helpers.js uses the same table to run the browser tests offline.
const fs = require("fs");
const path = require("path");

// The versions the pages ask the CDNs for; desktop/package.json's devDependencies pin the same ones
const PACKAGES = {
  "pdfjs-dist": "3.11.174", "mammoth": "1.6.0", "idb-keyval": "6.3.0", "fflate": "0.8.2", "exifr": "7.1.3", "pdf-lib": "1.17.1",
  "qrcode-generator": "1.4.4", "leaflet": "1.9.4", "tesseract.js": "7.0.0", "tesseract.js-core": "7.0.0", "@tesseract.js-data/eng": "1.0.0"
};
// How a CDN address ends -> the file inside node_modules
const LIBS = {
  "pdf.js/3.11.174/pdf.min.js": "pdfjs-dist/build/pdf.min.js",
  "pdf.js/3.11.174/pdf.worker.min.js": "pdfjs-dist/build/pdf.worker.min.js",
  "mammoth/1.6.0/mammoth.browser.min.js": "mammoth/mammoth.browser.min.js",
  "idb-keyval/6.3.0/umd.js": "idb-keyval/dist/umd.js",
  "fflate@0.8.2/umd/index.js": "fflate/umd/index.js",
  "exifr@7.1.3/dist/full.umd.js": "exifr/dist/full.umd.js",
  "pdf-lib@1.17.1/dist/pdf-lib.min.js": "pdf-lib/dist/pdf-lib.min.js",
  "qrcode-generator@1.4.4/qrcode.js": "qrcode-generator/qrcode.js",
  "leaflet@1.9.4/dist/leaflet.js": "leaflet/dist/leaflet.js",
  "leaflet@1.9.4/dist/leaflet.css": "leaflet/dist/leaflet.css"
};
// Folders asked for file by file (tesseract.js loads its worker, core and language data from these)
const DIRS = {
  "tesseract.js@7.0.0/dist/": "tesseract.js/dist/",
  "tesseract.js-core@7.0.0/": "tesseract.js-core/",
  "@tesseract.js-data/eng@1.0.0/4.0.0_best_int/": "@tesseract.js-data/eng/4.0.0_best_int/",
  "leaflet@1.9.4/dist/images/": "leaflet/dist/images/"
};
const HOSTS = ["cdnjs.cloudflare.com", "cdn.jsdelivr.net"];
// Which files of a folder go into the installer (the rest are source maps, other builds and readmes)
const KEEP = /\.(js|wasm|gz|css|png)$/;

/** A CDN address -> its path under node_modules (and under app/page-libs), or "" when it isn't one of ours */
function localPath(url) {
  let u;
  try { u = new URL(String(url)); } catch { return ""; }
  if (!HOSTS.includes(u.hostname)) return "";
  const p = decodeURIComponent(u.pathname);
  const lib = Object.keys(LIBS).find(end => p.endsWith(`/${end}`));
  if (lib) return LIBS[lib];
  const dir = Object.keys(DIRS).find(d => p.includes(`/${d}`));
  if (!dir) return "";
  const rest = p.split(`/${dir}`)[1];
  if (!rest || rest.includes("..") || !KEEP.test(rest)) return "";
  return DIRS[dir] + rest;
}

/** Copies the libraries from <from>/node_modules into <to>; returns how many files. Throws if a package is missing or another version. */
function copyInto(from, to) {
  let n = 0;
  for (const [name, version] of Object.entries(PACKAGES)) {
    const pkg = path.join(from, name, "package.json");
    if (!fs.existsSync(pkg)) throw new Error(`The page library ${name} isn't installed: run npm install in desktop/`);
    const has = JSON.parse(fs.readFileSync(pkg, "utf8")).version;
    if (has !== version) throw new Error(`The page library ${name} is ${has}, but the pages ask for ${version}`);
  }
  const put = rel => {
    const src = path.join(from, rel), dest = path.join(to, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    n++;
  };
  for (const rel of Object.values(LIBS)) put(rel);
  for (const rel of Object.values(DIRS)) {
    for (const f of fs.readdirSync(path.join(from, rel))) {
      if (KEEP.test(f) && fs.statSync(path.join(from, rel, f)).isFile()) put(rel + f);
    }
  }
  return n;
}

module.exports = { PACKAGES, LIBS, DIRS, HOSTS, localPath, copyInto };
