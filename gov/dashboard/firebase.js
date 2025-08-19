import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// Your web app's Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyDDvOwFVrPIwkFB5wEd2Xd3uCIWfXFXbmo",
    authDomain: "dashboard-3a1af.firebaseapp.com",
    projectId: "dashboard-3a1af",
    storageBucket: "dashboard-3a1af.appspot.com",
    messagingSenderId: "81152846205",
    appId: "1:81152846205:web:8fa08a76f10c93bdf64414",
    measurementId: "G-T2D2254G3K"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize and export Firebase services
export const db = getFirestore(app);
export const auth = getAuth(app);
