"""Farm Management System API - FastAPI + SQLite.

Production features: JWT authentication (HS256), PBKDF2 password hashing,
Pydantic validation, pagination/search/sort, CSV export.
Seeded login: admin / admin123 (change via ADMIN_USERNAME / ADMIN_PASSWORD).
"""
import csv
import hashlib
import hmac
import io
import os
import re
import secrets
import sqlite3
from datetime import date, datetime, timedelta, timezone
from datetime import date as date_type
from typing import Literal

import jwt
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator, model_validator

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def _load_env_file():
    """Load KEY=VALUE pairs from backend/.env or ../.env (existing env wins)."""
    for path in (os.path.join(BASE_DIR, ".env"),
                 os.path.join(os.path.dirname(BASE_DIR), ".env")):
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_env_file()

DB_PATH = os.environ.get("DATABASE_PATH") or os.path.join(BASE_DIR, "farm.db")
JWT_SECRET = os.environ.get("JWT_SECRET", "dev-only-change-me-farm-secret-key")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = int(os.environ.get("JWT_EXPIRE_MINUTES", "1440"))
ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin123")

app = FastAPI(title="Farm Management System API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """Return clear 400 responses for invalid input instead of raw 422 payloads."""
    messages = []
    for err in exc.errors():
        loc = ".".join(str(part) for part in err["loc"] if part != "body")
        messages.append(f"{loc}: {err['msg']}" if loc else err["msg"])
    return JSONResponse(status_code=400,
                        content={"detail": "; ".join(messages) or "Invalid input"})


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def rows(cursor):
    return [dict(r) for r in cursor.fetchall()]



# ---------- Authentication (JWT + PBKDF2) ----------
def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 260_000)
    return f"pbkdf2_sha256$260000${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _algo, iterations, salt, expected = stored.split("$")
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), bytes.fromhex(salt), int(iterations))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest.hex(), expected)


def create_access_token(user) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user["username"],
        "user_id": user["id"],
        "role": user["role"],
        "iat": now,
        "exp": now + timedelta(minutes=JWT_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def require_auth(authorization: str | None = Header(default=None)):
    """Dependency protecting every /api route except health and login."""
    unauthorized = HTTPException(
        401, "Not authenticated. Please log in.",
        headers={"WWW-Authenticate": "Bearer"})
    if not authorization or not authorization.lower().startswith("bearer "):
        raise unauthorized
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token. Please log in again.",
                            headers={"WWW-Authenticate": "Bearer"})
    username = payload.get("sub")
    if not username:
        raise unauthorized
    conn = get_db()
    user = conn.execute(
        "SELECT id, username, role FROM users WHERE username=?", (username,)).fetchone()
    conn.close()
    if not user:
        raise unauthorized
    return dict(user)


def init_db():
    conn = get_db()
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'admin',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS farmers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL UNIQUE,
            village TEXT NOT NULL DEFAULT '',
            district TEXT NOT NULL DEFAULT '',
            land_acres REAL NOT NULL DEFAULT 0 CHECK (land_acres >= 0),
            joined_date TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS fields (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            farmer_id INTEGER NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            location TEXT NOT NULL DEFAULT '',
            area_acres REAL NOT NULL DEFAULT 0 CHECK (area_acres > 0),
            soil_type TEXT NOT NULL DEFAULT 'Loam',
            irrigation TEXT NOT NULL DEFAULT 'Canal'
        );
        CREATE TABLE IF NOT EXISTS crops (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            field_id INTEGER NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
            crop_name TEXT NOT NULL,
            season TEXT NOT NULL DEFAULT 'Rabi',
            sowing_date TEXT NOT NULL DEFAULT '',
            expected_harvest TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'Growing'
        );
        CREATE TABLE IF NOT EXISTS expenses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            field_id INTEGER NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
            crop_id INTEGER REFERENCES crops(id) ON DELETE SET NULL,
            category TEXT NOT NULL DEFAULT 'Other',
            amount REAL NOT NULL CHECK (amount > 0),
            date TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS harvests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            field_id INTEGER NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
            crop_id INTEGER REFERENCES crops(id) ON DELETE SET NULL,
            harvest_date TEXT NOT NULL,
            yield_kg REAL NOT NULL CHECK (yield_kg > 0),
            price_per_kg REAL NOT NULL CHECK (price_per_kg >= 0),
            revenue REAL NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT ''
        );
        """
    )
    # Unique farmer phone also for databases created by older versions.
    try:
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_farmers_phone ON farmers(phone)")
    except sqlite3.IntegrityError:
        pass
    if not conn.execute("SELECT 1 FROM users WHERE username=?",
                        (ADMIN_USERNAME,)).fetchone():
        conn.execute(
            "INSERT INTO users(username, password_hash, role) VALUES(?,?,?)",
            (ADMIN_USERNAME, hash_password(ADMIN_PASSWORD), "admin"))
    if conn.execute("SELECT COUNT(*) FROM farmers").fetchone()[0] == 0:
        farmers = [
            ("Muhammad Ramzan", "0300-1234567", "Basti Allahabad", "Multan", 18, "2023-03-12"),
            ("Allah Ditta", "0321-7654321", "Chak 12/WB", "Vehari", 12.5, "2023-06-04"),
            ("Ghulam Mustafa", "0345-9988776", "Mouza Kotli", "Layyah", 25, "2022-11-20"),
            ("Muhammad Iqbal", "0301-4455667", "Karor Lal Esan", "Layyah", 9, "2024-01-15"),
            ("Shabbir Ahmad", "0333-1122334", "Basti Noor Shah", "Muzaffargarh", 15, "2023-09-08"),
            ("Rana Aslam", "0302-6677889", "Chak 45/EB", "Pakpattan", 30, "2022-05-17"),
        ]
        conn.executemany(
            "INSERT INTO farmers(name,phone,village,district,land_acres,joined_date)"
            " VALUES(?,?,?,?,?,?)", farmers)
        fields = [
            (1, "North Plot - Canal Side", "Basti Allahabad, Multan", 8, "Loam", "Canal"),
            (1, "Tube Well Plot", "Basti Allahabad, Multan", 6, "Sandy Loam", "Tube Well"),
            (2, "Main Field Chak 12", "Chak 12/WB, Vehari", 7.5, "Loam", "Canal"),
            (3, "River Belt Field", "Mouza Kotli, Layyah", 14, "Alluvial", "Canal"),
            (4, "Home Field", "Karor Lal Esan, Layyah", 5, "Sandy Loam", "Tube Well"),
            (5, "South Plot", "Basti Noor Shah, Muzaffargarh", 9, "Clay Loam", "Canal"),
            (6, "Large Cotton Block", "Chak 45/EB, Pakpattan", 16, "Loam", "Drip"),
        ]
        conn.executemany(
            "INSERT INTO fields(farmer_id,name,location,area_acres,soil_type,irrigation)"
            " VALUES(?,?,?,?,?,?)", fields)
        crops = [
            (1, "Wheat", "Rabi", "2025-11-18", "2026-04-10", "Growing"),
            (2, "Maize", "Kharif", "2025-07-22", "2025-11-05", "Harvested"),
            (3, "Cotton", "Kharif", "2025-05-10", "2025-11-20", "Harvested"),
            (4, "Sugarcane", "Annual", "2025-02-15", "2026-01-20", "Growing"),
            (5, "Wheat", "Rabi", "2025-11-25", "2026-04-15", "Growing"),
            (6, "Rice (Basmati)", "Kharif", "2025-06-28", "2025-11-12", "Harvested"),
            (7, "Cotton", "Kharif", "2025-05-05", "2025-11-25", "Harvested"),
            (1, "Mustard", "Rabi", "2025-10-20", "2026-03-05", "Growing"),
        ]
        conn.executemany(
            "INSERT INTO crops(field_id,crop_name,season,sowing_date,expected_harvest,status)"
            " VALUES(?,?,?,?,?,?)", crops)
        expenses = [
            (1, 1, "Seed", 42000, "2025-11-18", "Wheat seed 8 acres"),
            (1, 1, "Fertilizer", 68000, "2025-12-05", "DAP and urea"),
            (1, 1, "Irrigation", 12000, "2025-12-20", "Canal water charges"),
            (2, 2, "Seed", 26000, "2025-07-22", "Hybrid maize seed"),
            (2, 2, "Fertilizer", 54000, "2025-08-15", "Urea and potash"),
            (2, 2, "Labour", 30000, "2025-10-28", "Harvest labour"),
            (3, 3, "Seed", 48000, "2025-05-10", "BT cotton seed"),
            (3, 3, "Pesticide", 36000, "2025-07-18", "Whitefly spray"),
            (3, 3, "Labour", 55000, "2025-10-10", "Cotton picking labour"),
            (4, 4, "Fertilizer", 95000, "2025-04-12", "Sugarcane fertilizer"),
            (4, 4, "Irrigation", 28000, "2025-06-20", "Canal and tube well"),
            (5, 5, "Seed", 27000, "2025-11-25", "Wheat seed 5 acres"),
            (5, 5, "Fertilizer", 41000, "2025-12-10", "DAP"),
            (6, 6, "Seed", 32000, "2025-06-28", "Basmati nursery"),
            (6, 6, "Labour", 48000, "2025-07-05", "Rice transplanting"),
            (6, 6, "Fertilizer", 52000, "2025-08-22", "Urea"),
            (7, 7, "Seed", 96000, "2025-05-05", "Cotton seed 16 acres"),
            (7, 7, "Pesticide", 74000, "2025-07-25", "Pest control sprays"),
            (7, 7, "Labour", 110000, "2025-10-15", "Picking labour"),
            (2, None, "Fuel", 18000, "2025-09-02", "Tractor diesel"),
        ]
        conn.executemany(
            "INSERT INTO expenses(field_id,crop_id,category,amount,date,description)"
            " VALUES(?,?,?,?,?,?)", expenses)
        harvests = [
            # field, crop, date, yield_kg, price/kg, notes
            (2, 2, "2025-11-05", 14500, 62, "Maize sold to Multan grain market"),
            (3, 3, "2025-11-20", 6200, 210, "Cotton sold to ginning factory, Vehari"),
            (6, 6, "2025-11-12", 19800, 145, "Basmati paddy sold to rice mill"),
            (7, 7, "2025-11-25", 13800, 205, "Cotton sold to ginning factory, Pakpattan"),
        ]
        conn.executemany(
            "INSERT INTO harvests(field_id,crop_id,harvest_date,yield_kg,price_per_kg,revenue,notes)"
            " VALUES(?,?,?,?,?,?,?)",
            [(f, c, d, y, p, round(y * p, 2), n) for f, c, d, y, p, n in harvests],
        )
    conn.commit()
    conn.close()


