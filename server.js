const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const publicRoot = path.resolve(__dirname, "Client");
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 5500);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("PORT must be an integer between 1 and 65535.");
    process.exit(1);
}

const contentTypes = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2"
};

const server = http.createServer(async (request, response) => {
    let requestUrl;
    try {
        requestUrl = new URL(request.url, "http://localhost");
    } catch {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Bad Request");
        return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, {
            Allow: "GET, HEAD",
            "Content-Type": "text/plain; charset=utf-8"
        });
        response.end("Method Not Allowed");
        return;
    }

    let pathname;
    try {
        pathname = decodeURIComponent(requestUrl.pathname);
    } catch {
        response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Bad Request");
        return;
    }

    const requestedPath = path.resolve(publicRoot, `.${pathname}`);
    const relativePath = path.relative(publicRoot, requestedPath);
    if (
        relativePath === ".."
        || relativePath.startsWith(`..${path.sep}`)
        || path.isAbsolute(relativePath)
    ) {
        response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Forbidden");
        return;
    }

    try {
        let filePath = requestedPath;
        let stats = await fs.promises.stat(filePath);

        if (stats.isDirectory()) {
            filePath = path.join(filePath, "index.html");
            stats = await fs.promises.stat(filePath);
        }

        if (!stats.isFile()) {
            throw Object.assign(new Error("Not a file"), { code: "ENOENT" });
        }

        response.writeHead(200, {
            "Content-Length": stats.size,
            "Content-Type": contentTypes[path.extname(filePath).toLowerCase()]
                || "application/octet-stream",
            "X-Content-Type-Options": "nosniff"
        });

        if (request.method === "HEAD") {
            response.end();
            return;
        }

        const fileStream = fs.createReadStream(filePath);
        fileStream.on("error", error => {
            console.error(`Failed to read ${filePath}:`, error);
            if (response.headersSent) {
                response.destroy(error);
                return;
            }

            response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
            response.end("Internal Server Error");
        });
        fileStream.pipe(response);
    } catch (error) {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") {
            response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            response.end("Not Found");
            return;
        }

        console.error(`Failed to serve ${pathname}:`, error);
        response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Internal Server Error");
    }
});

server.on("error", error => {
    console.error(`Could not start server: ${error.message}`);
    process.exitCode = 1;
});

server.listen(port, host, () => {
    console.log(`CoffeMindX is running at http://${host}:${port}`);
    console.log(`Serving files from ${publicRoot}`);
});
