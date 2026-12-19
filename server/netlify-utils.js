"use strict";

const FUNCTION_PREFIX = "/.netlify/functions/api";

function normalizeNetlifyEvent(event) {
    const incomingPath = typeof event.path === "string"
        ? event.path
        : new URL(event.rawUrl).pathname;
    const pathname = incomingPath === FUNCTION_PREFIX
        ? "/"
        : incomingPath.startsWith(`${FUNCTION_PREFIX}/`)
            ? incomingPath.slice(FUNCTION_PREFIX.length)
            : incomingPath;
    const rawUrl = new URL(
        event.rawUrl || `https://${event.headers?.host || "localhost"}${incomingPath}`
    );
    rawUrl.pathname = pathname;

    return {
        ...event,
        path: pathname,
        rawPath: pathname,
        rawUrl: rawUrl.toString()
    };
}

module.exports = { normalizeNetlifyEvent };
