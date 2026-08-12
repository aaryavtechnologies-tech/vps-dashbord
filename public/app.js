// Auth State
let isAuthenticated = false;
const commonPortsConfig = [80, 443, 3000, 5432, 6379, 8080, 8443, 27017];

// Timers
let systemTimer;
let portsTimer;
let logsTimer;

// DOM Elements
const loginScreen = document.getElementById('login-screen');
const dashboardScreen = document.getElementById('dashboard-screen');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const logoutBtn = document.getElementById('logout-btn');
const navLinks = document.querySelectorAll('.nav-links li');
const tabContents = document.querySelectorAll('.tab-content');

// Check Session on Load
document.addEventListener('DOMContentLoaded', checkSession);

async function checkSession() {
    try {
        const res = await fetch('/api/session');
        const data = await res.json();
        if (data.authenticated) {
            isAuthenticated = true;
            showDashboard();
        } else {
            showLogin();
        }
    } catch (e) {
        showLogin();
    }
}

// Login
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = document.getElementById('password').value;
    try {
        const res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password })
        });
        const data = await res.json();
        
        if (res.ok && data.success) {
            isAuthenticated = true;
            document.getElementById('password').value = '';
            loginError.textContent = '';
            showDashboard();
        } else {
            loginError.textContent = data.error || 'Login failed';
        }
    } catch (e) {
        loginError.textContent = 'Server error';
    }
});

// Logout
logoutBtn.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    isAuthenticated = false;
    clearTimers();
    showLogin();
});

// UI Switch
function showLogin() {
    loginScreen.classList.remove('hidden');
    dashboardScreen.classList.add('hidden');
}

function showDashboard() {
    loginScreen.classList.add('hidden');
    dashboardScreen.classList.remove('hidden');
    
    // Initial fetch based on active tab
    const activeTab = document.querySelector('.nav-links li.active');
    if (activeTab) {
        activateTab(activeTab.dataset.target);
    }
}

// Tab Switching
navLinks.forEach(link => {
    link.addEventListener('click', () => {
        navLinks.forEach(l => l.classList.remove('active'));
        link.classList.add('active');
        
        tabContents.forEach(tab => tab.classList.add('hidden'));
        const targetId = link.dataset.target;
        document.getElementById(targetId).classList.remove('hidden');
        
        activateTab(targetId);
    });
});

function activateTab(tabId) {
    clearTimers();
    if (tabId === 'tab-system') {
        fetchSystem();
        systemTimer = setInterval(fetchSystem, 5000);
    } else if (tabId === 'tab-ports') {
        fetchPorts();
        portsTimer = setInterval(fetchPorts, 10000);
    } else if (tabId === 'tab-services') {
        fetchServices();
    } else if (tabId === 'tab-logs') {
        initLogsTab();
    }
}

function clearTimers() {
    clearInterval(systemTimer);
    clearInterval(portsTimer);
    clearInterval(logsTimer);
}

// Formatters
function formatUptime(seconds) {
    const d = Math.floor(seconds / (3600*24));
    const h = Math.floor(seconds % (3600*24) / 3600);
    const m = Math.floor(seconds % 3600 / 60);
    return `${d}d ${h}h ${m}m`;
}

