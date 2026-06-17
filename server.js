// Minimal zero-dependency firmware upload server.
// Run:  node server.js   then open http://localhost:3000
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = 3000;
const DATA_DIR = path.join(__dirname, "firmware_files"); // where uploads are stored
const INDEX_FILE = path.join(__dirname, "index.html");

// Make sure the storage folder exists.
fs.mkdirSync(DATA_DIR, { recursive: true });

// Strip any path components so a filename can never escape DATA_DIR.
function safeName(name) {
  return path.basename(name || "").replace(/[^a-zA-Z0-9._-]/g, "_");
}

function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // --- Serve the page ---
  if (req.method === "GET" && url.pathname === "/") {
    fs.readFile(INDEX_FILE, (err, data) => {
      if (err) {
        res.writeHead(500);
        return res.end("index.html not found");
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(data);
    });
    return;
  }

  // --- List uploaded files ---
  if (req.method === "GET" && url.pathname === "/files") {
    fs.readdir(DATA_DIR, (err, names) => {
      if (err) return sendJSON(res, 500, { error: "cannot read folder" });
      const files = names.map((n) => {
        const stat = fs.statSync(path.join(DATA_DIR, n));
        return { name: n, size: stat.size, uploaded: stat.mtimeMs };
      });
      files.sort((a, b) => b.uploaded - a.uploaded);
      sendJSON(res, 200, files);
    });
    return;
  }

  // --- Upload (raw body, filename passed via header) ---
  if (req.method === "POST" && url.pathname === "/upload") {
    const name = safeName(req.headers["x-filename"]);
    if (!name) return sendJSON(res, 400, { error: "missing filename" });

    const dest = fs.createWriteStream(path.join(DATA_DIR, name));
    req.pipe(dest);
    req.on("error", () => sendJSON(res, 500, { error: "upload failed" }));
    dest.on("finish", () => {
      // Keep only the latest upload: remove every other file in the folder.
      for (const other of fs.readdirSync(DATA_DIR)) {
        if (other !== name) {
          try { fs.unlinkSync(path.join(DATA_DIR, other)); } catch {}
        }
      }
      sendJSON(res, 200, { ok: true, name });
    });
    dest.on("error", () => sendJSON(res, 500, { error: "write failed" }));
    return;
  }

  // --- Download the current firmware (only one file is ever stored) ---
  if (req.method === "GET" && url.pathname === "/download") {
    const names = fs.readdirSync(DATA_DIR);
    if (names.length === 0) {
      res.writeHead(404);
      return res.end("no firmware available");
    }
    const name = names[0];
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name}"`,
    });
    fs.createReadStream(path.join(DATA_DIR, name)).pipe(res);
    return;
  }

  res.writeHead(404);
  res.end("not found");
});

server.listen(PORT, () => {
  console.log(`Firmware upload server running:  http://localhost:${PORT}`);
  console.log(`Files are stored in:  ${DATA_DIR}`);
});
