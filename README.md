# BugBuddy

> **Error se darna nahi, BugBuddy se milna hai!**  
> A beginner-friendly, offline-first PWA where students and developers paste any error message or broken code snippet and get clear explanations in **Hinglish or English**: what happened, why, how to fix it, and how to avoid it.

Built for **BUILD 4 ALL (Dec 2026)** by **Harsh Bhardwaj**.

- **Live App:** https://bugbuddy.harsh08.xyz *(also at https://bugbuddy-tau.vercel.app)*
- **Live API:** https://bugbuddy-pbnf.onrender.com/api/health

---

## Features

- **AI Error Explainer (Hinglish & English + Beginner & Pro):** Backend-only LLM proxy (`/api/explain`) returning strict 7-part structured JSON (`detected_language`, `what_happened`, `why_happened`, `fix_explanation`, `fixed_code`, `diff_summary`, `how_to_avoid`).
- **Result Screen with Line Diff:** Color-coded 4-card breakdown, red/green line diff toggle (`Diff view`), `Copy` buttons on every code block, and `Save` bookmarking.
- **Sandboxed Code Runner (`Run Output`):**
  - **JavaScript:** `<iframe sandbox="allow-scripts">` + `postMessage` capture + 5-second timeout & loop guard.
  - **HTML/CSS:** Live `<iframe sandbox="allow-scripts">` Preview tab + console/JS error capture.
  - **Python:** Lazy-loaded **Pyodide** inside a dedicated Web Worker (5s killable timeout; `0 MB` downloaded until Python is run).
  - **C/C++/Java/SQL:** Safe notice without server-side untrusted execution.
  - **Auto-Explain Error:** `"Error mila!"` card forwards code + captured error straight to `/api/explain`.
- **Mobile Coding Keyboard Dock (`Screen 4`):** Uses `interactive-widget=resizes-content` + `visualViewport` (`resize`/`scroll`) to dock a `Tab`, `{ }`, `( )`, `[ ]`, `;`, `< >`, `"`, `=` bar above mobile keyboards without closing focus.
- **Offline Error Library (`Screen 3`):** `56` curated errors across Python, JavaScript, C, C++, Java, HTML, CSS, and SQL with smart Hinglish keyword + synonym search (e.g. `"mera loop band nahi ho raha"`).
- **Offline History & Saved (`IndexedDB`):** Auto-saves explanations, reopens offline with zero API calls, supports swipe/button delete, inline `"Clear all"` confirmation, and bookmarks.
- **Installable PWA & Themes:** Dark default + Light theme (`localStorage` persisted), SVG & PNG (`192`, `512`, maskable `512`, `180` iOS) mascot icons, iOS meta tags, `beforeinstallprompt` `"Install BugBuddy"` button, `sw.js` precaching, and `offline.html`.

---

## Project Structure

```text
bugbuddy/
├── frontend/
│   ├── index.html
│   ├── offline.html
│   ├── manifest.json
│   ├── sw.js
│   ├── css/
│   │   ├── variables.css      # Dark & Light design tokens
│   │   └── styles.css         # Mobile-first (390px) UI, Result, Run, Library, History
│   ├── js/
│   │   ├── state.js           # Preferences & constants
│   │   ├── db.js              # IndexedDB ('history', 'saved') CRUD + fallback
│   │   ├── router.js          # Hash routing (#home, #result, #run, #library, #history, #saved)
│   │   ├── api.js             # FastAPI /api/explain client
│   │   ├── result.js          # XSS-safe Result renderer & line diff
│   │   ├── runner.js          # Sandboxed iframe & lazy Pyodide runner
│   │   ├── pyodide-worker.js  # Killable Web Worker for Python
│   │   ├── library.js         # Offline Error Library & Hinglish search
│   │   ├── records.js         # History & Saved views
│   │   ├── input-tools.js     # Lazy Screenshot OCR (Tesseract) & Voice Input (Web Speech)
│   │   ├── challenge.js       # Daily Bug Challenge, streak tracker & badges
│   │   ├── duck.js            # Rubber Duck guided chat mode (API + offline mentor)
│   │   ├── keyboard.js        # visualViewport mobile keyboard dock
│   │   ├── home.js            # Home screen controls & validation
│   │   └── app.js             # Theme toggle & PWA install bootstrap
│   ├── data/
│   │   └── errors.json        # 56 common coding errors (8 languages)
│   └── assets/                # icon.svg, icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png
├── backend/
│   ├── main.py                # FastAPI app, CORS, security headers, /api/health
│   ├── routes/explain.py      # POST /api/explain + validation + IP rate limiter
│   ├── services/
│   │   ├── prompts.py         # Hinglish/English & Beginner/Pro strict JSON prompts
│   │   ├── json_parser.py     # Safe code-fence stripper & 7-key validator
│   │   ├── rate_limiter.py    # Sliding-window IP rate limiter (20 req/min)
│   │   └── ai_explainer.py    # Backend-only Claude API (+ optional Gemini fallback)
│   ├── tests/test_explain.py  # Validation, JSON parsing, rate limit & Gemini tests
│   ├── requirements.txt
│   └── .env.example
├── scripts/
│   └── build_min.js           # Zero-dependency CSS/JS/JSON minifier -> frontend/dist/
├── render.yaml                # Render deployment config for backend
├── vercel.json                # Vercel deployment config for minified frontend
├── netlify.toml               # Netlify deployment config for minified frontend
├── .gitignore
└── README.md
```

