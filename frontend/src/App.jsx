import { useEffect, useMemo, useState } from 'react'

const fmt = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 0 })
const num = (n) => Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 1 })
const today = () => new Date().toISOString().slice(0, 10)

const TOKEN_KEY = 'farm_token'
const getToken = () => localStorage.getItem(TOKEN_KEY)

function authHeaders(extra = {}) {
  const token = getToken()
  return { ...extra, ...(token ? { Authorization: `Bearer ${token}` } : {}) }
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: authHeaders({ 'Content-Type': 'application/json', ...(options.headers || {}) }),
  })
  if (res.status === 401 && !path.includes('/api/auth/login')) {
    localStorage.removeItem(TOKEN_KEY)
    window.location.reload()
    throw new Error('Session expired. Please log in again.')
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const detail = Array.isArray(body.detail)
      ? body.detail.map((d) => d.msg || JSON.stringify(d)).join('; ')
      : body.detail
    throw new Error(detail || `Request failed (${res.status})`)
  }
  return res.json()
}

async function downloadCsv(path, filename) {
  const res = await fetch(path, { headers: authHeaders() })
  if (!res.ok) throw new Error(`Export failed (${res.status})`)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

const inputCls = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400'
const labelCls = 'block text-[11px] font-semibold uppercase tracking-widest text-stone-500 mb-1.5'

function Icon({ d }) {
  return (
    <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  )
}

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10' },
  { id: 'farmers', label: 'Farmers', icon: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75' },
  { id: 'fields', label: 'Fields', icon: 'M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6' },
  { id: 'crops', label: 'Crops', icon: 'M12 22V12M12 12C12 7 8 3 3 3c0 5 4 9 9 9zM12 12c0-5 4-9 9-9 0 5-4 9-9 9z' },
  { id: 'expenses', label: 'Expenses', icon: 'M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6' },
  { id: 'harvests', label: 'Harvests', icon: 'M4 20h16M6 20v-6a6 6 0 0112 0v6M12 8V4M8 4h8' },
  { id: 'profit', label: 'Field Profit / Loss', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
]

/* Entity configuration drives the shared CRUD screen.
   field types: text | number | date | select (options) | ref (options from loaded data) */
const ENTITIES = {
  farmers: {
    title: 'Farmers', singular: 'Farmer', endpoint: '/api/farmers',
    blurb: 'Registered farmers with village, district and total land.',
    columns: [
      ['name', 'Name'], ['phone', 'Phone'], ['village', 'Village'],
      ['district', 'District'], ['land_acres', 'Land (acres)', num], ['joined_date', 'Joined'],
    ],
    fields: [
      { key: 'name', label: 'Full Name', required: true, placeholder: 'e.g. Muhammad Ramzan' },
      { key: 'phone', label: 'Phone', required: true, placeholder: '0300-1234567' },
      { key: 'village', label: 'Village / Chak', placeholder: 'e.g. Basti Allahabad' },
      { key: 'district', label: 'District', placeholder: 'e.g. Multan' },
      { key: 'land_acres', label: 'Total Land (acres)', type: 'number' },
      { key: 'joined_date', label: 'Joined Date', type: 'date' },
    ],
    defaults: { name: '', phone: '', village: '', district: '', land_acres: '', joined_date: today() },
  },
  fields: {
    title: 'Fields', singular: 'Field', endpoint: '/api/fields',
    blurb: 'Land plots owned by farmers, with soil and irrigation details.',
    columns: [
      ['name', 'Field'], ['farmer_name', 'Farmer'], ['location', 'Location'],
      ['area_acres', 'Area (acres)', num], ['soil_type', 'Soil'], ['irrigation', 'Irrigation'],
    ],
    fields: [
      { key: 'farmer_id', label: 'Farmer', type: 'ref', ref: 'farmers', required: true },
      { key: 'name', label: 'Field Name', required: true, placeholder: 'e.g. North Plot' },
      { key: 'location', label: 'Location', placeholder: 'Village, district' },
      { key: 'area_acres', label: 'Area (acres)', type: 'number', required: true },
      { key: 'soil_type', label: 'Soil Type', type: 'select', options: ['Loam', 'Sandy Loam', 'Clay Loam', 'Alluvial', 'Sandy', 'Clay'] },
      { key: 'irrigation', label: 'Irrigation', type: 'select', options: ['Canal', 'Tube Well', 'Drip', 'Rain-fed'] },
    ],
    defaults: { farmer_id: '', name: '', location: '', area_acres: '', soil_type: 'Loam', irrigation: 'Canal' },
  },
  crops: {
    title: 'Crops', singular: 'Crop', endpoint: '/api/crops',
    blurb: 'Crops sown on each field by season (Rabi / Kharif).',
    columns: [
      ['crop_name', 'Crop'], ['field_name', 'Field'], ['season', 'Season'],
      ['sowing_date', 'Sown'], ['expected_harvest', 'Expected Harvest'], ['status', 'Status'],
    ],
    fields: [
      { key: 'field_id', label: 'Field', type: 'ref', ref: 'fields', required: true },
      { key: 'crop_name', label: 'Crop Name', required: true, placeholder: 'e.g. Wheat, Cotton, Maize' },
      { key: 'season', label: 'Season', type: 'select', options: ['Rabi', 'Kharif', 'Annual'] },
      { key: 'sowing_date', label: 'Sowing Date', type: 'date' },
      { key: 'expected_harvest', label: 'Expected Harvest', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', options: ['Growing', 'Harvested', 'Failed'] },
    ],
    defaults: { field_id: '', crop_name: '', season: 'Rabi', sowing_date: today(), expected_harvest: '', status: 'Growing' },
  },
  expenses: {
    title: 'Expenses', singular: 'Expense', endpoint: '/api/expenses',
    blurb: 'Seed, fertilizer, labour and other costs per field.',
    columns: [
      ['date', 'Date'], ['field_name', 'Field'], ['crop_name', 'Crop'],
      ['category', 'Category'], ['description', 'Description'], ['amount', 'Amount', fmt],
    ],
    fields: [
      { key: 'field_id', label: 'Field', type: 'ref', ref: 'fields', required: true },
      { key: 'crop_id', label: 'Crop (optional)', type: 'ref', ref: 'crops', optional: true },
      { key: 'category', label: 'Category', type: 'select', options: ['Seed', 'Fertilizer', 'Pesticide', 'Labour', 'Irrigation', 'Fuel', 'Transport', 'Other'] },
      { key: 'amount', label: 'Amount (PKR)', type: 'number', required: true },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'description', label: 'Description', placeholder: 'What was this for?' },
    ],
    defaults: { field_id: '', crop_id: '', category: 'Seed', amount: '', date: today(), description: '' },
  },
  harvests: {
    title: 'Harvests', singular: 'Harvest', endpoint: '/api/harvests',
    blurb: 'Record yield and sale price — revenue is calculated automatically and the crop is marked harvested.',
    columns: [
      ['harvest_date', 'Date'], ['field_name', 'Field'], ['crop_name', 'Crop'],
      ['yield_kg', 'Yield (kg)', num], ['price_per_kg', 'Price / kg', fmt], ['revenue', 'Revenue', fmt],
    ],
    fields: [
      { key: 'field_id', label: 'Field', type: 'ref', ref: 'fields', required: true },
      { key: 'crop_id', label: 'Crop (optional)', type: 'ref', ref: 'crops', optional: true },
      { key: 'harvest_date', label: 'Harvest Date', type: 'date', required: true },
      { key: 'yield_kg', label: 'Yield (kg)', type: 'number', required: true },
      { key: 'price_per_kg', label: 'Sale Price per kg (PKR)', type: 'number', required: true },
      { key: 'notes', label: 'Notes', placeholder: 'e.g. Sold to Multan grain market' },
    ],
    defaults: { field_id: '', crop_id: '', harvest_date: today(), yield_kg: '', price_per_kg: '', notes: '' },
  },
}

const refLabel = (ref, item) =>
  ref === 'crops' ? `${item.crop_name} — ${item.field_name || ''}` : item.name

function StatCard({ label, value, sub, tone = 'text-green-900' }) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-stone-500">{label}</p>
      <p className={`mt-2 text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="mt-1 text-sm text-stone-500">{sub}</p>}
    </div>
  )
}

function BarRow({ label, value, max, color }) {
  const pct = max > 0 ? Math.max(2, (value / max) * 100) : 0
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-36 shrink-0 truncate text-stone-700">{label}</span>
      <div className="h-2.5 flex-1 rounded-full bg-amber-100/70">
        <div className="h-2.5 rounded-full" style={{ width: pct + '%', background: color }} />
      </div>
      <span className="w-28 shrink-0 text-right font-medium tabular-nums text-stone-800">{fmt(value)}</span>
    </div>
  )
}

function LoginPage({ onLogin }) {
  const [form, setForm] = useState({ username: 'admin', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (!form.username.trim() || !form.password) {
      setError('Username and password are required.')
      return
    }
    setBusy(true); setError('')
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: form.username.trim(), password: form.password }),
      })
      localStorage.setItem(TOKEN_KEY, data.access_token)
      onLogin(data.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-amber-100/60 px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-md overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
        <div className="bg-green-800 px-8 py-7 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-100 text-green-900">
              <Icon d="M12 22V12M12 12C12 7 8 3 3 3c0 5 4 9 9 9zM12 12c0-5 4-9 9-9 0 5-4 9-9 9z" />
            </div>
            <div>
              <p className="text-lg font-bold leading-tight">Farm Manager</p>
              <p className="text-xs text-green-200">Fields, crops &amp; harvest</p>
            </div>
          </div>
          <p className="mt-5 text-sm leading-6 text-green-100">
            Farmers, fields, Rabi and Kharif crops, expenses and harvest income — in one place.
          </p>
          <div className="mt-4 flex gap-2 text-xs font-medium">
            <span className="rounded-full bg-green-900/60 px-3 py-1 text-amber-100">Rabi season</span>
            <span className="rounded-full bg-green-900/60 px-3 py-1 text-amber-100">Kharif season</span>
          </div>
        </div>
        <div className="px-8 py-7">
          <h2 className="mb-1 font-semibold text-green-950">Sign in to continue</h2>
          <p className="mb-5 text-sm text-stone-500">Use your farm office account.</p>
          {error && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
          <div className="mb-4">
            <label className={labelCls}>Username</label>
            <input className={inputCls} required autoComplete="username" value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })} />
          </div>
          <div className="mb-5">
            <label className={labelCls}>Password</label>
            <input className={inputCls} type="password" required autoComplete="current-password"
              value={form.password} placeholder="Enter password"
              onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          <button disabled={busy}
            className="w-full rounded-full bg-green-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-900 disabled:opacity-60">
            {busy ? 'Signing in...' : 'Sign In'}
          </button>
          <p className="mt-4 text-center text-xs text-stone-400">Demo login: admin / admin123</p>
        </div>
      </form>
    </div>
  )
}

export default function App() {
  const [view, setView] = useState('dashboard')
  const [dash, setDash] = useState(null)
  const [data, setData] = useState({ farmers: [], fields: [], crops: [], expenses: [], harvests: [] })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [user, setUser] = useState(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [loading, setLoading] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  const loadAll = async () => {
    setLoading(true)
    try {
      const [d, farmers, fields, crops, expenses, harvests] = await Promise.all([
        api('/api/dashboard'),
        api('/api/farmers?page=1&page_size=100&sort_by=name&sort_dir=asc'),
        api('/api/fields'), api('/api/crops'), api('/api/expenses'), api('/api/harvests'),
      ])
      setDash(d)
      setData({ farmers: farmers.items, fields, crops, expenses, harvests })
      setError('')
      setRefreshKey((k) => k + 1)
    } catch (e) {
      setError('Could not reach the backend. Make sure it is running on port 8000. ' + e.message)
    } finally {
      setLoading(false)
    }
  }

  // Route guard: validate the stored token before showing the app.
  useEffect(() => {
    if (!getToken()) { setAuthChecked(true); return }
    api('/api/auth/me')
      .then((u) => setUser(u))
      .catch(() => localStorage.removeItem(TOKEN_KEY))
      .finally(() => setAuthChecked(true))
  }, [])
  useEffect(() => { if (user) loadAll() }, [user])

  const flash = (msg) => { setNotice(msg); setTimeout(() => setNotice(''), 3000) }
  const logout = () => {
    localStorage.removeItem(TOKEN_KEY)
    setUser(null); setDash(null); setView('dashboard')
  }

  if (!authChecked) {
    return <div className="flex min-h-screen items-center justify-center bg-amber-50 text-stone-500">Loading...</div>
  }
  if (!user) return <LoginPage onLogin={setUser} />

  return (
    <div className="flex min-h-screen bg-[#faf7f0]">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-green-900 text-green-100">
        <div className="px-5 pb-2 pt-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-100 text-green-900">
              <Icon d="M12 22V12M12 12C12 7 8 3 3 3c0 5 4 9 9 9zM12 12c0-5 4-9 9-9 0 5-4 9-9 9z" />
            </div>
            <div>
              <p className="font-bold leading-tight text-white">Farm Manager</p>
              <p className="text-xs text-green-300">Fields, crops &amp; harvest</p>
            </div>
          </div>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV.map((item) => (
            <button key={item.id} onClick={() => setView(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                view === item.id ? 'bg-amber-100 text-green-900' : 'text-green-100 hover:bg-green-800 hover:text-white'}`}>
              <Icon d={item.icon} /> {item.label}
            </button>
          ))}
        </nav>
        <div className="border-t border-green-800 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-green-800 text-sm font-bold uppercase text-amber-100">
              {user.username.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{user.username}</p>
              <p className="text-xs text-green-300">PKR · acres</p>
            </div>
          </div>
          <button onClick={logout}
            className="mt-3 text-sm font-medium text-green-200 hover:text-white">Log out</button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-6 py-6 lg:px-10">
        {error && <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {notice && <div className="mb-4 rounded-2xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">{notice}</div>}

        {view === 'dashboard' && dash && <Dashboard dash={dash} data={data} go={setView} />}
        {ENTITIES[view] && (
          <CrudScreen key={view} config={ENTITIES[view]} rows={data[view]} data={data}
            reload={loadAll} flash={flash} setError={setError}
            loading={loading} refreshKey={refreshKey} paginated={view === 'farmers'} />
        )}
        {view === 'profit' && <FieldProfit setError={setError} />}
        {loading && !dash && <p className="text-stone-500">Loading...</p>}
        {!dash && !error && !loading && view === 'dashboard' && (
          <p className="text-stone-500">No dashboard data yet.</p>
        )}
      </main>
    </div>
  )
}

