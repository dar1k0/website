import { collection, query, where, onSnapshot, addDoc, serverTimestamp, orderBy } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from './firebase.js'; // Import db from the central file
import { createHitlElement, createHistoryElement } from './ui.js';
import { loadSessionAnalytics } from './analytics.js';

const tasksContainer = document.getElementById('tasks-container');
const noTasksMessage = document.getElementById('no-tasks-message');
const queryInput = document.getElementById('query-input');
const submitButton = document.getElementById('submit-query');
const submissionStatus = document.getElementById('submission-status');
const historyContainer = document.getElementById('history-container');
const noHistoryMessage = document.getElementById('no-history-message');
const historyToggleContainer = document.getElementById('history-toggle-container');
const historyToggleButton = document.getElementById('history-toggle-btn');

export function initializeDashboardListeners() {
    let listeners = [];

    submitButton.addEventListener('click', async () => {
        const description = queryInput.value.trim();
        if (!description) return;
        submitButton.disabled = true;
        try {
            await addDoc(collection(db, "admin_tasks"), { description, status: "submitted_by_admin", timestamp: serverTimestamp() });
            submissionStatus.textContent = "Task submitted.";
            setTimeout(() => submissionStatus.textContent = '', 3000);
        } catch (error) {
            submissionStatus.textContent = "Error submitting task.";
        } finally {
            submitButton.disabled = false;
            queryInput.value = '';
        }
    });

    historyToggleButton.addEventListener('click', () => {
        const isExpanded = historyContainer.classList.toggle('is-expanded');
        historyToggleButton.textContent = isExpanded ? 'Show Less' : 'Show More';
    });

    const q = query(collection(db, "hitl_tasks"), where("status", "==", "pending"));
    const hitlUnsubscribe = onSnapshot(q, (snapshot) => {
        noTasksMessage.style.display = snapshot.empty ? 'block' : 'none';
        snapshot.docChanges().forEach((change) => {
            const el = document.getElementById(`hitl-${change.doc.id}`);
            if (change.type === "added" && !el) tasksContainer.appendChild(createHitlElement(change.doc.id, change.doc.data()));
            if (change.type === "removed" && el) el.remove();
        });
    });
    listeners.push(hitlUnsubscribe);

    const historyQuery = query(collection(db, "admin_tasks"), orderBy("timestamp", "desc"));
    const historyUnsubscribe = onSnapshot(historyQuery, (snapshot) => {
        noHistoryMessage.style.display = snapshot.empty ? 'block' : 'none';
        historyContainer.innerHTML = '';
        if (!snapshot.empty) historyContainer.appendChild(noHistoryMessage);
        snapshot.forEach(doc => historyContainer.appendChild(createHistoryElement(doc.id, doc.data())));
        const historyItems = historyContainer.querySelectorAll('.history-item');
        historyToggleContainer.style.display = historyItems.length > 2 ? 'block' : 'none';
    });
    listeners.push(historyUnsubscribe);

    loadSessionAnalytics();

    // Return a function that unsubscribes from all listeners
    return () => listeners.forEach(unsubscribe => unsubscribe());
}
