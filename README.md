# Star Finance (Star Treats)

Full-stack daily financial tracking application for **Star Treats** (currency: `NGN` / ₦, business timezone: `Africa/Lagos`).

## Project Structure

- `devdb/` — Embedded PostgreSQL (`54329`, databases `starfinance` and `starfinance_test`, zero Docker/Homebrew required).
- `backend/` — FastAPI + SQLAlchemy 2 + Alembic + psycopg3 + Argon2id HttpOnly-cookie auth + exact `NUMERIC(14, 2)` financial calculations.
- `frontend/` — React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + TanStack Query + Recharts.

## Quick Start (Local Development)

### 1. Start PostgreSQL
```bash
cd devdb
node pg.mjs start
```

### 2. Migrate, Seed, and Start Backend
```bash
cd backend
cp .env.example .env
# Edit .env to set OWNER_EMAIL and OWNER_PASSWORD (and SECRET_KEY in production)
.venv/bin/alembic upgrade head
.venv/bin/python -m app.seed
.venv/bin/uvicorn app.main:app --reload --port 8000
```

### 3. Start Frontend
```bash
cd frontend
npm run dev
```
Open `http://localhost:5173`. Vite proxies `/api/*` directly to `http://127.0.0.1:8000`.

## Running Tests

### Backend (116 pytest tests against `starfinance_test`)
```bash
cd backend
.venv/bin/pytest
```

### Frontend (Typecheck, Vitest, Production Build)
```bash
cd frontend
npm run typecheck
npm run test
npm run build
```
