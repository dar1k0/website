import { doc, updateDoc, query, collection, where, orderBy, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from './firebase.js'; // Import db from the central file

let activeLogSubscription = null;

function escapeHtml(unsafe) {
    return (unsafe || '').toString().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function getStatusColor(status) {
    return { 'completed': 'bg-green-600', 'failed': 'bg-red-600', 'processing': 'bg-blue-600', 'submitted_by_admin': 'bg-yellow-600' }[status] || 'bg-gray-500';
}

async function handleApproval(id, action, el) {
    el.querySelectorAll('button').forEach(b => b.disabled = true);
    await updateDoc(doc(db, "hitl_tasks", id), { status: action });
}

function startLogStream(taskId, logStreamElement) {
    if (activeLogSubscription) activeLogSubscription();
    logStreamElement.innerHTML = '';
    const logQuery = query(collection(db, "logs"), where("task_id", "==", taskId), orderBy("timestamp"));
    activeLogSubscription = onSnapshot(logQuery, (snapshot) => {
        snapshot.docChanges().forEach((change) => {
            if (change.type === "added") {
                const logEntry = document.createElement('div');
                logEntry.className = 'log-entry';
                logEntry.textContent = change.doc.data().message;
                logStreamElement.appendChild(logEntry);
                logStreamElement.scrollTop = logStreamElement.scrollHeight;
            }
        });
    });
}

export function createHitlElement(id, task) {
    const div = document.createElement('div');
    div.id = `hitl-${id}`;
    div.className = 'border border-slate-700 rounded-lg p-4 flex items-center justify-between';
    div.innerHTML = `<p class="font-medium text-gray-200">${escapeHtml(task.description)}</p>`;
    const buttons = document.createElement('div');
    buttons.className = 'flex space-x-2';
    const approveBtn = document.createElement('button');
    approveBtn.textContent = 'Approve';
    approveBtn.className = 'px-3 py-1 bg-green-600 text-white rounded hover:bg-green-700';
    const rejectBtn = document.createElement('button');
    rejectBtn.textContent = 'Reject';
    rejectBtn.className = 'px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700';
    buttons.append(approveBtn, rejectBtn);
    div.appendChild(buttons);
    approveBtn.onclick = () => handleApproval(id, 'approved', div);
    rejectBtn.onclick = () => handleApproval(id, 'rejected', div);
    return div;
}

export function createHistoryElement(id, task) {
    const div = document.createElement('div');
    div.className = 'history-item border border-slate-700 rounded-lg p-4 bg-slate-900/50';
    div.id = `history-${id}`;
    const statusBadge = `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(task.status)} text-white">${task.status}</span>`;
    const resultHtml = task.result ? `<pre class="bg-slate-900 p-3 rounded-md mt-2 text-sm whitespace-pre-wrap">${escapeHtml(task.result)}</pre>` : '';
    div.innerHTML = `
        <div class="flex justify-between items-center">
            <p class="text-gray-200 font-medium">${escapeHtml(task.description)}</p>
            <div class="flex items-center space-x-2">${statusBadge}<button class="log-toggle-btn p-1 rounded-full hover:bg-slate-700"><svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg></button></div>
        </div>
        <div class="result-container">${resultHtml}</div>
        <div class="log-container mt-2 border-t border-slate-700 pt-2" style="display: none;">
            <p class="text-xs font-semibold text-gray-400">Live Log Stream:</p>
            <div class="log-stream bg-slate-900 font-mono text-xs rounded p-2 mt-1 h-48 overflow-y-auto"></div>
        </div>`;
    div.querySelector('.log-toggle-btn').addEventListener('click', e => {
        e.stopPropagation();
        const logContainer = div.querySelector('.log-container');
        const isVisible = logContainer.style.display !== 'none';
        logContainer.style.display = isVisible ? 'none' : 'block';
        if (!isVisible) startLogStream(id, div.querySelector('.log-stream'));
    });
    return div;
}
