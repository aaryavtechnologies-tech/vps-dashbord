#!/bin/bash

# VPS Dashboard Deployment Script
# Run this script with sudo (or as root) on your VPS.

DOMAIN="vps.aaryavtech.online"
APP_DIR="/opt/vps-dashboard"
USER_ACCOUNT="vpsadmin" # Change this if you run the app under a different user
PORT=3000

echo "🚀 Starting deployment for VPS Dashboard on $DOMAIN..."

# Check if run as root
if [ "$EUID" -ne 0 ]; then
  echo "❌ Please run this script with sudo or as root."
  exit 1
fi

# 1. Setup App Directory & Dependencies
echo "📦 Setting up application in $APP_DIR..."
if [ ! -d "$APP_DIR" ]; then
    echo "Creating directory $APP_DIR and copying files..."
    mkdir -p $APP_DIR
    cp -r ./* $APP_DIR/
fi

cd $APP_DIR

# Install dependencies (using npm in current path)
echo "Installing Node.js dependencies..."
npm install

# Create .env if it doesn't exist
if [ ! -f ".env" ]; then
    echo "⚠️ .env file not found! Copying from .env.example..."
    cp .env.example .env
    echo "⚠️ IMPORTANT: Please edit $APP_DIR/.env to set a secure DASHBOARD_PASSWORD and SESSION_SECRET!"
fi

# Set ownership
chown -R $USER_ACCOUNT:$USER_ACCOUNT $APP_DIR

# 2. Setup Sudoers for Service Control
echo "🔐 Configuring sudoers for passwordless service control..."
SUDOERS_FILE="/etc/sudoers.d/vps-dashboard"
# We extract the allowed services from config.json (assumes basic formatting)
if [ -f "config.json" ]; then
    SERVICES=$(grep -o '"[a-zA-Z0-9_-]*"' config.json | grep -v 'allowedServices' | sed 's/"//g')
    SUDOERS_CMD=""
    for service in $SERVICES; do
        SUDOERS_CMD="$SUDOERS_CMD, /bin/systemctl start $service, /bin/systemctl stop $service, /bin/systemctl restart $service"
    done
    # Remove leading comma and space
    SUDOERS_CMD=${SUDOERS_CMD:2}
    
    if [ ! -z "$SUDOERS_CMD" ]; then
        echo "$USER_ACCOUNT ALL=(ALL) NOPASSWD: $SUDOERS_CMD" > $SUDOERS_FILE
        chmod 440 $SUDOERS_FILE
        echo "✅ Sudoers configured for services: $(echo $SERVICES | tr '\n' ' ')"
    fi
else
    echo "⚠️ config.json not found, skipping sudoers configuration."
fi

# 3. Setup Systemd Service
echo "⚙️ Configuring systemd service..."
cp deploy/vps-dashboard.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable vps-dashboard
systemctl restart vps-dashboard
echo "✅ Service started and enabled to run on boot."

# 4. Setup Nginx
echo "🌐 Configuring Nginx reverse proxy..."
cp deploy/nginx-vps-dashboard.conf /etc/nginx/sites-available/vps-dashboard.conf
if [ ! -f "/etc/nginx/sites-enabled/vps-dashboard.conf" ]; then
    ln -s /etc/nginx/sites-available/vps-dashboard.conf /etc/nginx/sites-enabled/
fi

# Test and reload Nginx
nginx -t
if [ $? -eq 0 ]; then
    systemctl reload nginx
    echo "✅ Nginx reloaded successfully."
else
    echo "❌ Nginx configuration test failed. Please check /etc/nginx/sites-available/vps-dashboard.conf"
    exit 1
fi

# 5. SSL / Let's Encrypt
echo "🔒 Setting up Let's Encrypt SSL..."
if command -v certbot &> /dev/null; then
    certbot --nginx -d $DOMAIN --non-interactive --agree-tos -m admin@${DOMAIN#*.} 
    echo "✅ SSL configured."
else
    echo "⚠️ Certbot not found. Please install certbot and run: certbot --nginx -d $DOMAIN"
fi

# 6. Firewall (UFW)
echo "🛡️ Configuring Firewall (UFW)..."
if command -v ufw &> /dev/null; then
    ufw allow 'Nginx Full'
    ufw allow OpenSSH
    ufw deny $PORT/tcp
    echo "✅ Firewall rules applied."
else
    echo "⚠️ UFW not found, skipping firewall configuration."
fi

echo "🎉 Deployment complete!"
echo "👉 Dashboard should now be accessible at https://$DOMAIN"
echo "⚠️ Don't forget to update your $APP_DIR/.env file with secure passwords and restart the service (sudo systemctl restart vps-dashboard)!"
