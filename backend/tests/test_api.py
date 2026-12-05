"""API tests for the Farm Management System (temp SQLite DB, no real data)."""
import os
import sys
import tempfile

# Point the app at a throwaway database BEFORE importing it.
_tmp = tempfile.mkdtemp(prefix="farm-test-")
os.environ["DATABASE_PATH"] = os.path.join(_tmp, "test-farm.db")
os.environ["JWT_SECRET"] = "test-secret-key-at-least-32-characters-long"

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest
from fastapi.testclient import TestClient

import main

client = TestClient(main.app)


@pytest.fixture(scope="module")
def auth_headers():
    res = client.post("/api/auth/login",
                      json={"username": "admin", "password": "admin123"})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_health_is_public():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_login_ok_and_me(auth_headers):
    res = client.get("/api/auth/me", headers=auth_headers)
    assert res.status_code == 200
    assert res.json()["username"] == "admin"


def test_login_wrong_password():
    res = client.post("/api/auth/login",
                      json={"username": "admin", "password": "wrong"})
    assert res.status_code == 401


def test_protected_routes_require_token():
    assert client.get("/api/dashboard").status_code == 401
    assert client.get("/api/farmers").status_code == 401
    assert client.get("/api/farmers/export.csv").status_code == 401
    bad = {"Authorization": "Bearer not-a-real-token"}
    assert client.get("/api/dashboard", headers=bad).status_code == 401


def test_dashboard_with_token(auth_headers):
    res = client.get("/api/dashboard", headers=auth_headers)
    assert res.status_code == 200
    assert "profit_loss" in res.json()


def test_harvest_revenue_and_profit_workflow(auth_headers):
    farmer = client.post("/api/farmers", headers=auth_headers, json={
        "name": "Workflow Farmer", "phone": "0300-9998887",
        "village": "Workflow Chak", "district": "Multan",
        "land_acres": 10, "joined_date": "2024-01-01"})
    assert farmer.status_code == 201
    farmer_id = farmer.json()["id"]

    field = client.post("/api/fields", headers=auth_headers, json={
        "farmer_id": farmer_id, "name": "Workflow Field",
        "location": "Workflow Chak, Multan", "area_acres": 5,
        "soil_type": "Loam", "irrigation": "Canal"})
    assert field.status_code == 201
    field_id = field.json()["id"]

    crop = client.post("/api/crops", headers=auth_headers, json={
        "field_id": field_id, "crop_name": "Wheat", "season": "Rabi",
        "sowing_date": "2024-11-01", "expected_harvest": "2025-04-01",
        "status": "Growing"})
    assert crop.status_code == 201
    crop_id = crop.json()["id"]

    expense = client.post("/api/expenses", headers=auth_headers, json={
        "field_id": field_id, "crop_id": crop_id, "category": "Seed",
        "amount": 40000, "date": "2024-11-01",
        "description": "Workflow wheat seed"})
    assert expense.status_code == 201

    harvest = client.post("/api/harvests", headers=auth_headers, json={
        "field_id": field_id, "crop_id": crop_id,
        "harvest_date": "2025-04-05", "yield_kg": 10000,
        "price_per_kg": 100, "notes": "Workflow harvest sale"})
    assert harvest.status_code == 201
    # Revenue is calculated automatically: 10,000 kg x Rs 100.
    assert harvest.json()["revenue"] == 1_000_000

    report = client.get("/api/reports/field-profit",
                        headers=auth_headers).json()
    mine = [f for f in report["fields"] if f["field_id"] == field_id]
    assert len(mine) == 1
    assert mine[0]["total_revenue"] == 1_000_000
    assert mine[0]["total_expenses"] == 40000
    assert mine[0]["profit_loss"] == 960000

    # The linked crop is marked harvested.
    crops = client.get("/api/crops?search=Wheat", headers=auth_headers).json()
    mine_crop = [c for c in crops if c["id"] == crop_id]
    assert mine_crop and mine_crop[0]["status"] == "Harvested"


def test_validation_errors(auth_headers):
    # Invalid phone number.
    res = client.post("/api/farmers", headers=auth_headers,
                      json={"name": "Bad Phone", "phone": "abc"})
    assert res.status_code == 400
    # Duplicate farmer phone (seeded farmer) -> 409.
    res = client.post("/api/farmers", headers=auth_headers,
                      json={"name": "Duplicate", "phone": "0300-1234567"})
    assert res.status_code == 409
    # Referenced farmer does not exist.
    res = client.post("/api/fields", headers=auth_headers, json={
        "farmer_id": 999999, "name": "Ghost Field", "area_acres": 2})
    assert res.status_code == 400
    # Expense amount must be > 0.
    fields = client.get("/api/fields", headers=auth_headers).json()
    res = client.post("/api/expenses", headers=auth_headers, json={
        "field_id": fields[0]["id"], "category": "Seed", "amount": 0,
        "date": "2025-01-01", "description": "bad"})
    assert res.status_code == 400
    # Deleting a missing record -> 404.
    res = client.delete("/api/farmers/999999", headers=auth_headers)
    assert res.status_code == 404


def test_pagination_search_and_sort(auth_headers):
    for i, name in enumerate(["Paging Alpha", "Paging Beta", "Paging Gamma"]):
        res = client.post("/api/farmers", headers=auth_headers, json={
            "name": name, "phone": f"0311-000000{i}",
            "village": "PagingVillage", "district": "Layyah",
            "land_acres": i + 1, "joined_date": "2024-02-01"})
        assert res.status_code == 201

    page1 = client.get(
        "/api/farmers?search=PagingVillage&page=1&page_size=2"
        "&sort_by=name&sort_dir=asc", headers=auth_headers).json()
    assert page1["total"] == 3
    assert page1["page"] == 1 and page1["page_size"] == 2
    assert [f["name"] for f in page1["items"]] == ["Paging Alpha", "Paging Beta"]

    page2 = client.get(
        "/api/farmers?search=PagingVillage&page=2&page_size=2"
        "&sort_by=name&sort_dir=asc", headers=auth_headers).json()
    assert [f["name"] for f in page2["items"]] == ["Paging Gamma"]

    bad_sort = client.get("/api/farmers?sort_by=password",
                          headers=auth_headers)
    assert bad_sort.status_code == 400


def test_csv_export(auth_headers):
    res = client.get("/api/farmers/export.csv?search=PagingVillage",
                     headers=auth_headers)
    assert res.status_code == 200
    assert "text/csv" in res.headers["content-type"]
    lines = res.text.strip().splitlines()
    assert lines[0].startswith("id,name,phone,village,district")
    assert len(lines) == 4  # header + 3 paging farmers
    assert "Paging Alpha" in res.text