const seasonChip = (season) =>
  season === 'Kharif' ? 'bg-green-100 text-green-800'
    : season === 'Rabi' ? 'bg-amber-100 text-amber-800'
    : 'bg-stone-100 text-stone-700'

const statusChip = (status) =>
  status === 'Growing' ? 'bg-green-100 text-green-800'
    : status === 'Harvested' ? 'bg-amber-100 text-amber-800'
    : 'bg-red-50 text-red-700'

function seasonProgress(crop) {
  const start = Date.parse(crop.sowing_date)
  const end = Date.parse(crop.expected_harvest)
  if (!start || !end || end <= start) return null
  const pct = ((Date.now() - start) / (end - start)) * 100
  return Math.min(100, Math.max(0, Math.round(pct)))
}

function Dashboard({ dash, data, go }) {
  const maxExpense = Math.max(1, ...dash.expense_by_category.map((c) => c.total))
  const maxRevenue = Math.max(1, ...dash.revenue_by_crop.map((c) => c.total))
  const fields = (data && data.fields) || []
  const crops = (data && data.crops) || []
  const cropForField = (field) => {
    const mine = crops.filter((c) => c.field_id === field.id)
    return mine.find((c) => c.status === 'Growing') || mine[0] || null
  }
  const timeline = [...crops]
    .sort((a, b) => (a.status === 'Growing' ? 0 : 1) - (b.status === 'Growing' ? 0 : 1)
      || String(b.sowing_date || '').localeCompare(String(a.sowing_date || '')))
    .slice(0, 6)
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-green-950">Farm Overview</h1>
          <p className="text-sm text-stone-500">Farmers, fields, crops, costs and harvest income.</p>
        </div>
        <button onClick={() => go('harvests')}
          className="rounded-full bg-green-800 px-5 py-2 text-sm font-semibold text-white hover:bg-green-900">
          + Record Harvest
        </button>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <section className="rounded-3xl bg-green-800 p-6 text-white sm:p-7 xl:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-green-300">Profit / Loss so far</p>
            <span className="rounded-full bg-green-900/60 px-3 py-1 text-xs font-medium text-amber-100">
              {num(dash.total_area_acres)} acres · {dash.fields} fields
            </span>
          </div>
          <p className={`mt-3 text-4xl font-bold tabular-nums tracking-tight sm:text-5xl ${
            dash.profit_loss >= 0 ? 'text-white' : 'text-red-200'}`}>{fmt(dash.profit_loss)}</p>
          <div className="mt-7 grid grid-cols-3 divide-x divide-green-700/70 border-t border-green-700/70 pt-5">
            <div className="pr-4">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-green-300">Harvest revenue</p>
              <p className="mt-1 font-semibold tabular-nums text-amber-100">{fmt(dash.total_revenue)}</p>
            </div>
            <div className="px-4">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-green-300">Total expenses</p>
              <p className="mt-1 font-semibold tabular-nums text-white">{fmt(dash.total_expenses)}</p>
            </div>
            <div className="pl-4">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-green-300">Yield harvested</p>
              <p className="mt-1 font-semibold tabular-nums text-white">{num(dash.total_yield_kg)} kg</p>
            </div>
          </div>
        </section>

        <div className="grid gap-4">
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-stone-500">Farmers</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-green-900">{dash.farmers}</p>
            <p className="mt-1 text-sm text-stone-500">{dash.fields} fields, {num(dash.total_area_acres)} acres in total</p>
          </section>
          <section className="rounded-2xl border border-amber-200 bg-amber-100/60 p-5">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-800">Crops in the ground</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-green-900">{dash.growing_crops}</p>
            <p className="mt-1 text-sm text-stone-600">of {dash.crops} crops recorded, currently growing</p>
          </section>
        </div>
      </div>

      <section className="mt-8">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="font-semibold text-green-950">Your Fields</h2>
          <button onClick={() => go('fields')} className="text-sm font-medium text-green-800 hover:underline">
            View all fields
          </button>
        </div>
        {fields.length === 0 && (
          <p className="rounded-2xl border border-stone-200 bg-white px-5 py-6 text-center text-sm text-stone-500">
            No fields yet. Add a farmer, then a field, to see field cards here.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {fields.slice(0, 6).map((field) => {
            const crop = cropForField(field)
            return (
              <article key={field.id} className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold text-green-950">{field.name}</h3>
                    <p className="mt-0.5 truncate text-xs text-stone-500">
                      {field.farmer_name || 'Farmer'}{field.location ? ` · ${field.location}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold tabular-nums text-amber-900">
                    {num(field.area_acres)} acres
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 text-xs font-medium text-stone-600">
                  {field.soil_type && <span className="rounded-full bg-stone-100 px-2.5 py-1">{field.soil_type} soil</span>}
                  {field.irrigation && <span className="rounded-full bg-stone-100 px-2.5 py-1">{field.irrigation}</span>}
                </div>
                <div className="mt-4 border-t border-stone-100 pt-3">
                  {crop ? (
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate font-medium text-green-900">{crop.crop_name}</span>
                      <span className="flex shrink-0 gap-1.5">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${seasonChip(crop.season)}`}>{crop.season}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusChip(crop.status)}`}>{crop.status}</span>
                      </span>
                    </div>
                  ) : (
                    <p className="text-sm text-stone-500">No crop sown on this field yet.</p>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm xl:col-span-3">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="font-semibold text-green-950">Crop Season Timeline</h2>
            <button onClick={() => go('crops')} className="text-sm font-medium text-green-800 hover:underline">
              All crops
            </button>
          </div>
          {timeline.length === 0 && <p className="text-sm text-stone-500">No crops recorded yet.</p>}
          <ol className="relative ml-2 space-y-5 border-l-2 border-amber-200 pl-6">
            {timeline.map((crop) => {
              const pct = seasonProgress(crop)
              return (
                <li key={crop.id} className="relative">
                  <span className={`absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-white ${
                    crop.status === 'Growing' ? 'bg-green-700' : crop.status === 'Harvested' ? 'bg-amber-500' : 'bg-red-400'}`} />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-green-950">{crop.crop_name}</span>
                    <span className="text-sm text-stone-500">on {crop.field_name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${seasonChip(crop.season)}`}>{crop.season}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusChip(crop.status)}`}>{crop.status}</span>
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    Sown {crop.sowing_date || '—'}
                    {crop.expected_harvest ? ` · expected harvest ${crop.expected_harvest}` : ''}
                  </p>
                  {pct !== null && crop.status === 'Growing' && (
                    <div className="mt-2 flex items-center gap-3">
                      <div className="h-2 flex-1 rounded-full bg-amber-100">
                        <div className="h-2 rounded-full bg-green-700" style={{ width: pct + '%' }} />
                      </div>
                      <span className="text-xs tabular-nums text-stone-500">{pct}% of season</span>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </section>

        <div className="grid content-start gap-6 xl:col-span-2">
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold text-green-950">Revenue by Crop</h2>
            <div className="space-y-3">
              {dash.revenue_by_crop.map((c) => (
                <BarRow key={c.crop_name} label={c.crop_name} value={c.total} max={maxRevenue} color="#166534" />
              ))}
              {dash.revenue_by_crop.length === 0 && <p className="text-sm text-stone-500">No harvests yet.</p>}
            </div>
          </section>
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold text-green-950">Expenses by Category</h2>
            <div className="space-y-3">
              {dash.expense_by_category.map((c) => (
                <BarRow key={c.category} label={c.category} value={c.total} max={maxExpense} color="#b45309" />
              ))}
              {dash.expense_by_category.length === 0 && <p className="text-sm text-stone-500">No expenses yet.</p>}
            </div>
          </section>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-amber-200 bg-amber-100/50 p-5">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="font-semibold text-green-950">Recent Harvests</h2>
            <button onClick={() => go('profit')} className="text-sm font-medium text-green-800 hover:underline">
              Profit by field
            </button>
          </div>
          {dash.recent_harvests.map((h) => (
            <div key={h.id} className="flex justify-between border-b border-amber-200/70 py-2.5 text-sm last:border-0">
              <span className="text-stone-700">{h.crop_name || 'Crop'} — {h.field_name}
                <span className="block text-xs text-stone-500">{h.harvest_date} · {num(h.yield_kg)} kg</span></span>
              <span className="font-semibold tabular-nums text-green-800">{fmt(h.revenue)}</span>
            </div>
          ))}
          {dash.recent_harvests.length === 0 && <p className="text-sm text-stone-500">No harvests recorded.</p>}
        </section>
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-semibold text-green-950">Recent Expenses</h2>
          {dash.recent_expenses.map((e) => (
            <div key={e.id} className="flex justify-between border-b border-stone-100 py-2.5 text-sm last:border-0">
              <span className="text-stone-700">{e.category} — {e.field_name}
                <span className="block text-xs text-stone-500">{e.date} · {e.description}</span></span>
              <span className="font-semibold tabular-nums text-red-600">{fmt(e.amount)}</span>
            </div>
          ))}
          {dash.recent_expenses.length === 0 && <p className="text-sm text-stone-500">No expenses recorded.</p>}
        </section>
      </div>
    </div>
  )
}

function CrudScreen({ config, rows, data, reload, flash, setError, loading, refreshKey, paginated }) {
  const [search, setSearch] = useState('')
  const [form, setForm] = useState(config.defaults)
  const [editingId, setEditingId] = useState(null)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  // Server-side pagination state (farmers list).
  const [pageRows, setPageRows] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [sortBy, setSortBy] = useState('name')
  const [sortDir, setSortDir] = useState('asc')
  const [pageLoading, setPageLoading] = useState(false)
  const pageSize = 10
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  const loadPage = async () => {
    if (!paginated) return
    setPageLoading(true)
    try {
      const params = new URLSearchParams({
        page, page_size: pageSize, search, sort_by: sortBy, sort_dir: sortDir,
      })
      const result = await api(`${config.endpoint}?${params}`)
      setPageRows(result.items); setTotal(result.total)
    } catch (e) { setError(e.message) } finally { setPageLoading(false) }
  }
  useEffect(() => { loadPage() }, [paginated, page, search, sortBy, sortDir, refreshKey])

  const filtered = useMemo(() => rows.filter((r) =>
    !search || Object.values(r).join(' ').toLowerCase().includes(search.toLowerCase())
  ), [rows, search])
  const shownRows = paginated ? pageRows : filtered
  const shownTotal = paginated ? total : filtered.length
  const listLoading = paginated ? pageLoading : loading

  const buildPayload = () => {
    const payload = {}
    for (const f of config.fields) {
      let v = form[f.key]
      if (f.type === 'number') v = v === '' ? 0 : Number(v)
      if (f.type === 'ref') v = v === '' ? null : Number(v)
      if (typeof v === 'string') v = v.trim()
      payload[f.key] = v
    }
    return payload
  }

  const validate = () => {
    for (const f of config.fields) {
      const v = form[f.key]
      if (f.required && (v === '' || v === null || v === undefined)) {
        return `${f.label} is required.`
      }
      if (f.type === 'number' && v !== '' && Number(v) < 0) {
        return `${f.label} cannot be negative.`
      }
    }
    if (config.singular === 'Farmer') {
      const digits = String(form.phone || '').replace(/\D/g, '')
      if (digits.length < 10 || digits.length > 15) {
        return 'Phone must be a valid number, e.g. 0300-1234567.'
      }
    }
    if (['Expense', 'Harvest'].includes(config.singular)) {
      const amountKey = config.singular === 'Expense' ? 'amount' : 'yield_kg'
      if (Number(form[amountKey]) <= 0) return 'Amount / yield must be greater than 0.'
    }
    if (config.singular === 'Field' && Number(form.area_acres) <= 0) {
      return 'Area must be greater than 0.'
    }
    return ''
  }

  const submit = async (e) => {
    e.preventDefault()
    const problem = validate()
    if (problem) { setFormError(problem); return }
    setSaving(true); setFormError('')
    try {
      const payload = buildPayload()
      if (editingId) {
        await api(`${config.endpoint}/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) })
        flash(`${config.singular} updated.`)
      } else {
        await api(config.endpoint, { method: 'POST', body: JSON.stringify(payload) })
        flash(`${config.singular} added.`)
      }
      setForm(config.defaults); setEditingId(null); reload()
    } catch (err) { setFormError(err.message) } finally { setSaving(false) }
  }

  const startEdit = (row) => {
    const next = { ...config.defaults }
    for (const f of config.fields) next[f.key] = row[f.key] ?? ''
    setForm(next); setEditingId(row.id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const remove = async (row) => {
    const name = row.name || row.crop_name || row.category || `#${row.id}`
    if (!window.confirm(`Delete this ${config.singular.toLowerCase()} (${name})?`)) return
    try {
      await api(`${config.endpoint}/${row.id}`, { method: 'DELETE' })
      flash(`${config.singular} deleted.`); reload()
    } catch (err) { setError(err.message) }
  }

  const exportCsv = async () => {
    try {
      const params = new URLSearchParams({ search })
      await downloadCsv(`${config.endpoint}/export.csv?${params}`, 'farmers.csv')
      flash('Farmers exported to CSV.')
    } catch (err) { setError(err.message) }
  }

  const previewRevenue = config.singular === 'Harvest' && form.yield_kg && form.price_per_kg
    ? Number(form.yield_kg) * Number(form.price_per_kg) : null

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-green-950">{config.title}</h1>
      <p className="mb-6 text-sm text-stone-500">{config.blurb}</p>

      <form onSubmit={submit} className="mb-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold text-green-950">
          {editingId ? `Edit ${config.singular}` : `Add ${config.singular}`}
        </h2>
        {formError && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {config.fields.map((f) => (
            <div key={f.key}>
              <label className={labelCls}>{f.label}</label>
              {f.type === 'ref' ? (
                <select className={inputCls} required={f.required} value={form[f.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                  <option value="">{f.optional ? '— None —' : 'Select...'}</option>
                  {(data[f.ref] || []).map((item) => (
                    <option key={item.id} value={item.id}>{refLabel(f.ref, item)}</option>
                  ))}
                </select>
              ) : f.type === 'select' ? (
                <select className={inputCls} value={form[f.key]}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                  {f.options.map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : (
                <input className={inputCls} type={f.type || 'text'} required={f.required}
                  min={f.type === 'number' ? 0 : undefined} step={f.type === 'number' ? 'any' : undefined}
                  placeholder={f.placeholder || ''} value={form[f.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              )}
            </div>
          ))}
        </div>
        {previewRevenue !== null && (
          <p className="mt-4 rounded-lg bg-amber-100/70 px-4 py-2.5 text-sm text-green-900 rounded-xl">
            Expected revenue: <strong>{fmt(previewRevenue)}</strong>
            {' '}({num(form.yield_kg)} kg × {fmt(form.price_per_kg)} per kg)
          </p>
        )}
        <div className="mt-4 flex gap-2">
          <button disabled={saving}
            className="rounded-full bg-green-800 px-5 py-2 text-sm font-semibold text-white hover:bg-green-900 disabled:opacity-60">
            {saving ? 'Saving...' : editingId ? 'Save Changes' : `Add ${config.singular}`}
          </button>
          {editingId && (
            <button type="button" onClick={() => { setForm(config.defaults); setEditingId(null) }}
              className="rounded-full border border-stone-300 bg-white px-5 py-2 text-sm font-medium text-stone-700 hover:bg-amber-50/60">
              Cancel
            </button>
          )}
        </div>
      </form>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input className={`${inputCls} max-w-xs`} placeholder={`Search ${config.title.toLowerCase()}...`}
            value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
          {paginated && (
            <>
              <select className={`${inputCls} w-48`} value={`${sortBy}:${sortDir}`}
                onChange={(e) => { const [b, d] = e.target.value.split(':'); setSortBy(b); setSortDir(d); setPage(1) }}>
                <option value="name:asc">Name A-Z</option>
                <option value="name:desc">Name Z-A</option>
                <option value="land_acres:desc">Land: high to low</option>
                <option value="land_acres:asc">Land: low to high</option>
                <option value="joined_date:desc">Recently joined</option>
                <option value="district:asc">District A-Z</option>
              </select>
              <button onClick={exportCsv}
                className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-amber-50/60">
                Export CSV
              </button>
            </>
          )}
          <span className="ml-auto text-sm text-stone-500">{shownTotal} records</span>
        </div>
        {listLoading ? (
          <p className="py-6 text-center text-sm text-stone-500">Loading {config.title.toLowerCase()}...</p>
        ) : shownRows.length === 0 ? (
          <p className="py-6 text-center text-sm text-stone-500">
            No {config.title.toLowerCase()} found{search ? ` for "${search}"` : ''}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                  {config.columns.map(([, label]) => <th key={label} className="py-2 pr-3">{label}</th>)}
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shownRows.map((row) => (
                  <tr key={row.id} className="border-b border-stone-100 hover:bg-amber-50/60">
                    {config.columns.map(([key, , format]) => (
                      <td key={key} className="py-2.5 pr-3 text-stone-700">
                        {key === 'status' ? (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            row[key] === 'Growing' ? 'bg-green-100 text-green-800'
                              : row[key] === 'Harvested' ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-50 text-red-700'}`}>{row[key]}</span>
                        ) : format ? format(row[key]) : (row[key] ?? '-')}
                      </td>
                    ))}
                    <td className="whitespace-nowrap py-2.5 text-right">
                      <button onClick={() => startEdit(row)} className="mr-2 font-medium text-green-800 hover:underline">Edit</button>
                      <button onClick={() => remove(row)} className="font-medium text-red-600 hover:underline">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {paginated && (
          <div className="mt-4 flex items-center justify-between text-sm text-stone-600">
            <button disabled={page <= 1 || pageLoading} onClick={() => setPage(page - 1)}
              className="rounded-full border border-stone-300 bg-white px-4 py-1.5 font-medium hover:bg-amber-50/60 disabled:opacity-50">
              Previous
            </button>
            <span>Page {page} of {totalPages}</span>
            <button disabled={page >= totalPages || pageLoading} onClick={() => setPage(page + 1)}
              className="rounded-full border border-stone-300 bg-white px-4 py-1.5 font-medium hover:bg-amber-50/60 disabled:opacity-50">
              Next
            </button>
          </div>
        )}
      </section>
    </div>
  )
}

function FieldProfit({ setError }) {
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    api('/api/reports/field-profit')
      .then(setReport).catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [setError])
  if (loading) return <p className="text-stone-500">Loading report...</p>
  if (!report || report.fields.length === 0) {
    return (
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-green-950">Profit / Loss by Field</h1>
        <p className="mt-4 rounded-2xl border border-stone-200 bg-white px-4 py-6 text-center text-sm text-stone-500">
          No fields yet. Add a farmer and a field to see profit / loss here.
        </p>
      </div>
    )
  }

  const maxAbs = Math.max(1, ...report.fields.map((f) => Math.abs(f.profit_loss)))
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight text-green-950">Profit / Loss by Field</h1>
      <p className="mb-6 text-sm text-stone-500">
        Harvest revenue minus all recorded expenses for each field.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total Revenue" value={fmt(report.total_revenue)} tone="text-green-800" />
        <StatCard label="Total Expenses" value={fmt(report.total_expenses)} tone="text-red-600" />
        <StatCard label="Net Profit / Loss" value={fmt(report.total_profit_loss)}
          tone={report.total_profit_loss >= 0 ? 'text-green-800' : 'text-red-600'} />
      </div>

      <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500">
                <th className="py-2 pr-3">Field</th><th className="py-2 pr-3">Farmer</th>
                <th className="py-2 pr-3 text-right">Area</th>
                <th className="py-2 pr-3 text-right">Expenses</th>
                <th className="py-2 pr-3 text-right">Revenue</th>
                <th className="py-2 pr-3 text-right">Yield</th>
                <th className="py-2 pr-3">Profit / Loss</th>
                <th className="py-2 text-right">Per Acre</th>
              </tr>
            </thead>
            <tbody>
              {report.fields.map((f) => (
                <tr key={f.field_id} className="border-b border-stone-100 hover:bg-amber-50/60">
                  <td className="py-3 pr-3">
                    <span className="font-medium text-stone-800">{f.field_name}</span>
                    <span className="block text-xs text-stone-500">{f.location}</span>
                  </td>
                  <td className="py-3 pr-3 text-stone-700">{f.farmer_name}</td>
                  <td className="py-3 pr-3 text-right text-stone-700">{num(f.area_acres)} ac</td>
                  <td className="py-3 pr-3 text-right text-red-600">{fmt(f.total_expenses)}</td>
                  <td className="py-3 pr-3 text-right text-green-800">{fmt(f.total_revenue)}</td>
                  <td className="py-3 pr-3 text-right text-stone-700">
                    {num(f.total_yield_kg)} kg
                    <span className="block text-xs text-stone-500">{num(f.yield_per_acre_kg)} kg/acre</span>
                  </td>
                  <td className="w-48 py-3 pr-3">
                    <span className={`font-semibold ${f.profit_loss >= 0 ? 'text-green-800' : 'text-red-600'}`}>
                      {fmt(f.profit_loss)}
                    </span>
                    <div className="mt-1 h-2 rounded bg-stone-100">
                      <div className={`h-2 rounded ${f.profit_loss >= 0 ? 'bg-green-700' : 'bg-red-500'}`}
                        style={{ width: Math.max(2, (Math.abs(f.profit_loss) / maxAbs) * 100) + '%' }} />
                    </div>
                  </td>
                  <td className={`py-3 text-right font-medium ${f.profit_per_acre >= 0 ? 'text-green-800' : 'text-red-600'}`}>
                    {fmt(f.profit_per_acre)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-xs text-stone-500">
          Fields with crops still growing show expenses so far and no revenue yet, so they appear
          negative until harvest is recorded.
        </p>
      </section>
    </div>
  )
}
