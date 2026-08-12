# VPS Dashboard

A production-ready Node.js + Express web dashboard for managing an Ubuntu/Debian VPS.

## Deployment Guide

Follow these steps to deploy this dashboard securely to your VPS on the domain `vps.aaryavtech.online`.

### 1. DNS Setup
Create an **A Record** in your domain registrar's DNS settings:
- **Name:** `vps`
- **Target/IP:** `<Your VPS Public IP>`
- Wait for DNS to propagate.

### 2. Move Project Files
It is recommended to deploy the dashboard to `/opt/vps-dashboard`.
```bash
# Example
sudo cp -r vps-dashboard /opt/
cd /opt/vps-dashboard
npm install
```

### 3. Configuration
Copy the `.env.example` file to `.env` and configure your secure passwords:
```bash
cp .env.example .env
nano .env
```
Ensure you have set a strong `DASHBOARD_PASSWORD` and `SESSION_SECRET`.

Configure `config.json` with the services you want to allow to be restarted or monitored.

### 4. Sudoers Configuration
The Node.js app requires passwordless `sudo` access to run `systemctl` on ONLY the whitelisted services.
Assume you are running the app as the user `vpsadmin` (replace with your actual non-root user).
```bash
sudo visudo -f /etc/sudoers.d/vps-dashboard
```
Add the following line, carefully listing each service defined in your `config.json`:
```
vpsadmin ALL=(ALL) NOPASSWD: /bin/systemctl start nginx, /bin/systemctl stop nginx, /bin/systemctl restart nginx, /bin/systemctl start vps-dashboard, /bin/systemctl stop vps-dashboard, /bin/systemctl restart vps-dashboard, /bin/systemctl start ssh, /bin/systemctl stop ssh, /bin/systemctl restart ssh
```
*(Make sure to update the above with your actual user and service list)*

### 5. Install Systemd Service
The application needs to run persistently.
```bash
sudo cp deploy/vps-dashboard.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable vps-dashboard
sudo systemctl start vps-dashboard
```

### 6. Install Nginx and Let's Encrypt (Certbot)
Install the required packages:
```bash
sudo apt update
sudo apt install nginx certbot python3-certbot-nginx
```

Copy the provided Nginx config:
```bash
sudo cp deploy/nginx-vps-dashboard.conf /etc/nginx/sites-available/vps-dashboard.conf
sudo ln -s /etc/nginx/sites-available/vps-dashboard.conf /etc/nginx/sites-enabled/
```

Test Nginx config and reload:
```bash
sudo nginx -t
sudo systemctl reload nginx
```

Obtain a free SSL Certificate and configure it automatically with Nginx:
```bash
sudo certbot --nginx -d vps.aaryavtech.online
```
Certbot installs a cron job or systemd timer automatically to handle renewals.

### 7. Firewall (UFW) Setup
Ensure UFW is enabled and only allows HTTP, HTTPS, and SSH. Block the internal node port (3000) from the outside:
```bash
sudo ufw allow 'Nginx Full'
sudo ufw allow OpenSSH
sudo ufw deny 3000/tcp  # Block direct access to the Node.js backend
sudo ufw enable
```

### 8. Final Pre-Flight Checklist
Before calling it done, verify:
- [ ] You have a strong, secure password in `.env`.
- [ ] HTTPS is working correctly when visiting `https://vps.aaryavtech.online`.
- [ ] You cannot access the app on `http://<YOUR_IP>:3000`.
- [ ] You can log in and view system stats.
- [ ] Only whitelisted services can be started/stopped.
