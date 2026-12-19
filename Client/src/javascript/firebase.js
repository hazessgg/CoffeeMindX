
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";

import { getAuth } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";

import { getFirestore } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

// Thay bằng Firebase Config của bạn
const firebaseConfig = {
  apiKey: "AIzaSyCtwr5mVCyXEPr-b8c6Mr377xOhDzUGgvc",
  authDomain: "coffemindx-8d7cb.firebaseapp.com",
  projectId: "coffemindx-8d7cb",
  storageBucket: "coffemindx-8d7cb.firebasestorage.app",
  messagingSenderId: "242956252289",
  appId: "1:242956252289:web:d564154101359bb3eb0980",
  measurementId: "G-DB8GH09T97"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase Authentication and get a reference to the service
const auth = getAuth(app);

// Initialize Cloud Firestore and get a reference to the service
const db = getFirestore(app);

export { app, auth, db };
