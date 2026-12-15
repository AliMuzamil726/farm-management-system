# Farm Management System

[![CI](https://github.com/AliMuzamil726/farm-management-system/actions/workflows/ci.yml/badge.svg)](https://github.com/AliMuzamil726/farm-management-system/actions/workflows/ci.yml)

A full-stack farm management app for Pakistani agriculture: farmers, fields, crops, expenses and harvest records, with automatic revenue calculation and profit/loss per field.

![Farm Management System dashboard](https://raw.githubusercontent.com/AliMuzamil726/portfolio/main/assets/farm-management-system.png)

## Demo & proof

- **Try it locally:** double-click `START_FARM_MANAGEMENT_SYSTEM.bat`
  (Windows) — it sets up the environment, starts backend + frontend and opens
  the app. Sign in with the seeded demo admin login below; farmers, fields,
  crops, expenses and harvests are seeded sample data, created automatically
  on first run.
- **Verified by CI:** the badge above runs on every push — backend
  `pytest` suite (9 API tests: auth, dashboard, harvest revenue + profit
  workflow, validation, pagination/search/sort, CSV export) plus a
  production frontend build.
- No hosted live demo yet; the screenshot above is the real dashboard from
  the seeded demo data. The repo is deploy-ready as one service:
  `render.yaml` (Render Blueprint) builds the frontend and FastAPI serves
  it together with `/api` — Render → New → Blueprint → select this repo.
  SQLite on an ephemeral disk resets on restart, so that setup is a
  seeded demo, not production storage.

## Architecture

```mermaid
flowchart LR
    UI[React + Vite + Tailwind UI<br/>Dashboard / Farmers / Fields<br/>Crops / Expenses / Harvests] -->|REST /api + JWT Bearer| API[FastAPI backend<br/>Pydantic validation]
    API --> AUTH[Auth<br/>PBKDF2 hashing, HS256 JWT]
    API --> DB[(SQLite<br/>auto-created + seeded)]
    API --> CALC[Harvest revenue<br/>auto-calculated]
    API --> REPORT[Field profit report<br/>GET /api/reports/field-profit<br/>profit/loss, yield, per-acre]
    API -->|counts, totals, breakdowns| UI
```

Every API route except `/api/health` and `/api/auth/login` requires a JWT
Bearer token. Farmer phone numbers are unique (`409` on duplicate), lists
are paginated, and farmers can be exported as CSV.

## Login

- Username: `admin`
- Password: `admin123`

The admin user is seeded automatically on first run. Change it with the `ADMIN_USERNAME` / `ADMIN_PASSWORD` environment variables (see `.env.example`) before using the app for real data. All API routes except `/api/health` and `/api/auth/login` require a JWT bearer token; the frontend stores the token in `localStorage` and sends it as an `Authorization` header.

## Features

- **Authentication** — login page, JWT tokens (HS256, PyJWT, configurable expiry), PBKDF2-HMAC password hashing with per-user salt, route guard and logout.
- **Dashboard** — counts of farmers, fields, crops and total acres; total revenue, expenses and profit/loss; expenses-by-category and revenue-by-crop bar charts; recent harvests and expenses. All numbers are computed from the database.
- **Farmers (CRUD)** — name, phone (unique — duplicates return HTTP 409), village/chak, district, total land (acres), joined date. Server-side **pagination, search and sorting** (`page`, `page_size`, `search`, `sort_by`, `sort_dir`) with Previous/Next controls, plus **CSV export** of the filtered list.
- **Fields (CRUD)** — each field belongs to a farmer, with location, area, soil type and irrigation (Canal, Tube Well, Drip, Rain-fed).
- **Crops (CRUD)** — crop per field with season (Rabi/Kharif/Annual), sowing date, expected harvest and status (Growing/Harvested/Failed).
- **Expenses (CRUD)** — seed, fertilizer, pesticide, labour, irrigation, fuel, transport and other costs per field (optionally linked to a crop).
- **Harvests (CRUD)** — record yield (kg) and sale price per kg; **revenue is calculated automatically** (yield × price), shown live in the form, and the linked crop is marked "Harvested".
- **Field Profit / Loss report** — per field: expenses, revenue, yield (total and per acre), profit/loss (revenue − expenses) and profit per acre, with totals.
- **Validation** — Pydantic validation on every input (required fields, valid phone numbers and dates, amounts/yield/area > 0, referenced farmer/field/crop must exist and belong together) with clear 400 / 401 / 404 / 409 errors. SQLite foreign keys are enforced (`PRAGMA foreign_keys=ON`).
- **Search** on every list screen, with loading and empty states and delete confirmation.
- **Seed data** — on first run the SQLite database is created automatically with realistic sample data: farmers from Multan, Vehari, Layyah, Muzaffargarh and Pakpattan growing wheat, cotton, maize, sugarcane and basmati rice.

## Tech Stack

- Frontend: React + Vite + JavaScript + Tailwind CSS (single-page app, green/earth agriculture theme with field cards and a crop season timeline)
- Backend: Python FastAPI with REST APIs, PyJWT for authentication
- Database: SQLite (Python standard library `sqlite3`, auto-created as `backend/farm.db`)

## Quick Start (Windows)

Double-click **`START_FARM_MANAGEMENT_SYSTEM.bat`**. It checks Python/Node, creates the backend virtual environment, installs libraries, starts the backend (port 8000) and frontend (port 5173), and opens http://127.0.0.1:5173 in your browser. Log in with `admin` / `admin123`.

## Manual Setup

Backend:

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate   |   Linux/Mac: source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Frontend (in a second terminal):

```bash
cd frontend
npm install
npm run dev
```

Then open http://127.0.0.1:5173 and log in with `admin` / `admin123`. The Vite dev server proxies `/api` requests to the backend on port 8000.

## Configuration

Copy `.env.example` to `.env` (project root or `backend/`) to change settings:

| Variable | Default | Purpose |
| --- | --- | --- |
| `JWT_SECRET` | dev-only default | Secret used to sign JWT tokens — **change before real use** |
| `JWT_EXPIRE_MINUTES` | `1440` | Token lifetime in minutes |
| `ADMIN_USERNAME` | `admin` | Seeded admin username |
| `ADMIN_PASSWORD` | `admin123` | Seeded admin password |
| `DATABASE_PATH` | `backend/farm.db` | SQLite database path |

## API Endpoints

All endpoints except health and login require `Authorization: Bearer <token>`.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check (public) |
| POST | `/api/auth/login` | Log in, returns JWT access token |
| GET | `/api/auth/me` | Current logged-in user |
| GET | `/api/dashboard` | Counts, totals, profit/loss, category/crop breakdowns, recent records |
| GET | `/api/farmers?search=&page=&page_size=&sort_by=&sort_dir=` | Paginated list: `{items, total, page, page_size}` |
| GET | `/api/farmers/export.csv?search=` | Download filtered farmers as CSV |
| POST | `/api/farmers` | Create farmer (409 on duplicate phone) |
| PUT / DELETE | `/api/farmers/{id}` | Update / delete farmer |
| GET / POST | `/api/fields` | List / create fields (includes farmer name) |
| PUT / DELETE | `/api/fields/{id}` | Update / delete field |
| GET / POST | `/api/crops` | List (`?search=`, `?status=`) / create crops |
| PUT / DELETE | `/api/crops/{id}` | Update / delete crop |
| GET / POST | `/api/expenses` | List (`?search=`, `?category=`) / create expenses |
| PUT / DELETE | `/api/expenses/{id}` | Update / delete expense |
| GET / POST | `/api/harvests` | List / create harvests (revenue auto-calculated) |
| PUT / DELETE | `/api/harvests/{id}` | Update / delete harvest |
| GET | `/api/reports/field-profit` | Profit/loss, yield and per-acre figures per field |

Interactive API docs are available at http://127.0.0.1:8000/docs while the backend is running.

## Tests

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest tests/test_api.py -q
```

Tests run against a temporary SQLite database and cover health, login (ok/wrong), 401/200 auth behaviour, the harvest revenue + field profit/loss workflow, validation errors (including duplicate phone), pagination/search/sort and CSV export.

## Project Structure

```
farm-management-system/
├── START_FARM_MANAGEMENT_SYSTEM.bat
├── .env.example
├── backend/
│   ├── main.py               # FastAPI app, auth, SQLite schema + seed data
│   ├── requirements.txt
│   ├── requirements-dev.txt  # pytest + httpx for tests
│   └── tests/test_api.py
└── frontend/
    ├── package.json
    ├── vite.config.js        # /api proxy to localhost:8000
    ├── tailwind.config.js
    └── src/
        ├── main.jsx
        ├── App.jsx           # Login, Dashboard, CRUD screens, Field Profit/Loss report
        └── index.css
```

To reset the data, stop the backend and delete `backend/farm.db`; it will be recreated with seed data (and the admin user) on the next start.

