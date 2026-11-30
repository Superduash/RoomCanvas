# RoomCanvas AI v1.2 - Transfer Package

## 📦 What's Included

This portable package contains the complete RoomCanvas AI project, ready to transfer to another computer.

### Included:
- ✅ **Backend** - Python FastAPI server with AI integration
- ✅ **Frontend** - React + Vite application
- ✅ **Configuration** - All `.env.example` files and configs
- ✅ **Documentation** - README.md, LICENSE, export.py
- ✅ **Git History** - Full commit history (.git folder)
- ✅ **Export Scripts** - Backend.txt, Frontend.txt (LLM reference)

### Excluded (Will Need to Reinstall):
- ❌ `node_modules` - Frontend dependencies (reinstall with `npm install`)
- ❌ `venv` - Python virtual environment (recreate with `python -m venv venv`)
- ❌ `storage` - Uploaded/generated images (runtime data)
- ❌ `logs` - Runtime logs
- ❌ `__pycache__`, `dist`, `build` - Build artifacts and caches
- ❌ `.vscode`, `.idea` - IDE settings
- ❌ `docs` - Personal documentation folder

## 🚀 Setup on New Computer

### Prerequisites
- Python 3.11+ 
- Node.js 18+ and npm
- Git (optional, for version control)

### Step-by-Step Installation

#### 1. Extract the Archive
```bash
# Extract RoomCanvasv1.2.zip to your desired location
# Example: C:\Projects\RoomCanvasAI
```

#### 2. Backend Setup
```bash
# Navigate to backend folder
cd backend

# Create virtual environment
python -m venv venv

# Activate virtual environment
# Windows:
venv\Scripts\activate
# Mac/Linux:
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Create .env file from example
copy .env.example .env
# Edit .env with your configuration
```

#### 3. Frontend Setup
```bash
# Navigate to frontend folder (from project root)
cd frontend

# Install dependencies
npm install

# Create .env file from example
copy .env.example .env
# Edit .env with your configuration
```

#### 4. Configuration

**Backend `.env` (backend/.env):**
```env
# Database
DATABASE_URL=sqlite:///./roomcanvas.db  # Or your PostgreSQL URL

# Firebase (optional, for auth)
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_PRIVATE_KEY_ID=your-key-id
FIREBASE_PRIVATE_KEY=your-private-key
FIREBASE_CLIENT_EMAIL=your-service-account-email

# Redis (optional, for caching)
REDIS_URL=redis://localhost:6379

# Cloudflare (optional, for image storage)
CLOUDFLARE_ACCOUNT_ID=your-account-id
CLOUDFLARE_R2_ACCESS_KEY_ID=your-access-key
CLOUDFLARE_R2_SECRET_ACCESS_KEY=your-secret-key
CLOUDFLARE_R2_BUCKET_NAME=roomcanvas
```

**Frontend `.env` (frontend/.env):**
```env
# API
VITE_API_BASE_URL=http://localhost:8000

# Firebase
VITE_FIREBASE_API_KEY=your-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-app.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-app.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=your-sender-id
VITE_FIREBASE_APP_ID=your-app-id
```

#### 5. Run the Application

**Option A: Use start-all.bat (Windows)**
```bash
# From project root
start-all.bat
```

**Option B: Run Separately**

**Backend:**
```bash
cd backend
venv\Scripts\activate
uvicorn app.main:app --reload --port 8000
```

**Frontend:**
```bash
cd frontend
npm run dev
```

Access the app at: `http://localhost:5173`

## 📋 Project Structure

```
RoomCanvasAI/
├── backend/              # FastAPI backend
│   ├── app/
│   │   ├── ai/          # AI providers & prompts
│   │   ├── auth/        # Firebase authentication
│   │   ├── routers/     # API endpoints
│   │   ├── services/    # Business logic
│   │   └── database/    # Models & session
│   ├── requirements.txt
│   └── .env.example
├── frontend/            # React frontend
│   ├── src/
│   │   ├── pages/      # Page components
│   │   ├── components/ # Reusable components
│   │   ├── api/        # API client
│   │   └── styles/     # CSS styles
│   ├── package.json
│   └── .env.example
├── export.py           # LLM reference exporter
├── Backend.txt         # Backend code export
├── Frontend.txt        # Frontend code export
├── EXPORT_SUMMARY.md   # Export optimization details
├── README.md           # Main project documentation
└── LICENSE
```

## 🔧 Troubleshooting

### "Module not found" errors
```bash
# Backend
cd backend
pip install -r requirements.txt

# Frontend
cd frontend
npm install
```

### Database errors
```bash
# Reset database (WARNING: deletes all data)
cd backend
rm roomcanvas.db
# Restart backend to auto-create tables
```

### Port already in use
```bash
# Backend (change port)
uvicorn app.main:app --reload --port 8001

# Frontend (change port)
# Edit vite.config.ts, change server.port
```

### Firebase authentication not working
- Verify Firebase credentials in `.env` files
- Check Firebase console for project settings
- Ensure service account JSON is configured (backend)

## 📚 Additional Resources

- **Main README.md** - Comprehensive project documentation
- **Backend.txt** - Full backend code reference for LLMs
- **Frontend.txt** - Full frontend code reference for LLMs
- **EXPORT_SUMMARY.md** - Details on export optimization

## 🆘 Support

If you encounter issues:
1. Check the main README.md for detailed setup instructions
2. Verify all environment variables are set correctly
3. Ensure Python 3.11+ and Node.js 18+ are installed
4. Check that all dependencies installed successfully

## 📝 Version Information

- **Version**: 1.2
- **Created**: 2026-11-30
- **Archive Size**: ~8.3 MB (compressed)
- **Uncompressed Size**: ~25-30 MB (without node_modules/venv)

## ✅ Verification Checklist

After setup, verify:
- [ ] Backend starts without errors
- [ ] Frontend builds and runs
- [ ] Can access http://localhost:5173
- [ ] Can upload an image
- [ ] Can view history
- [ ] API calls work (check Network tab in browser DevTools)

---

**Ready to code! 🚀**