init_db()


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)

    @field_validator("username")
    @classmethod
    def strip_username(cls, v):
        v = v.strip()
        if not v:
            raise ValueError("username is required")
        return v


def _empty_to_none(v):
    return None if v == "" else v


class FarmerIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    phone: str = Field(min_length=7, max_length=20)
    village: str = Field(default="", max_length=120)
    district: str = Field(default="", max_length=120)
    land_acres: float = Field(default=0, ge=0)
    joined_date: date_type | None = None

    @field_validator("name", "village", "district")
    @classmethod
    def strip_text(cls, v):
        return v.strip()

    @field_validator("name")
    @classmethod
    def name_required(cls, v):
        if not v:
            raise ValueError("farmer name is required")
        return v

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v):
        v = v.strip()
        digits = re.sub(r"\D", "", v)
        if not re.fullmatch(r"\+?[0-9][0-9\s-]*", v) or not 10 <= len(digits) <= 15:
            raise ValueError(
                "phone must be a valid number, e.g. 0300-1234567 or +923001234567")
        return v

    @field_validator("joined_date", mode="before")
    @classmethod
    def empty_joined_date(cls, v):
        return _empty_to_none(v)


class FieldIn(BaseModel):
    farmer_id: int = Field(gt=0)
    name: str = Field(min_length=1, max_length=120)
    location: str = Field(default="", max_length=200)
    area_acres: float = Field(gt=0)
    soil_type: Literal["Loam", "Sandy Loam", "Clay Loam", "Alluvial", "Sandy", "Clay"] = "Loam"
    irrigation: Literal["Canal", "Tube Well", "Drip", "Rain-fed"] = "Canal"

    @field_validator("name", "location")
    @classmethod
    def strip_text(cls, v):
        return v.strip()

    @field_validator("name")
    @classmethod
    def name_required(cls, v):
        if not v:
            raise ValueError("field name is required")
        return v


