const express = require('express');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcrypt');
const { exec } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Config
const configPath = path.join(__dirname, 'config.json');
let allowedServices = [];
if (fs.existsSync(configPath)) {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    allowedServices = config.allowedServices || [];
}

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
    secret: process.env.SESSION_SECRET || 'fallback_secret_change_me',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production', // true for HTTPS behind proxy
        sameSite: 'strict',
        maxAge: 24 * 60 * 60 * 1000 // 1 day
    }
}));

// Rate limiting for login
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // Limit each IP to 5 login requests per windowMs
    message: { error: 'Too many login attempts, please try again later.' }
});

// Auth Middleware
const isAuthenticated = (req, res, next) => {
    if (req.session.authenticated) {
        return next();
    }
    res.status(401).json({ error: 'Unauthorized' });
};

// --- AUTH ROUTES ---
app.post('/api/login', loginLimiter, async (req, res) => {
    const { password } = req.body;
    const correctPassword = process.env.DASHBOARD_PASSWORD;
    
    if (!password || !correctPassword) {
        return res.status(500).json({ error: 'Server configuration error' });
    }

    let match = false;
    if (correctPassword.startsWith('$2')) {
        match = await bcrypt.compare(password, correctPassword);
    } else {
        match = (password === correctPassword);
    }

    if (match) {
        req.session.authenticated = true;
        res.json({ success: true });
    } else {
        res.status(401).json({ error: 'Invalid password' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

app.get('/api/session', (req, res) => {
    res.json({ authenticated: !!req.session.authenticated });
});

// --- API ROUTES ---

// 1. Port Monitor
app.get('/api/ports', isAuthenticated, (req, res) => {
    exec('ss -tulnp', (error, stdout, stderr) => {
        if (error) {
            // fallback to netstat if ss is not available
            exec('netstat -tulnp', (err2, out2, err2_err) => {
                if (err2) {
                    return res.status(500).json({ error: 'Failed to fetch ports' });
                }
                parsePorts(out2, res, true);
            });
            return;
        }
        parsePorts(stdout, res, false);
    });
});

function parsePorts(output, res, isNetstat) {
    const lines = output.trim().split('\n').slice(1);
    const ports = [];
    const usedPortNumbers = new Set();
    
    lines.forEach(line => {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 5) return;
        
        let protocol, localAddr, pidProg;
        if (isNetstat) {
            protocol = parts[0];
            localAddr = parts[3];
            pidProg = parts[6] || '-';
        } else {
            protocol = parts[0];
            localAddr = parts[4];
            pidProg = parts[6] || '-';
        }

        const addrParts = localAddr.split(':');
        const port = parseInt(addrParts[addrParts.length - 1], 10);
        
        if (!isNaN(port)) {
            usedPortNumbers.add(port);
            ports.push({
                protocol,
                localAddress: localAddr,
                port,
                process: pidProg
            });
        }
    });

    const commonPorts = [80, 443, 3000, 5432, 6379, 8080, 8443, 27017];
    const freeCommonPorts = commonPorts.filter(p => !usedPortNumbers.has(p));

    res.json({
        ports,
        freeCommonPorts
    });
}

// 2. System Resources
app.get('/api/system', isAuthenticated, (req, res) => {
    const cpus = os.cpus();
    const loadAvg = os.loadavg();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const uptime = os.uptime();

    exec('df -h --output=source,size,used,avail,pcent,target', (err, stdout) => {
        let disks = [];
        if (!err) {
            const lines = stdout.trim().split('\n').slice(1);
            disks = lines.map(line => {
                const parts = line.trim().split(/\s+/);
                // Handle paths with spaces carefully by keeping first 5 and joining the rest
                if (parts.length >= 6) {
                    return {
                        source: parts[0],
                        size: parts[1],
                        used: parts[2],
                        avail: parts[3],
                        pcent: parts[4],
                        target: parts.slice(5).join(' ')
                    };
                }
            }).filter(Boolean);
        }

        res.json({
            cpuInfo: cpus[0].model,
            cores: cpus.length,
            loadAverage: loadAvg,
            ram: {
                total: totalMem,
                free: freeMem,
                used: usedMem,
                pcent: ((usedMem / totalMem) * 100).toFixed(2)
            },
            uptime,
            disks
        });
    });
});

// 3. Service Control
app.get('/api/services', isAuthenticated, async (req, res) => {
    const statuses = {};
    for (const service of allowedServices) {
        try {
            const isActive = await new Promise(resolve => {
                exec(`systemctl is-active ${service}`, (err, stdout) => {
                    resolve(stdout.trim());
                });
            });
            statuses[service] = isActive;
        } catch (e) {
            statuses[service] = 'unknown';
        }
    }
    res.json({ services: statuses });
});

app.post('/api/services/:action', isAuthenticated, (req, res) => {
    const { action } = req.params;
    const { service } = req.body;

    if (!['start', 'stop', 'restart'].includes(action)) {
        return res.status(400).json({ error: 'Invalid action' });
    }

    if (!allowedServices.includes(service)) {
        return res.status(403).json({ error: 'Service not in whitelist' });
    }

    exec(`sudo systemctl ${action} ${service}`, (err, stdout, stderr) => {
        if (err) {
            return res.status(500).json({ error: 'Command failed', details: stderr });
        }
        res.json({ success: true, message: `${service} ${action}ed successfully.` });
    });
});

// 4. Log Viewer
app.get('/api/logs', isAuthenticated, (req, res) => {
    const { service } = req.query;
    
    if (!allowedServices.includes(service)) {
        return res.status(403).json({ error: 'Service not in whitelist' });
    }

    exec(`journalctl -u ${service} -n 200 --no-pager`, (err, stdout, stderr) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to fetch logs', details: stderr });
        }
        res.json({ logs: stdout });
    });
});

app.listen(PORT, '127.0.0.1', () => {
    console.log(`VPS Dashboard listening at http://127.0.0.1:${PORT}`);
});
