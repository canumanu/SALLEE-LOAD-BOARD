// After each build: stamp index.html's <script src="bundle.js"> with a version
// taken from bundle.js's contents (bundle.js?v=<hash>). Browsers then load the
// new board right after an upload instead of reusing their saved copy for up
// to 10 minutes (GitHub Pages caching).
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const root = path.join(__dirname, "..");
const hash = crypto.createHash("sha1").update(fs.readFileSync(path.join(root, "bundle.js"))).digest("hex").slice(0, 10);
const indexPath = path.join(root, "index.html");
const html = fs.readFileSync(indexPath, "utf8");
const next = html.replace(/<script src="bundle\.js(\?v=[^"]*)?"><\/script>/, `<script src="bundle.js?v=${hash}"></script>`);
if (next === html && !html.includes(`bundle.js?v=${hash}`)) {
  console.error('stamp-bundle: <script src="bundle.js"> not found in index.html');
  process.exit(1);
}
fs.writeFileSync(indexPath, next);
console.log(`index.html -> bundle.js?v=${hash}`);