class CropIn(BaseModel):
    field_id: int = Field(gt=0)
    crop_name: str = Field(min_length=1, max_length=80)
    season: Literal["Rabi", "Kharif", "Annual"] = "Rabi"
    sowing_date: date_type | None = None
    expected_harvest: date_type | None = None
    status: Literal["Growing", "Harvested", "Failed"] = "Growing"

    @field_validator("crop_name")
    @classmethod
    def strip_crop(cls, v):
        v = v.strip()
        if not v:
            raise ValueError("crop name is required")
        return v

    @field_validator("sowing_date", "expected_harvest", mode="before")
    @classmethod
    def empty_dates(cls, v):
        return _empty_to_none(v)

    @model_validator(mode="after")
    def harvest_after_sowing(self):
        if (self.sowing_date and self.expected_harvest
                and self.expected_harvest < self.sowing_date):
            raise ValueError("expected_harvest must be on or after sowing_date")
        return self


class ExpenseIn(BaseModel):
    field_id: int = Field(gt=0)
    crop_id: int | None = Field(default=None, gt=0)
    category: Literal["Seed", "Fertilizer", "Pesticide", "Labour", "Irrigation",
                      "Fuel", "Transport", "Other"] = "Other"
    amount: float = Field(gt=0, le=1_000_000_000_000)
    date: date_type
    description: str = Field(default="", max_length=500)

    @field_validator("description")
    @classmethod
    def strip_description(cls, v):
        return v.strip()