function formatBytes(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024, sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'], i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// --- SYSTEM TAB ---
async function fetchSystem() {
    try {
        const res = await fetch('/api/system');
        if (res.status === 401) return checkSession();
        const data = await res.json();
        
        document.getElementById('system-uptime').textContent = `Uptime: ${formatUptime(data.uptime)}`;
        document.getElementById('cpu-model').textContent = data.cpuInfo;
        document.getElementById('cpu-cores').textContent = data.cores;
        document.getElementById('cpu-load').textContent = data.loadAverage.map(l => l.toFixed(2)).join(', ');
        
        document.getElementById('ram-text').textContent = `${formatBytes(data.ram.used)} / ${formatBytes(data.ram.total)}`;
        document.getElementById('ram-fill').style.width = `${data.ram.pcent}%`;
        
        const diskTbody = document.querySelector('#disk-table tbody');
        diskTbody.innerHTML = '';
        if (data.disks && Array.isArray(data.disks)) {
            data.disks.forEach(disk => {
                if (!disk || !disk.source) return;
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${disk.source}</td>
                    <td>${disk.size}</td>
                    <td>${disk.used}</td>
                    <td>${disk.avail}</td>
                    <td>${disk.pcent}</td>
                    <td>${disk.target}</td>
                `;
                diskTbody.appendChild(tr);
            });
        }
    } catch (e) {
        console.error('Failed to fetch system stats');
    }
}

// --- PORTS TAB ---
document.getElementById('refresh-ports').addEventListener('click', fetchPorts);
document.getElementById('port-search').addEventListener('input', (e) => {
    const term = e.target.value.toLowerCase();
    const rows = document.querySelectorAll('#ports-table tbody tr');
    rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        row.style.display = text.includes(term) ? '' : 'none';
    });
});

async function fetchPorts() {
    try {
        const res = await fetch('/api/ports');
        if (res.status === 401) return checkSession();
        const data = await res.json();
        
        // Render Common Ports Badges
        const badgesContainer = document.getElementById('common-ports-list');
        badgesContainer.innerHTML = '';
        
        const usedPortsSet = new Set(data.ports.map(p => p.port));
        
        commonPortsConfig.forEach(port => {
            const isFree = data.freeCommonPorts.includes(port) || !usedPortsSet.has(port);
            const badge = document.createElement('div');
            badge.className = 'port-badge';
            badge.innerHTML = `
                <div class="dot ${isFree ? 'free' : 'used'}"></div>
                ${port}
            `;
            badgesContainer.appendChild(badge);
        });
        
        // Render Ports Table
        const tbody = document.querySelector('#ports-table tbody');
        tbody.innerHTML = '';
        
        // Sort by port initially
        data.ports.sort((a, b) => a.port - b.port);
        
        data.ports.forEach(p => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${p.protocol}</td>
                <td>${p.localAddress}</td>
                <td>${p.port}</td>
                <td><span class="badge">${p.process}</span></td>
            `;
            tbody.appendChild(tr);
        });
        
        // Trigger search filter if active
        document.getElementById('port-search').dispatchEvent(new Event('input'));
    } catch (e) {
        console.error('Failed to fetch ports');
    }
}

// --- SERVICES TAB ---
document.getElementById('refresh-services').addEventListener('click', fetchServices);

async function fetchServices() {
    try {
        const res = await fetch('/api/services');
        if (res.status === 401) return checkSession();
        const data = await res.json();
        
        const tbody = document.querySelector('#services-table tbody');
        tbody.innerHTML = '';
        
        // Populate log select options here as well to keep them in sync
        const logSelect = document.getElementById('log-service-select');
        const currentSelectedLog = logSelect.value;
        logSelect.innerHTML = '<option value="">Select a service...</option>';
        
        Object.keys(data.services).forEach(service => {
            const status = data.services[service];
            const isRunning = status === 'active';
            const badgeClass = isRunning ? 'success' : (status === 'unknown' ? 'warning' : 'danger');
            
            // Add to table
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${service}</strong></td>
                <td><span class="badge ${badgeClass}">${status}</span></td>
                <td>
                    <button class="btn btn-icon btn-sm btn-action-start" onclick="controlService('${service}', 'start')" title="Start">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-action-stop" onclick="controlService('${service}', 'stop')" title="Stop">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="6" width="12" height="12"></rect></svg>
                    </button>
                    <button class="btn btn-icon btn-sm btn-action-restart" onclick="controlService('${service}', 'restart')" title="Restart">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><polyline points="3 3 3 8 8 8"></polyline></svg>
                    </button>
                </td>
            `;
            tbody.appendChild(tr);
            
            // Add to log dropdown
            const option = document.createElement('option');
            option.value = service;
            option.textContent = service;
            logSelect.appendChild(option);
        });
        
        if (currentSelectedLog && data.services[currentSelectedLog]) {
            logSelect.value = currentSelectedLog;
        }
    } catch (e) {
        console.error('Failed to fetch services');
    }
}

window.controlService = async (service, action) => {
    if (action === 'stop' || action === 'restart') {
        if (!confirm(`Are you sure you want to ${action} the ${service} service?`)) {
            return;
        }
    }
    
    try {
        const res = await fetch(`/api/services/${action}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ service })
        });
        
        const data = await res.json();
        if (data.success) {
            // refresh services list
            setTimeout(fetchServices, 1000);
        } else {
            alert(data.error || 'Failed to control service');
        }
    } catch (e) {
        alert('Request failed');
    }
}

// --- LOGS TAB ---
document.getElementById('refresh-logs').addEventListener('click', fetchLogs);
document.getElementById('log-service-select').addEventListener('change', () => {
    fetchLogs();
    setupLogTail();
});
document.getElementById('log-tail-toggle').addEventListener('change', setupLogTail);

function initLogsTab() {
    if (document.querySelector('#log-service-select').options.length <= 1) {
        // If not populated yet, fetch services
        fetchServices().then(() => fetchLogs());
    } else {
        fetchLogs();
        setupLogTail();
    }
}

async function fetchLogs() {
    const service = document.getElementById('log-service-select').value;
    const viewer = document.getElementById('log-viewer');
    
    if (!service) {
        viewer.textContent = 'Select a service to view its recent logs.';
        return;
    }
    
    try {
        const res = await fetch(`/api/logs?service=${service}`);
        if (res.status === 401) return checkSession();
        const data = await res.json();
        
        const isScrolledToBottom = viewer.scrollHeight - viewer.clientHeight <= viewer.scrollTop + 1;
        
        viewer.textContent = data.logs || 'No logs available.';
        
        // Auto scroll to bottom if we were already at the bottom or if it's a new fetch
        if (isScrolledToBottom || !logsTimer) {
            viewer.scrollTop = viewer.scrollHeight;
        }
    } catch (e) {
        viewer.textContent = 'Failed to fetch logs.';
    }
}

function setupLogTail() {
    clearInterval(logsTimer);
    const isTail = document.getElementById('log-tail-toggle').checked;
    const service = document.getElementById('log-service-select').value;
    
    if (isTail && service) {
        logsTimer = setInterval(fetchLogs, 3000); // Poll every 3 seconds for tailing
    }
}
