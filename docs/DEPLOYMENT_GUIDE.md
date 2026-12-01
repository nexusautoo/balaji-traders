# PRODUCTION DEPLOYMENT GUIDE (LINUX VPS)
## BALAJI TRADERS AUTOMATION PLATFORM

### 1. VPS Provisioning (Ubuntu 22.04 / 24.04 LTS)
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y python3-pip python3-venv nginx postgresql postgresql-contrib git curl
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

### 2. PostgreSQL Configuration
```bash
sudo -u postgres psql
CREATE DATABASE balaji_traders_db;
CREATE USER balaji_user WITH ENCRYPTED PASSWORD 'StrongProductionPassword2026!';
GRANT ALL PRIVILEGES ON DATABASE balaji_traders_db TO balaji_user;
\q
```

### 3. Application Setup
```bash
git clone <repository_url> /var/www/balaji-traders
cd /var/www/balaji-traders

# Backend Virtualenv
python3 -m venv venv
source venv/bin/activate
pip install -r backend/requirements.txt

# Configure Environment
cp .env.example .env
nano .env # Set DATABASE_URL=postgresql://balaji_user:StrongProductionPassword2026!@localhost:5432/balaji_traders_db

# Initialize Database
cd backend
python -m app.init_db

# Build Frontend
cd ../frontend
npm install
npm run build
```

### 4. Systemd Service (`/etc/systemd/system/balaji-backend.service`)
```ini
[Unit]
Description=Balaji Traders FastAPI Service
After=network.target postgresql.service

[Service]
User=www-data
Group=www-data
WorkingDirectory=/var/www/balaji-traders/backend
EnvironmentFile=/var/www/balaji-traders/.env
ExecStart=/var/www/balaji-traders/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1

Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable balaji-backend
sudo systemctl start balaji-backend
```

### 5. Nginx Reverse Proxy (`/etc/nginx/sites-available/balaji-traders`)
```nginx
server {
    listen 80;
    server_name automation.balajitraders.com;

    # Frontend Static Build
    location / {
        root /var/www/balaji-traders/frontend/dist;
        try_files $uri $uri/ /index.html;
    }

    # Backend API & Webhooks
    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # OpenAPI Docs
    location /docs {
        proxy_pass http://127.0.0.1:8000/docs;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/balaji-traders /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
sudo certbot --nginx -d automation.balajitraders.com
```