class HarvestIn(BaseModel):
    field_id: int = Field(gt=0)
    crop_id: int | None = Field(default=None, gt=0)
    harvest_date: date_type
    yield_kg: float = Field(gt=0)
    price_per_kg: float = Field(ge=0)
    notes: str = Field(default="", max_length=500)

    @field_validator("notes")
    @classmethod
    def strip_notes(cls, v):
        return v.strip()


# ---------- Referenced-id (foreign key) checks ----------
def ensure_exists(table: str, item_id: int, label: str):
    conn = get_db()
    found = conn.execute(f"SELECT 1 FROM {table} WHERE id=?", (item_id,)).fetchone()
    conn.close()
    if not found:
        raise HTTPException(400, f"{label} {item_id} does not exist")


def ensure_crop_matches_field(crop_id, field_id):
    if not crop_id:
        return
    conn = get_db()
    crop = conn.execute("SELECT field_id FROM crops WHERE id=?", (crop_id,)).fetchone()
    conn.close()
    if not crop:
        raise HTTPException(400, f"Crop {crop_id} does not exist")
    if crop["field_id"] != field_id:
        raise HTTPException(400, "The selected crop does not belong to the selected field")


def ensure_unique_farmer_phone(phone: str, exclude_id=None):
    conn = get_db()
    row = conn.execute("SELECT id FROM farmers WHERE phone=?", (phone,)).fetchone()
    conn.close()
    if row and row["id"] != exclude_id:
        raise HTTPException(409, "A farmer with this phone number already exists")


# Generic CRUD helpers -------------------------------------------------------
def create(table, columns, values):
    conn = get_db()
    placeholders = ",".join("?" * len(columns))
    try:
        cur = conn.execute(
            f"INSERT INTO {table}({','.join(columns)}) VALUES({placeholders})", values)
        conn.commit()
    except sqlite3.IntegrityError as exc:
        conn.close()
        if "UNIQUE" in str(exc):
            raise HTTPException(409, "A record with this unique value already exists")
        raise HTTPException(400, f"Invalid reference or data: {exc}")
    item = dict(conn.execute(f"SELECT * FROM {table} WHERE id=?", (cur.lastrowid,)).fetchone())
    conn.close()
    return item


def update(table, item_id, columns, values, label):
    conn = get_db()
    assignments = ",".join(f"{c}=?" for c in columns)
    try:
        cur = conn.execute(f"UPDATE {table} SET {assignments} WHERE id=?", (*values, item_id))
        conn.commit()
    except sqlite3.IntegrityError as exc:
        conn.close()
        if "UNIQUE" in str(exc):
            raise HTTPException(409, "A record with this unique value already exists")
        raise HTTPException(400, f"Invalid reference or data: {exc}")
    if cur.rowcount == 0:
        conn.close()
        raise HTTPException(404, f"{label} not found")
    item = dict(conn.execute(f"SELECT * FROM {table} WHERE id=?", (item_id,)).fetchone())
    conn.close()
    return item


