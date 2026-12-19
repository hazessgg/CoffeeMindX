"use strict";

const fs = require("node:fs");
const { applicationDefault, cert, getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

function initializeFirebaseAdmin(environment = process.env) {
    const projectId = environment.FIREBASE_PROJECT_ID;
    if (!projectId) {
        throw new Error("FIREBASE_PROJECT_ID is not configured.");
    }

    const appName = "coffemindx-web";
    let app = getApps().find(existing => existing.name === appName);
    if (!app) {
        let credential;
        if (environment.FIREBASE_SERVICE_ACCOUNT_JSON) {
            let serviceAccount;
            try {
                serviceAccount = JSON.parse(environment.FIREBASE_SERVICE_ACCOUNT_JSON);
            } catch {
                throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.");
            }
            credential = cert(serviceAccount);
        } else if (environment.GOOGLE_APPLICATION_CREDENTIALS) {
            if (!fs.existsSync(environment.GOOGLE_APPLICATION_CREDENTIALS)) {
                throw new Error("GOOGLE_APPLICATION_CREDENTIALS does not point to a readable file.");
            }
            credential = applicationDefault();
        } else if (environment.K_SERVICE || environment.GOOGLE_CLOUD_PROJECT) {
            credential = applicationDefault();
        } else {
            throw new Error(
                "Configure FIREBASE_SERVICE_ACCOUNT_JSON or Google Application Default Credentials."
            );
        }

        app = initializeApp({ credential, projectId }, appName);
    }

    return {
        auth: getAuth(app),
        db: getFirestore(app)
    };
}

module.exports = { initializeFirebaseAdmin };
