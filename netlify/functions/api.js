"use strict";

// Netlify rewrites /api/* to this function. Strip the function's internal
// prefix so Express receives the original /api/... URL.
const serverless = require("serverless-http");
const { app } = require("../../server");

const handler = serverless(app, {
    basePath: "/.netlify/functions/api",
    binary: ["image/*", "font/*", "application/pdf"]
});

exports.handler = async (event, context) => {
    context.callbackWaitsForEmptyEventLoop = false;
    return handler(event, context);
};