---

## Environment Variables (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` (never commit `.env` to Git!):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `ANTHROPIC_API_KEY` | Yes *(or Gemini)* | Anthropic Claude API key (`sk-ant-...`), called only from backend |
| `CLAUDE_MODEL` | Optional | Defaults to `claude-sonnet-4-20250514` |
| `GEMINI_API_KEY` | Optional fallback | Free Google AI Studio key used automatically if `ANTHROPIC_API_KEY` is blank |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.6-flash` (with automatic `models.list` discovery fallback on `404`) |
| `CORS_ORIGINS` | Yes (prod) | Comma-separated allowed frontend URLs (e.g. `https://bugbuddy.vercel.app`) |
| `RATE_LIMIT_PER_MINUTE` | Optional | Per-IP limit on `/api/explain` (default `20`) |

---

## Local Setup & How to Run

### 1. Start the FastAPI Backend (`port 8000`)

```powershell
cd bugbuddy\backend
copy .env.example .env
# Edit backend/.env and add your ANTHROPIC_API_KEY or free GEMINI_API_KEY

py -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```

Run backend tests & test with `curl`:

```powershell
.\venv\Scripts\python.exe -m pytest -v

curl.exe http://127.0.0.1:8000/api/health
curl.exe -X POST http://127.0.0.1:8000/api/explain `
  -H "Content-Type: application/json" `
  -d "{\"code\":\"for i in range(5)\n  print(i)\",\"language\":\"python\",\"lang_mode\":\"hinglish\",\"level\":\"beginner\"}"
```

### 2. Start the Frontend (`port 5500`)

```powershell
cd bugbuddy\frontend
py -m http.server 5500
```

Open `http://localhost:5500` in Chrome/Edge (`F12` → `390 x 844` mobile view).

### 3. Build Minified Production Bundle

```powershell
cd bugbuddy
node scripts/build_min.js
```

Outputs minified CSS, JS, JSON, icons, and `sw.js` to `frontend/dist/`.

---

## Security Checklist

- **No secrets in frontend:** API keys live strictly in `backend/.env` / host env vars and are never sent to the browser.
- **Strict input limits:** Code input capped at `10,000` characters and non-whitespace validated on both client and FastAPI (`422`).
- **Output sanitization (XSS-safe):** All AI text, diffs, library entries, and logs are inserted via `.textContent` (zero raw `innerHTML`).
- **Restricted CORS & headers:** FastAPI `CORSMiddleware` allows only configured origins (`CORS_ORIGINS`), plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- **Rate limiting:** `20` requests/minute per IP with `429` + `Retry-After`.
- **No untrusted server execution:** User JS/HTML runs inside `<iframe sandbox="allow-scripts">` (without `allow-same-origin`); Python runs client-side in a killable Web Worker; C/C++/Java/SQL never execute on the server.

---

## Deploy Guide (Production)

### Step A: Deploy Backend (`FastAPI`) on Render (or Railway)

1. Push the `bugbuddy/` repo to GitHub (`main` branch).
2. Go to **Render.com** → **New +** → **Web Service** → select your GitHub repo.
3. Configure service *(or use included `render.yaml` Blueprint)*:
   - **Root Directory:** `backend`
   - **Runtime:** `Python 3`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/api/health`
4. Add **Environment Variables** in Render Dashboard:
   - `ANTHROPIC_API_KEY` = `sk-ant-...` *(or leave empty and set `GEMINI_API_KEY` = `AIza...`)*
   - `RATE_LIMIT_PER_MINUTE` = `20`
   - `CORS_ORIGINS` = `http://localhost:5500` *(you will update this in Step C with your live frontend URL!)*
5. Click **Deploy Web Service** and copy your live backend URL (e.g. `https://bugbuddy-api.onrender.com`).

*(Alternative — **Railway**: New Project → Deploy from GitHub → set Root Directory `backend`, Start Command `uvicorn main:app --host 0.0.0.0 --port $PORT`, and add the same env vars.)*

### Step B: Point Frontend to Your Live Backend

1. Open `frontend/index.html` and set the deployed backend URL in:
   ```html
   <meta name="bugbuddy-api-base" content="https://bugbuddy-api.onrender.com">
   ```
2. Commit and push to GitHub.

### Step C: Deploy Frontend (`PWA`) on Vercel (or Netlify)

* **Option 1 — Vercel:**
  1. Go to **vercel.com** → **Add New Project** → import your GitHub repo.
  2. `vercel.json` automatically sets **Build Command** (`node scripts/build_min.js`) and **Output Directory** (`frontend/dist`).
  3. Click **Deploy** and copy your live URL (e.g. `https://bugbuddy.vercel.app`).
* **Option 2 — Netlify:**
  1. Go to **app.netlify.com** → **Add new site** → **Import an existing project**.
  2. `netlify.toml` automatically sets **Build Command** (`node scripts/build_min.js`) and **Publish Directory** (`frontend/dist`).
  3. Click **Deploy site** and copy your URL (e.g. `https://bugbuddy.netlify.app`).

### Step D: Lock CORS to Your Live Domain

1. Return to **Render → Environment** and update `CORS_ORIGINS` to your exact deployed frontend URL(s) (no trailing slash):
   ```text
   https://bugbuddy.vercel.app,https://your-custom-domain.xyz
   ```
2. Save changes (Render restarts automatically) and verify `https://bugbuddy-api.onrender.com/api/health` returns `{"status":"ok", ...}`.