def delete(table, item_id, label):
    conn = get_db()
    cur = conn.execute(f"DELETE FROM {table} WHERE id=?", (item_id,))
    conn.commit()
    conn.close()
    if cur.rowcount == 0:
        raise HTTPException(404, f"{label} not found")
    return {"deleted": True, "id": item_id}


def search_list(sql, search, columns):
    conn = get_db()
    if search:
        clause = " OR ".join(f"{c} LIKE ?" for c in columns)
        data = rows(conn.execute(sql + f" WHERE {clause} ORDER BY 1 DESC",
                                 [f"%{search}%"] * len(columns)))
    else:
        data = rows(conn.execute(sql + " ORDER BY 1 DESC"))
    conn.close()
    return data


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "farm-management-system", "database": "sqlite"}


@app.post("/api/auth/login")
def login(payload: LoginIn):
    conn = get_db()
    user = conn.execute("SELECT * FROM users WHERE username=?",
                        (payload.username,)).fetchone()
    conn.close()
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(401, "Invalid username or password")
    return {
        "access_token": create_access_token(user),
        "token_type": "bearer",
        "expires_in": JWT_EXPIRE_MINUTES * 60,
        "user": {"id": user["id"], "username": user["username"], "role": user["role"]},
    }


@app.get("/api/auth/me")
def me(user=Depends(require_auth)):
    return user


@app.get("/api/dashboard", dependencies=[Depends(require_auth)])
def dashboard():
    conn = get_db()
    counts = {
        name: conn.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0]
        for name in ("farmers", "fields", "crops", "expenses", "harvests")
    }
    total_area = conn.execute("SELECT COALESCE(SUM(area_acres),0) FROM fields").fetchone()[0]
    total_expenses = conn.execute("SELECT COALESCE(SUM(amount),0) FROM expenses").fetchone()[0]
    total_revenue = conn.execute("SELECT COALESCE(SUM(revenue),0) FROM harvests").fetchone()[0]
    total_yield = conn.execute("SELECT COALESCE(SUM(yield_kg),0) FROM harvests").fetchone()[0]
    growing = conn.execute(
        "SELECT COUNT(*) FROM crops WHERE status='Growing'").fetchone()[0]
    expense_by_category = rows(conn.execute(
        "SELECT category, SUM(amount) total, COUNT(*) count FROM expenses"
        " GROUP BY category ORDER BY total DESC"))
    revenue_by_crop = rows(conn.execute(
        "SELECT COALESCE(c.crop_name,'Unknown') crop_name, SUM(h.revenue) total,"
        " SUM(h.yield_kg) yield_kg FROM harvests h"
        " LEFT JOIN crops c ON c.id=h.crop_id GROUP BY crop_name ORDER BY total DESC"))
    recent_harvests = rows(conn.execute(
        "SELECT h.*, f.name field_name, c.crop_name FROM harvests h"
        " JOIN fields f ON f.id=h.field_id LEFT JOIN crops c ON c.id=h.crop_id"
        " ORDER BY h.harvest_date DESC, h.id DESC LIMIT 5"))
    recent_expenses = rows(conn.execute(
        "SELECT e.*, f.name field_name FROM expenses e JOIN fields f ON f.id=e.field_id"
        " ORDER BY e.date DESC, e.id DESC LIMIT 5"))
    conn.close()
    return {
        **counts,
        "total_area_acres": total_area,
        "total_expenses": total_expenses,
        "total_revenue": total_revenue,
        "profit_loss": total_revenue - total_expenses,
        "total_yield_kg": total_yield,
        "growing_crops": growing,
        "expense_by_category": expense_by_category,
        "revenue_by_crop": revenue_by_crop,
        "recent_harvests": recent_harvests,
        "recent_expenses": recent_expenses,
    }


# Farmers --------------------------------------------------------------------
FARMER_SORT_COLUMNS = {
    "id": "id", "name": "name", "phone": "phone", "village": "village",
    "district": "district", "land_acres": "land_acres", "joined_date": "joined_date",
}


