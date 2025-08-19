import { signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { auth } from './firebase.js'; // Import auth from the central file
import { initializeDashboardListeners } from './listeners.js';

const loginScreen = document.getElementById('login-screen');
const dashboardContent = document.getElementById('dashboard-content');
const loginButton = document.getElementById('login-button');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const loginError = document.getElementById('login-error');
const signOutButton = document.getElementById('sign-out-button');
const userEmailDisplay = document.getElementById('user-email');

let dashboardUnsubscribe = () => {};

export function setupAuthentication() {
    onAuthStateChanged(auth, user => {
        if (user) {
            loginScreen.classList.add('hidden');
            dashboardContent.classList.remove('hidden');
            userEmailDisplay.textContent = user.email;
            dashboardUnsubscribe = initializeDashboardListeners();
        } else {
            loginScreen.classList.remove('hidden');
            dashboardContent.classList.add('hidden');
            dashboardUnsubscribe(); // Unsubscribe from listeners on logout
            dashboardUnsubscribe = () => {};
        }
    });

    loginButton.addEventListener('click', async () => {
        try {
            await signInWithEmailAndPassword(auth, emailInput.value, passwordInput.value);
        } catch (error) {
            loginError.textContent = 'Failed to sign in.';
        }
    });

    signOutButton.addEventListener('click', () => signOut(auth));
}
