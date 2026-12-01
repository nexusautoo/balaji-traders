# SETUP & INSTALLATION GUIDE
## BALAJI TRADERS – WHATSAPP BUSINESS AUTOMATION PLATFORM

### Prerequisites
- Python 3.10+ (Python 3.11 recommended)
- Node.js 18+ (Node 20 / 24 tested)
- npm or pnpm

### Quick Setup Commands (Windows PowerShell)

```powershell
# 1. Clone or navigate to the workspace
cd "C:\Users\VISHRUTH\.gemini\antigravity\scratch\balaji-traders"

# 2. Setup Backend Dependencies
cd backend
python -m pip install -r requirements.txt

# 3. Initialize Database & Seed Defaults
python -m app.init_db

# 4. Setup Frontend Dependencies & Build
cd ..\frontend
npm.cmd install
npm.cmd run build

# 5. Generate Sample Tally Data
cd ..
python scripts/generate_sample_tally_data.py
```

### Running the System
- **Double click `start_all.bat`** (or run `run_backend.bat` and `run_frontend.bat` in separate terminals).
- Open **`http://localhost:5173`** in your browser.
