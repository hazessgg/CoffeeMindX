"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const roots = [
    path.join(root, "server.js"),
    path.join(root, "server"),
    path.join(root, "netlify", "functions"),
    path.join(root, "netlify", "functions"),
    path.join(root, "Client", "src", "javascript"),
    path.join(root, "test")
];
const sourceFiles = [];

function collect(target) {
    if (!fs.existsSync(target)) return;
    const stats = fs.statSync(target);
    if (stats.isFile()) {
        if (target.endsWith(".js")) sourceFiles.push(target);
        return;
    }

    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        if (entry.isDirectory()) collect(path.join(target, entry.name));
        else if (entry.isFile() && entry.name.endsWith(".js")) {
            sourceFiles.push(path.join(target, entry.name));
        }
    }
}

for (const target of roots) collect(target);

for (const file of sourceFiles) {
    const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    if (result.status !== 0) {
        process.stderr.write(result.stderr || result.stdout);
        process.exit(result.status || 1);
    }
}

console.log(`Syntax check passed for ${sourceFiles.length} JavaScript files.`);
