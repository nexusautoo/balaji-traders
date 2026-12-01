#!/usr/bin/env bash
set -euo pipefail

# Balaji Traders 24/7 Ubuntu VPS Deployment Script (Runs when laptop is off)
# Usage: sudo bash deploy/setup_vps.sh <your-domain-or-server-ip>

DOMAIN="${1:-_}"
APP_DIR="/var/www/balaji-traders"

echo "[1/6] Installing system packages & ensuring low-RAM swap..."
if [ -z "$(swapon --show)" ] && [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 1500000 ] && [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=1024
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi
apt-get update -y
apt-get install -y python3-pip python3-venv nginx sqlite3 git curl

if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

echo "[2/6] Setting up Python virtualenv & dependencies..."
cd "$APP_DIR"
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip
pip install -r backend/requirements.txt

echo "[3/6] Ensuring .env exists..."
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  SECRET=$(python3 -c "import secrets; print(secrets.token_hex(32))")
  sed -i "s|REPLACE_WITH_LONG_RANDOM_64_CHAR_HEX_SECRET|$SECRET|" "$APP_DIR/.env"
  sed -i 's|ENVIRONMENT="development"|ENVIRONMENT="production"|' "$APP_DIR/.env"
  echo "[!] Created $APP_DIR/.env with generated SECRET_KEY. Edit it to add Meta WhatsApp credentials & strong default passwords!"
fi

echo "[4/6] Building Frontend static bundle..."
cd "$APP_DIR/frontend"
npm ci
npm run build

mkdir -p "$APP_DIR/backend/uploads/tally" "$APP_DIR/backend/backups"
chown -R www-data:www-data "$APP_DIR/backend"

echo "[5/6] Configuring systemd service (24/7 auto-start with --workers 1 for APScheduler)..."
cat >/etc/systemd/system/balaji-backend.service <<EOF
[Unit]
Description=Balaji Traders FastAPI + APScheduler Service
After=network.target

[Service]
User=www-data
Group=www-data
WorkingDirectory=$APP_DIR/backend
EnvironmentFile=$APP_DIR/.env
ExecStart=$APP_DIR/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable balaji-backend
systemctl restart balaji-backend

echo "[6/6] Configuring Nginx & daily DB backup cron..."
cat >/etc/nginx/sites-available/balaji-traders <<EOF
server {
    listen 80;
    server_name $DOMAIN;

    client_max_body_size 25M;

    location / {
        root $APP_DIR/frontend/dist;
        try_files \$uri \$uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 300s;
    }
}
EOF

ln -sf /etc/nginx/sites-available/balaji-traders /etc/nginx/sites-enabled/balaji-traders
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl restart nginx

chmod +x "$APP_DIR/deploy/backup_db.sh"
(crontab -l 2>/dev/null | grep -v "backup_db.sh"; echo "0 2 * * * $APP_DIR/deploy/backup_db.sh") | crontab -

echo "============================================================"
echo " Deployment complete! Server stays online 24/7 even when your laptop is off."
echo " Next: edit $APP_DIR/.env with Meta API keys, then run:"
echo "   sudo systemctl restart balaji-backend"
if [ "$DOMAIN" != "_" ]; then
  echo "   sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d $DOMAIN"
fi
echo "============================================================"