def _farmer_filter(search):
    if not search:
        return "1=1", []
    return ("(name LIKE ? OR phone LIKE ? OR village LIKE ? OR district LIKE ?)",
            [f"%{search}%"] * 4)


@app.get("/api/farmers", dependencies=[Depends(require_auth)])
def list_farmers(search: str = "", page: int = Query(default=1, ge=1),
                 page_size: int = Query(default=10, ge=1, le=100),
                 sort_by: str = "id", sort_dir: str = "desc"):
    if sort_by not in FARMER_SORT_COLUMNS:
        raise HTTPException(
            400, f"sort_by must be one of: {', '.join(sorted(FARMER_SORT_COLUMNS))}")
    if sort_dir not in ("asc", "desc"):
        raise HTTPException(400, "sort_dir must be 'asc' or 'desc'")
    where, params = _farmer_filter(search)
    conn = get_db()
    total = conn.execute(
        f"SELECT COUNT(*) FROM farmers WHERE {where}", params).fetchone()[0]
    items = rows(conn.execute(
        f"SELECT * FROM farmers WHERE {where}"
        f" ORDER BY {FARMER_SORT_COLUMNS[sort_by]} {sort_dir.upper()}, id DESC"
        " LIMIT ? OFFSET ?",
        (*params, page_size, (page - 1) * page_size)))
    conn.close()
    return {"items": items, "total": total, "page": page, "page_size": page_size,
            "total_pages": max(1, -(-total // page_size))}


@app.get("/api/farmers/export.csv", dependencies=[Depends(require_auth)])
def export_farmers_csv(search: str = ""):
    where, params = _farmer_filter(search)
    conn = get_db()
    data = rows(conn.execute(
        f"SELECT * FROM farmers WHERE {where} ORDER BY name", params))
    conn.close()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["id", "name", "phone", "village", "district",
                     "land_acres", "joined_date"])
    for f in data:
        writer.writerow([f["id"], f["name"], f["phone"], f["village"],
                         f["district"], f["land_acres"], f["joined_date"]])
    return Response(
        content=output.getvalue(), media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="farmers.csv"'})


@app.post("/api/farmers", status_code=201, dependencies=[Depends(require_auth)])
def create_farmer(p: FarmerIn):
    ensure_unique_farmer_phone(p.phone)
    return create("farmers",
                  ["name", "phone", "village", "district", "land_acres", "joined_date"],
                  [p.name, p.phone, p.village, p.district, p.land_acres,
                   p.joined_date.isoformat() if p.joined_date
                   else date.today().isoformat()])


@app.put("/api/farmers/{item_id}", dependencies=[Depends(require_auth)])
def update_farmer(item_id: int, p: FarmerIn):
    ensure_unique_farmer_phone(p.phone, exclude_id=item_id)
    return update("farmers", item_id,
                  ["name", "phone", "village", "district", "land_acres", "joined_date"],
                  [p.name, p.phone, p.village, p.district, p.land_acres,
                   p.joined_date.isoformat() if p.joined_date else ""],
                  "Farmer")


@app.delete("/api/farmers/{item_id}", dependencies=[Depends(require_auth)])
def delete_farmer(item_id: int):
    return delete("farmers", item_id, "Farmer")


# Fields ---------------------------------------------------------------------
FIELD_SQL = ("SELECT f.*, fa.name farmer_name FROM fields f"
             " JOIN farmers fa ON fa.id=f.farmer_id")


@app.get("/api/fields", dependencies=[Depends(require_auth)])
def list_fields(search: str = ""):
    return search_list(FIELD_SQL, search, ["f.name", "f.location", "fa.name", "f.soil_type"])


@app.post("/api/fields", status_code=201, dependencies=[Depends(require_auth)])
def create_field(p: FieldIn):
    ensure_exists("farmers", p.farmer_id, "Farmer")
    return create("fields",
                  ["farmer_id", "name", "location", "area_acres", "soil_type", "irrigation"],
                  [p.farmer_id, p.name, p.location, p.area_acres, p.soil_type, p.irrigation])


@app.put("/api/fields/{item_id}", dependencies=[Depends(require_auth)])
def update_field(item_id: int, p: FieldIn):
    ensure_exists("farmers", p.farmer_id, "Farmer")
    return update("fields", item_id,
                  ["farmer_id", "name", "location", "area_acres", "soil_type", "irrigation"],
                  [p.farmer_id, p.name, p.location, p.area_acres, p.soil_type, p.irrigation],
                  "Field")


@app.delete("/api/fields/{item_id}", dependencies=[Depends(require_auth)])
def delete_field(item_id: int):
    return delete("fields", item_id, "Field")


# Crops ----------------------------------------------------------------------
CROP_SQL = ("SELECT c.*, f.name field_name FROM crops c JOIN fields f ON f.id=c.field_id")


@app.get("/api/crops", dependencies=[Depends(require_auth)])
def list_crops(search: str = "", status: str = Query(default="")):
    data = search_list(CROP_SQL, search, ["c.crop_name", "c.season", "c.status", "f.name"])
    return [d for d in data if not status or d["status"] == status]


@app.post("/api/crops", status_code=201, dependencies=[Depends(require_auth)])
def create_crop(p: CropIn):
    ensure_exists("fields", p.field_id, "Field")
    return create("crops",
                  ["field_id", "crop_name", "season", "sowing_date", "expected_harvest", "status"],
                  [p.field_id, p.crop_name, p.season,
                   p.sowing_date.isoformat() if p.sowing_date else "",
                   p.expected_harvest.isoformat() if p.expected_harvest else "",
                   p.status])


@app.put("/api/crops/{item_id}", dependencies=[Depends(require_auth)])
def update_crop(item_id: int, p: CropIn):
    ensure_exists("fields", p.field_id, "Field")
    return update("crops", item_id,
                  ["field_id", "crop_name", "season", "sowing_date", "expected_harvest", "status"],
                  [p.field_id, p.crop_name, p.season,
                   p.sowing_date.isoformat() if p.sowing_date else "",
                   p.expected_harvest.isoformat() if p.expected_harvest else "",
                   p.status], "Crop")


@app.delete("/api/crops/{item_id}", dependencies=[Depends(require_auth)])
def delete_crop(item_id: int):
    return delete("crops", item_id, "Crop")


# Expenses -------------------------------------------------------------------
EXPENSE_SQL = ("SELECT e.*, f.name field_name, c.crop_name FROM expenses e"
               " JOIN fields f ON f.id=e.field_id LEFT JOIN crops c ON c.id=e.crop_id")


@app.get("/api/expenses", dependencies=[Depends(require_auth)])
def list_expenses(search: str = "", category: str = Query(default="")):
    data = search_list(EXPENSE_SQL, search, ["e.category", "e.description", "f.name"])
    return [d for d in data if not category or d["category"] == category]


@app.post("/api/expenses", status_code=201, dependencies=[Depends(require_auth)])
def create_expense(p: ExpenseIn):
    ensure_exists("fields", p.field_id, "Field")
    ensure_crop_matches_field(p.crop_id, p.field_id)
    return create("expenses",
                  ["field_id", "crop_id", "category", "amount", "date", "description"],
                  [p.field_id, p.crop_id, p.category, p.amount, p.date.isoformat(), p.description])


@app.put("/api/expenses/{item_id}", dependencies=[Depends(require_auth)])
def update_expense(item_id: int, p: ExpenseIn):
    ensure_exists("fields", p.field_id, "Field")
    ensure_crop_matches_field(p.crop_id, p.field_id)
    return update("expenses", item_id,
                  ["field_id", "crop_id", "category", "amount", "date", "description"],
                  [p.field_id, p.crop_id, p.category, p.amount, p.date.isoformat(), p.description],
                  "Expense")


@app.delete("/api/expenses/{item_id}", dependencies=[Depends(require_auth)])
def delete_expense(item_id: int):
    return delete("expenses", item_id, "Expense")


# Harvests (domain workflow: yield + revenue) --------------------------------
HARVEST_SQL = ("SELECT h.*, f.name field_name, c.crop_name FROM harvests h"
               " JOIN fields f ON f.id=h.field_id LEFT JOIN crops c ON c.id=h.crop_id")


@app.get("/api/harvests", dependencies=[Depends(require_auth)])
def list_harvests(search: str = ""):
    return search_list(HARVEST_SQL, search, ["f.name", "c.crop_name", "h.notes"])


@app.post("/api/harvests", status_code=201, dependencies=[Depends(require_auth)])
def create_harvest(p: HarvestIn):
    ensure_exists("fields", p.field_id, "Field")
    ensure_crop_matches_field(p.crop_id, p.field_id)
    revenue = round(p.yield_kg * p.price_per_kg, 2)
    item = create("harvests",
                  ["field_id", "crop_id", "harvest_date", "yield_kg",
                   "price_per_kg", "revenue", "notes"],
                  [p.field_id, p.crop_id, p.harvest_date.isoformat(), p.yield_kg,
                   p.price_per_kg, revenue, p.notes])
    # Mark the linked crop as harvested.
    if p.crop_id:
        conn = get_db()
        conn.execute("UPDATE crops SET status='Harvested' WHERE id=?", (p.crop_id,))
        conn.commit()
        conn.close()
    return item


@app.put("/api/harvests/{item_id}", dependencies=[Depends(require_auth)])
def update_harvest(item_id: int, p: HarvestIn):
    ensure_exists("fields", p.field_id, "Field")
    ensure_crop_matches_field(p.crop_id, p.field_id)
    revenue = round(p.yield_kg * p.price_per_kg, 2)
    return update("harvests", item_id,
                  ["field_id", "crop_id", "harvest_date", "yield_kg",
                   "price_per_kg", "revenue", "notes"],
                  [p.field_id, p.crop_id, p.harvest_date.isoformat(), p.yield_kg,
                   p.price_per_kg, revenue, p.notes], "Harvest")


@app.delete("/api/harvests/{item_id}", dependencies=[Depends(require_auth)])
def delete_harvest(item_id: int):
    return delete("harvests", item_id, "Harvest")


# Profit / loss per field ------------------------------------------------------
@app.get("/api/reports/field-profit", dependencies=[Depends(require_auth)])
def field_profit():
    conn = get_db()
    data = rows(conn.execute(
        """
        SELECT f.id field_id, f.name field_name, f.location, f.area_acres,
               fa.name farmer_name,
               COALESCE((SELECT SUM(amount) FROM expenses e WHERE e.field_id=f.id),0)
                   total_expenses,
               COALESCE((SELECT SUM(revenue) FROM harvests h WHERE h.field_id=f.id),0)
                   total_revenue,
               COALESCE((SELECT SUM(yield_kg) FROM harvests h WHERE h.field_id=f.id),0)
                   total_yield_kg,
               (SELECT COUNT(*) FROM crops c WHERE c.field_id=f.id) crop_count,
               (SELECT COUNT(*) FROM harvests h WHERE h.field_id=f.id) harvest_count
        FROM fields f JOIN farmers fa ON fa.id=f.farmer_id
        ORDER BY f.id
        """
    ))
    conn.close()
    for d in data:
        d["profit_loss"] = d["total_revenue"] - d["total_expenses"]
        d["yield_per_acre_kg"] = (
            round(d["total_yield_kg"] / d["area_acres"], 1) if d["area_acres"] else 0)
        d["profit_per_acre"] = (
            round(d["profit_loss"] / d["area_acres"], 2) if d["area_acres"] else 0)
    return {
        "fields": data,
        "total_expenses": sum(d["total_expenses"] for d in data),
        "total_revenue": sum(d["total_revenue"] for d in data),
        "total_profit_loss": sum(d["profit_loss"] for d in data),
    }



# --- Hosted demo: serve the built frontend from this same service -----------
# When frontend/dist exists (production build), FastAPI serves it so the whole
# app runs as ONE service (e.g. Render) with no CORS/proxy setup: the frontend
# already calls relative /api/... paths. Locally (no dist) nothing changes and
# the Vite dev server + proxy are used as before. See render.yaml.
_FRONTEND_DIST = os.path.join(os.path.dirname(BASE_DIR), "frontend", "dist")
if os.path.isdir(_FRONTEND_DIST):
    from fastapi.responses import FileResponse
    from fastapi.staticfiles import StaticFiles

    _assets_dir = os.path.join(_FRONTEND_DIST, "assets")
    if os.path.isdir(_assets_dir):
        app.mount("/assets", StaticFiles(directory=_assets_dir), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def _spa_fallback(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = os.path.normpath(os.path.join(_FRONTEND_DIST, full_path))
        if full_path and candidate.startswith(_FRONTEND_DIST) and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(_FRONTEND_DIST, "index.html"))

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
