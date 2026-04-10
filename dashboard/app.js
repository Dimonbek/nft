const API_URL = 'http://localhost:3000/api';
let authToken = localStorage.getItem('adminToken');

// DOM Elements
const loginScreen = document.getElementById('login-screen');
const dashboardScreen = document.getElementById('dashboard-screen');
const loginBtn = document.getElementById('login-btn');
const logoutBtn = document.getElementById('logout-btn');
const passwordInput = document.getElementById('admin-password');
const dealsGrid = document.getElementById('deals-grid');
const refreshBtn = document.getElementById('refresh-btn');
const activeDealsCount = document.getElementById('active-deals-count');

// Init
if (authToken) {
    showDashboard();
}

async function login() {
    const password = passwordInput.value;
    try {
        const res = await fetch(`${API_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password })
        });
        const data = await res.json();
        if (data.success) {
            authToken = data.token;
            localStorage.setItem('adminToken', authToken);
            showDashboard();
        } else {
            alert('Invalid password!');
        }
    } catch (err) {
        alert('Server error. Make sure the bot is running!');
    }
}

function logout() {
    localStorage.removeItem('adminToken');
    authToken = null;
    dashboardScreen.classList.add('hidden');
    loginScreen.classList.remove('hidden');
}

function showDashboard() {
    loginScreen.classList.add('hidden');
    dashboardScreen.classList.remove('hidden');
    loadDeals();
}

async function loadDeals() {
    try {
        const res = await fetch(`${API_URL}/deals`);
        const deals = await res.json();
        renderDeals(deals);
        activeDealsCount.textContent = deals.filter(d => d.status !== 'COMPLETED').length;
    } catch (err) {
        console.error('Failed to load deals', err);
    }
}

function renderDeals(deals) {
    dealsGrid.innerHTML = deals.map((deal, index) => `
        <div class="glass-card deal-card" style="animation-delay: ${index * 0.1}s">
            <div class="deal-header">
                <strong>Deal #${deal.id.split('-')[0]}</strong>
                <span class="status-badge status-${deal.status.toLowerCase()}">${deal.status}</span>
            </div>
            <div class="deal-details">
                <p><strong>Item:</strong> ${deal.itemInfo}</p>
                <p><strong>Seller:</strong> TG:${deal.sellerTgId}</p>
                <p><strong>Buyer:</strong> ${deal.buyerId || 'TG:' + deal.buyerTgId}</p>
                <p><strong>Amount:</strong> ${deal.amount || 0} TON</p>
            </div>
            <div class="actions">
                ${deal.status === 'PENDING' ? `
                    <button onclick="updateStatus('${deal.id}', 'PAID')">✅ Confirm Payment</button>
                    <button class="btn-secondary" onclick="updateStatus('${deal.id}', 'CANCELLED')">❌ Cancel</button>
                ` : ''}
                ${deal.status === 'PAID' ? `
                    <button onclick="payout('${deal.id}')">💰 Trigger Payout (95%)</button>
                ` : ''}
                <button class="btn-secondary" onclick="window.open('https://tonviewer.com/${deal.id}', '_blank')">🔍 View Tx</button>
            </div>
        </div>
    `).join('');
}

async function updateStatus(id, status) {
    if (!confirm(`Are you sure you want to change status to ${status}?`)) return;
    try {
        await fetch(`${API_URL}/deals/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status })
        });
        loadDeals();
    } catch (err) {
        alert('Action failed');
    }
}

async function payout(id) {
    if (!confirm('This will attempt to send 95% of the TON to the seller. Proceed?')) return;
    try {
        const res = await fetch(`${API_URL}/deals/${id}/payout`, { method: 'POST' });
        const data = await res.json();
        if (data.success) {
            alert('Payout successful! Deal marked as COMPLETED.');
            loadDeals();
        } else {
            alert('Payout failed: ' + data.error);
        }
    } catch (err) {
        alert('Server error during payout');
    }
}

// Event Listeners
loginBtn.addEventListener('click', login);
logoutBtn.addEventListener('click', logout);
refreshBtn.addEventListener('click', loadDeals);
passwordInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') login();
});
