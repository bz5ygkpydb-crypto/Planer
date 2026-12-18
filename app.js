import { SUPABASE_URL, SUPABASE_KEY, DEFAULT_CATEGORIES, ALLOW_SIGNUP, APP_URL, CATEGORY_RENAMES, DEFAULT_INCOME_CATEGORIES } from './config.js';

const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

// Demo-Modus (?demo): ohne Konto, Daten bleiben nur in diesem Browser.
const DEMO = new URLSearchParams(location.search).has('demo');

// ---------- Hilfsfunktionen ----------
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const today = () => iso(new Date());
const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const monthEnd = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0);
const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const monthLabel = (d) => d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
const dayLabel = (s) => parseISO(s).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDate = (s) => parseISO(s).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function parseAmount(str) {
  let s = String(str ?? '').replace(/[^0-9,.]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return s && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

let toastTimer;
function toast(text) {
  $toast.textContent = text;
  $toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.remove('show'), 2600);
}

function friendlyError(e) {
  if (e?.code === 'PGRST205' || e?.code === '42P01') {
    return 'Die Datenbank ist noch nicht eingerichtet. Führe supabase/schema.sql im Supabase SQL Editor aus.';
  }
  if (/Invalid login credentials/i.test(e?.message)) return 'E-Mail oder Passwort stimmt nicht.';
  if (/Email not confirmed/i.test(e?.message)) return 'Bitte bestätige zuerst deine E-Mail-Adresse (Link in der Mail von Supabase).';
  if (/Signups not allowed/i.test(e?.message)) return 'Neue Konten können nicht erstellt werden.';
  if (/not_invited|Database error saving new user/i.test(e?.message)) {
    return 'Diese E-Mail-Adresse ist nicht eingeladen. Bitte die Person, die dich einladen möchte, genau diese Adresse einzutragen.';
  }
  if (/attachments|Bucket not found|row-level security.*object|belege/i.test(e?.message)) return 'Die Beleg-Funktion braucht eine kleine Datenbank-Erweiterung: supabase/migration-belege.sql im Supabase SQL Editor ausführen.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(e?.message)) return 'Keine Verbindung zum Server.';
  return e?.message || 'Unbekannter Fehler';
}

// ---------- Kalender-Farben ----------
const CAL_COLORS = [
  ['#3b6cf6', 'Blau'],
  ['#d9423a', 'Rot'],
  ['#1f9d57', 'Grün'],
  ['#e08a00', 'Orange'],
  ['#8e5bd9', 'Lila'],
  ['#d94a8c', 'Pink'],
  ['#12a3a3', 'Türkis'],
  ['#6b7280', 'Grau'],
];
const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : 'var(--accent)');

// Welche Kalender ausgeblendet sind, merkt sich jedes Gerät für sich.
function loadHiddenCals() {
  try {
    return new Set(JSON.parse(localStorage.getItem('planer-hidden-cals')) || []);
  } catch {
    return new Set();
  }
}
function saveHiddenCals() {
  try {
    localStorage.setItem('planer-hidden-cals', JSON.stringify([...state.hiddenCals]));
  } catch {
    /* Speicher nicht verfügbar */
  }
}

// Ausgeblendete Bereiche und Reiter, ebenfalls pro Gerät gemerkt.
function loadHiddenUI() {
  try {
    return new Set(JSON.parse(localStorage.getItem('planer-hidden-ui')) || []);
  } catch {
    return new Set();
  }
}
function saveHiddenUI() {
  try {
    localStorage.setItem('planer-hidden-ui', JSON.stringify([...state.hiddenUI]));
  } catch {
    /* Speicher nicht verfügbar */
  }
}

// ---------- Zustand ----------
const state = {
  tab: 'heute',
  anim: 'view',
  calView: 'monat',
  planerView: 'kalender',
  openEv: null,
  showDone: false,
  fabOpen: false,
  justToggled: null,
  agenda: [],
  user: null,
  authMode: 'login',
  authMsg: null,
  authEmail: '',
  calMonth: monthStart(new Date()),
  selDate: today(),
  finMonth: monthStart(new Date()),
  prioFilter: 'alle',
  events: [],
  calendars: [],
  hiddenCals: loadHiddenCals(),
  hiddenUI: loadHiddenUI(),
  todos: [],
  tx: [],
  recurring: [],
  overrides: [],
  accounts: [],
  hist: [],
  accTx: [],
  finView: 'uebersicht',
  debts: [],
  todoLists: [],
  jobs: [],
  jobSeg: 'neu',
  jobLimit: 40,
  jobFilter: { country: 'alle', city: 'alle', type: 'alle', area: 'alle', fit: 'alle' },
  listFilter: 'alle',
  accDetail: null,
  accSeg: 'alle',
  accMode: 'depot',
  rates: {},
  positions: [],
  quotes: {},
  lastAcc: null,
  aliases: {},
  isOwner: false,
  invites: [],
  categories: DEFAULT_CATEGORIES,
  incomeCategories: DEFAULT_INCOME_CATEGORIES,
  token: null,
  error: null,
};

// ---------- Datenzugriff ----------
let sb = null;
let db = null;

function supaDb() {
  const ok = ({ data, error }) => {
    if (error) throw error;
    return data;
  };
  return {
    async list(table, range) {
      let q = sb.from(table).select('*');
      if (range) q = q.gte(range.col, range.from).lte(range.col, range.to);
      return ok(await q);
    },
    async listEvents(from, to) {
      return ok(
        await sb
          .from('events')
          .select('*')
          .lte('date', to)
          .or(`end_date.gte.${from},and(end_date.is.null,date.gte.${from})`),
      );
    },
    // Alle Zeilen mit from <= col <= to (seitenweise, damit auch mehr als 1000 Zeilen ankommen).
    async listRange(table, col, from, to) {
      const all = [];
      for (let i = 0; ; i += 1000) {
        const page = ok(await sb.from(table).select('*').gte(col, from).lte(col, to).order('id').range(i, i + 999));
        all.push(...page);
        if (page.length < 1000) return all;
      }
    },
    async listAll(table) {
      const all = [];
      for (let from = 0; ; from += 1000) {
        const page = ok(await sb.from(table).select('*').order('id').range(from, from + 999));
        all.push(...page);
        if (page.length < 1000) return all;
      }
    },
    async insertMany(table, rows) {
      for (let i = 0; i < rows.length; i += 500) ok(await sb.from(table).insert(rows.slice(i, i + 500)));
    },
    async insert(table, row) {
      return ok(await sb.from(table).insert(row).select().single());
    },
    async update(table, id, patch) {
      return ok(await sb.from(table).update(patch).eq('id', id).select().single());
    },
    async remove(table, id) {
      return ok(await sb.from(table).delete().eq('id', id));
    },
    async updateWhere(table, col, value, patch) {
      const q = sb.from(table).update(patch);
      return ok(await (value === null ? q.is(col, null) : q.eq(col, value)));
    },
    // Belege liegen im privaten Speicher "belege", je Konto in einem eigenen Ordner.
    async uploadFile(file) {
      const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-80);
      const path = `${state.user.id}/${crypto.randomUUID()}-${safe}`;
      const { error } = await sb.storage.from('belege').upload(path, file, { contentType: file.type || 'application/octet-stream' });
      if (error) throw error;
      return { path, name: file.name, type: file.type, size: file.size };
    },
    async fileUrl(path) {
      const { data, error } = await sb.storage.from('belege').createSignedUrl(path, 600);
      if (error) throw error;
      return data.signedUrl;
    },
    async removeFiles(paths) {
      if (paths.length) await sb.storage.from('belege').remove(paths);
    },
    async isOwner() {
      return ok(await sb.rpc('is_owner')) === true;
    },
    async getSettings() {
      return ok(await sb.from('user_settings').select('*').maybeSingle());
    },
    async saveSettings(patch) {
      return ok(await sb.from('user_settings').upsert({ user_id: state.user.id, ...patch }));
    },
  };
}

const demoFiles = new Map();
function localDb() {
  const KEY = 'planer-demo';
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {
      return {};
    }
  };
  const write = (d) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(d));
    } catch {
      /* Speicher nicht verfügbar */
    }
  };
  let mem = read();
  const rows = (t) => (mem[t] ||= []);
  return {
    async list(table, range) {
      return rows(table).filter((r) => !range || (r[range.col] >= range.from && r[range.col] <= range.to));
    },
    async listEvents(from, to) {
      return rows('events').filter((e) => e.date <= to && (e.end_date || e.date) >= from);
    },
    async listRange(table, col, from, to) {
      return rows(table).filter((r) => r[col] >= from && r[col] <= to);
    },
    async listAll(table) {
      return [...rows(table)];
    },
    async insertMany(table, list) {
      for (const row of list) rows(table).push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row });
      write(mem);
    },
    async insert(table, row) {
      const r = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
      rows(table).push(r);
      write(mem);
      return r;
    },
    async update(table, id, patch) {
      const r = rows(table).find((x) => x.id === id);
      Object.assign(r, patch);
      write(mem);
      return r;
    },
    async remove(table, id) {
      mem[table] = rows(table).filter((x) => x.id !== id);
      write(mem);
    },
    async updateWhere(table, col, value, patch) {
      for (const r of rows(table)) if ((r[col] ?? null) === value) Object.assign(r, patch);
      write(mem);
    },
    // Demo: Belege bleiben nur im Arbeitsspeicher dieser Sitzung.
    async uploadFile(file) {
      const path = `demo/${crypto.randomUUID()}-${file.name}`;
      demoFiles.set(path, file);
      return { path, name: file.name, type: file.type, size: file.size };
    },
    async fileUrl(path) {
      const f = demoFiles.get(path);
      if (!f) throw new Error('Im Demo-Modus sind Belege nach dem Neuladen weg.');
      return URL.createObjectURL(f);
    },
    async removeFiles() {},
    async isOwner() {
      return false;
    },
    async getSettings() {
      return mem.settings || null;
    },
    async saveSettings(patch) {
      mem.settings = { ...(mem.settings || {}), ...patch };
      write(mem);
    },
  };
}

async function loadEvents() {
  // Auch mehrtägige Termine laden, die vor dem Monat beginnen und in ihn hineinreichen.
  state.events = await db.listEvents(iso(monthStart(state.calMonth)), iso(monthEnd(state.calMonth)));
}
// Termine der nächsten 45 Tage für "Heute" und die Agenda.
async function loadAgenda() {
  state.agenda = await db.listEvents(today(), addDaysISO(45));
}
async function loadCalendars() {
  state.calendars = (await db.list('calendars')).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
}
async function loadTodos() {
  state.todos = await db.list('todos');
}
async function loadTx() {
  state.tx = await db.list('transactions', { col: 'date', from: iso(monthStart(state.finMonth)), to: iso(monthEnd(state.finMonth)) });
}
// Buchungen seit dem ältesten eingetragenen Kontostand, damit der aktuelle Stand berechnet werden kann.
async function loadAccountTx() {
  const dates = state.accounts.map((a) => a.balance_date).filter(Boolean).sort();
  state.accTx = dates.length ? await db.listRange('transactions', 'date', dates[0], today()) : [];
}

// Aktueller Kontostand = eingetragener Stand + alle Buchungen und fälligen festen Posten seitdem
// (Einnahme +, Ausgabe −). Feste Posten zählen ab ihrem Fälligkeitstag, Buchungen ab ihrem Datum.
// Am Stand-Tag selbst zählen nur Buchungen, die nach dem Eintragen des Standes angelegt wurden.
function balancesNow() {
  const t = today();
  const nowMonth = monthStart(new Date());
  const cache = new Map();
  const recOf = (m) => {
    const k = iso(m);
    if (!cache.has(k)) cache.set(k, recurringFor(m));
    return cache.get(k);
  };
  const out = new Map();
  for (const a of state.accounts) {
    const base = Number(a.balance);
    let delta = 0;
    if (a.balance_date) {
      const since = a.balance_date;
      const setAt = Date.parse(a.balance_set_at || a.created_at || '') || 0;
      for (const x of state.accTx) {
        const from = x.account_id === a.id;
        const to = x.to_account_id === a.id;
        if ((!from && !to) || x.date > t) continue;
        if (!(x.date > since || (x.date === since && Date.parse(x.created_at) > setAt))) continue;
        const amt = Number(x.amount);
        // Umbuchung: vom Quellkonto runter, aufs Zielkonto rauf. Sonst Einnahme +, Ausgabe −.
        if (x.type === 'umbuchung') delta += (from ? -amt : 0) + (to ? amt : 0);
        else delta += x.type === 'einnahme' ? amt : -amt;
      }
      for (let m = monthStart(parseISO(since)); m <= nowMonth; m = addMonths(m, 1)) {
        for (const x of recOf(m)) {
          if (x.account_id === a.id && x.date > since && x.date <= t) delta += x.type === 'einnahme' ? Number(x.amount) : -Number(x.amount);
        }
      }
    }
    out.set(a.id, { base, delta, value: Math.round((base + delta) * 100) / 100 });
  }
  return out;
}

// Depot: Positionen (Aktien) und Kurse. Fehlt die Tabelle noch, bleibt das Depot einfach leer.
async function loadPositions() {
  try {
    state.positions = await db.list('positions');
  } catch {
    state.positions = [];
  }
}
async function loadQuotes() {
  try {
    state.quotes = Object.fromEntries((await db.list('quotes')).map((q) => [q.symbol, q]));
  } catch {
    state.quotes = {};
  }
}

async function loadAccounts() {
  state.accounts = (await db.list('accounts')).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
}
// Buchungen der letzten 6 Monate für den Rückblick.
async function loadHist() {
  const now = new Date();
  state.hist = await db.list('transactions', { col: 'date', from: iso(addMonths(monthStart(now), -5)), to: iso(monthEnd(now)) });
}
async function loadTodoLists() {
  state.todoLists = (await db.list('todo_lists')).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
}
async function loadDebts() {
  state.debts = await db.list('debts');
}
// Monatsanpassungen für feste Posten. Fehlt die Tabelle noch, läuft die App ohne diese Funktion weiter.
async function loadOverrides() {
  try {
    state.overrides = await db.list('recurring_overrides');
    state.overridesMissing = false;
  } catch {
    state.overrides = [];
    state.overridesMissing = true;
  }
}
async function loadRecurring() {
  state.recurring = (await db.list('recurring')).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
}

// Abos sind Regeln, keine einzelnen Buchungen. Für jeden Monat wird berechnet, welche fällig sind.
// Ein abgelaufenes Abo bleibt als Regel gespeichert, damit vergangene Monate weiter stimmen.
function recurringFor(month) {
  const out = [];
  const last = monthEnd(month).getDate();
  for (const r of state.recurring) {
    const s = parseISO(r.start_date);
    const diff = (month.getFullYear() - s.getFullYear()) * 12 + month.getMonth() - s.getMonth();
    if (diff < 0 || diff % (r.interval_months || 1)) continue;
    const date = iso(new Date(month.getFullYear(), month.getMonth(), Math.min(s.getDate(), last)));
    if (date < r.start_date || (r.end_date && date > r.end_date)) continue;
    const ov = state.overrides.find((o) => o.recurring_id === r.id && String(o.month).slice(0, 7) === date.slice(0, 7));
    out.push({ recurringId: r.id, type: r.type, amount: ov ? ov.amount : r.amount, baseAmount: r.amount, overridden: Boolean(ov), category: r.category, account_id: r.account_id, merchant: r.name, date, created_at: '' });
  }
  return out;
}

// Einladen darf nur der Inhaber (das zuerst angelegte Konto). Für alle anderen bleibt die Liste leer.
async function loadInvites() {
  state.isOwner = await db.isOwner();
  state.invites = state.isOwner ? (await db.list('invites')).sort((a, b) => a.email.localeCompare(b.email)) : [];
}

function inviteMailto(email) {
  const url = APP_URL;
  const subject = 'Einladung zum Planer';
  const body = `Hallo,\n\nich habe dich zu meiner Planer-App eingeladen (Kalender, To-Dos und Finanzen).\n\n1. Öffne ${url}\n2. Tippe auf „Mit Einladung registrieren“\n3. Registriere dich mit genau dieser E-Mail-Adresse: ${email}\n4. Bestätige den Link in der Mail, die du danach bekommst\n\nDu bekommst ein eigenes Konto mit eigenen Daten.`;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// Alle Abbuchungen und Einnahmen aus Abos, die ab heute in den nächsten Tagen fällig werden.
function upcomingRecurring(days) {
  const now = new Date();
  const from = today();
  const to = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
  const out = [];
  for (let i = 0; i <= Math.ceil(days / 28) + 1; i++) out.push(...recurringFor(addMonths(monthStart(now), i)));
  return out.filter((x) => x.date >= from && x.date <= to).sort((a, b) => a.date.localeCompare(b.date));
}

async function loadSettings() {
  const s = await db.getSettings();
  state.categories = s?.categories?.length ? s.categories : DEFAULT_CATEGORIES;
  state.incomeCategories = Array.isArray(s?.income_categories) ? [...s.income_categories] : [...DEFAULT_INCOME_CATEGORIES];
  // Diese Kategorie gibt es immer: Einnahmen darin zählen bei "Übrig nach Fixkosten" nicht mit.
  if (!state.incomeCategories.includes(NO_PLAN)) state.incomeCategories.push(NO_PLAN);
  state.token = s?.api_token || null;
  state.aliases = s?.category_aliases || {};
  state.rates = s?.currency_rates && typeof s.currency_rates === 'object' ? s.currency_rates : {};
}

async function refresh() {
  try {
    await Promise.all([loadEvents(), loadAgenda(), loadCalendars(), loadTodos(), loadTx(), loadHist(), loadAccounts(), loadRecurring(), loadOverrides(), loadDebts(), loadTodoLists(), loadJobs(), loadSettings(), loadInvites(), loadPositions(), loadQuotes()]);
    if (await applyConfigRenames()) await Promise.all([loadTx(), loadHist(), loadRecurring()]);
    await loadAccountTx();
    state.error = null;
  } catch (e) {
    state.error = friendlyError(e);
  }
  render();
}

// Führt eine Änderung aus, lädt danach neu und zeigt Fehler an.
async function run(fn, okText) {
  try {
    await fn();
    if (okText) toast(okText);
    await refresh();
    return true;
  } catch (e) {
    toast(friendlyError(e));
    return false;
  }
}

// ---------- Ansichten ----------
const $bar = document.getElementById('bar');
const $fab = document.getElementById('fab');
const $scrim = document.getElementById('scrim');

const ICONS = {
  heute: '<svg viewBox="0 0 24 24"><path d="M4 11.2L12 4.5l8 6.7"/><path d="M6.2 9.8V19h11.6V9.8"/><path d="M10 19v-5h4v5"/></svg>',
  kalender: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  todos: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.3l2.6 2.6 4.8-5.3"/></svg>',
  planer: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14.5l2 2 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  finanzen: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="3.5"/><path d="M3 10.5h18M15.5 15h2"/></svg>',
  jobs: '<svg viewBox="0 0 24 24"><rect x="3" y="7.5" width="18" height="12" rx="3"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3 12.5h18"/></svg>',
  mehr: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/></svg>',
};
const shown = (id) => !state.hiddenUI.has(id);
const TABS = [
  ['heute', 'Heute'],
  ['planer', 'Planer'],
  ['finanzen', 'Finanzen'],
  ['jobs', 'Jobs'],
  ['mehr', 'Mehr'],
];
const FAB_ITEMS = [
  ['event', 'Termin', ICONS.kalender],
  ['todo', 'To-Do', ICONS.todos],
  ['tx', 'Buchung', ICONS.finanzen],
  ['job', 'Stelle', ICONS.jobs],
];

// Leiste und Schnell-Hinzufügen bleiben dauerhaft stehen (nur ihr Zustand wird aktualisiert),
// dadurch kann sich der Marker in der Leiste weich von Tab zu Tab bewegen.
const visibleTabs = () => TABS.filter(([id]) => id === 'mehr' || shown(`tab:${id}`));
function buildBar() {
  const tabs = visibleTabs();
  $bar.innerHTML = `<nav style="--n:${tabs.length}"><i class="ind"></i>
    <div class="side-brand"><i></i><b>Planer</b></div><div class="side-label">Navigation</div>
    ${tabs.map(([id, label]) => `<button class="tab" data-a="tab" data-tab="${id}">${ICONS[id]}<span>${label}</span><em class="cnt"></em></button>`).join('')}
    <div class="side-label cal-label">Kalender</div><div class="side-cals"></div></nav>`;
}
buildBar();
$fab.innerHTML = `<div class="fab-menu">${FAB_ITEMS.map(([k, label, icon], i) => `<button class="fab-item" style="--d:${(FAB_ITEMS.length - 1 - i) * 45}" data-a="fabadd" data-k="${k}">${icon}${label}</button>`).join('')}</div>
  <button class="fab-main" data-a="fab" aria-label="Neu hinzufügen" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>`;

function updateBar() {
  const tabs = visibleTabs();
  if (!tabs.some(([id]) => id === state.tab)) state.tab = tabs[0][0];
  const i = tabs.findIndex(([id]) => id === state.tab);
  $bar.hidden = false;
  $bar.querySelector('nav').style.setProperty('--i', i);
  $bar.querySelectorAll('.tab').forEach((b, j) => {
    b.classList.toggle('on', j === i);
    b.setAttribute('aria-current', j === i ? 'page' : 'false');
  });
  updateSide();
}

// Zahlen neben den Reitern und die Kalenderliste in der Seitenleiste (Laptop).
function updateSide() {
  const t = today();
  const cm = calMap();
  const dueTodos = state.todos.filter((x) => !x.done && x.due_date && x.due_date <= t).length;
  const todayEv = state.agenda.filter((e) => isVisibleEv(e, cm) && evCovers(e, t)).length;
  const counts = {
    heute: todayEv + dueTodos,
    planer: state.todos.filter((x) => !x.done).length,
    jobs: state.jobs.filter((j) => j.status === 'Neu').length,
  };
  $bar.querySelectorAll('.tab').forEach((b) => {
    const n = counts[b.dataset.tab];
    const el = b.querySelector('.cnt');
    if (el) el.textContent = n ? String(n) : '';
  });
  const box = $bar.querySelector('.side-cals');
  if (box) {
    const per = new Map();
    for (const e of state.events) per.set(e.calendar_id, (per.get(e.calendar_id) || 0) + 1);
    box.innerHTML = state.calendars
      .map((c) => {
        const off = state.hiddenCals.has(c.id);
        return `<button class="side-cal ${off ? 'off' : ''}" data-a="togglecal" data-id="${c.id}" aria-pressed="${!off}"><i style="background:${safeColor(c.color)}"></i><span>${esc(c.name)}</span><em>${per.get(c.id) || ''}</em></button>`;
      })
      .join('');
    $bar.querySelector('.cal-label').hidden = !state.calendars.length;
  }
}
function updateFab() {
  $fab.hidden = state.tab === 'mehr';
  $fab.classList.toggle('open', state.fabOpen);
  $fab.querySelector('.fab-main').setAttribute('aria-expanded', String(state.fabOpen));
  document.body.classList.toggle('fab-open', state.fabOpen);
}

function head(title, sub = '', right = '') {
  return `<header class="head"><div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div><div class="head-r">${DEMO ? '<span class="badge">Demo</span>' : ''}${right}</div></header>`;
}

// ---------- kleine Helfer für Ansichten ----------
const addDaysISO = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return iso(d);
};
const dayDiff = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 864e5);
const relDay = (s) => {
  const d = dayDiff(today(), s);
  return d === 0 ? 'Heute' : d === 1 ? 'Morgen' : d === -1 ? 'Gestern' : d > 1 ? `In ${d} Tagen` : `Vor ${-d} Tagen`;
};
const durText = (st, en) => {
  const [h1, m1] = st.split(':').map(Number);
  const [h2, m2] = en.split(':').map(Number);
  const mins = h2 * 60 + m2 - (h1 * 60 + m1);
  if (mins <= 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? (m ? `${h} Std. ${m} Min.` : `${h} Std.`) : `${m} Min.`;
};
const calMap = () => new Map(state.calendars.map((c) => [c.id, c]));
const isVisibleEv = (e, cm) => !cm.has(e.calendar_id) || !state.hiddenCals.has(e.calendar_id);
const evCovers = (e, date) => e.date <= date && date <= (e.end_date || e.date);
const byTime = (a, b) => (a.start_time || '').localeCompare(b.start_time || '');

// Ein Termin als Karte. Antippen klappt die Details auf (Zeit, Zeitraum, Kalender, Notiz, Aktionen).
function evHtml(e, ctx, cm) {
  const color = safeColor(cm.get(e.calendar_id)?.color);
  const multi = e.end_date && e.end_date > e.date;
  const st = e.start_time?.slice(0, 5);
  const en = e.end_time?.slice(0, 5);
  const first = !multi || e.date === ctx;
  const left = st && first ? `<b>${st}</b>${en && !multi ? `<small>${en}</small>` : ''}` : '<b>Ganztag</b>';
  const dur = st && en && !multi ? durText(st, en) : '';
  const dayNo = multi ? `Tag ${dayDiff(e.date, ctx) + 1} von ${dayDiff(e.date, e.end_date) + 1}` : '';
  const cal = cm.get(e.calendar_id)?.name;
  const meta = [cal, dur, dayNo].filter(Boolean).join(' · ');
  const rows = [
    ['Wann', multi ? `${fullDate(e.date)} – ${fullDate(e.end_date)}` : dayLabel(e.date)],
    ['Zeit', st ? `${st}${en ? ` – ${en}` : ''} Uhr${dur ? ` (${dur})` : ''}` : 'Ganztägig'],
    ['Kalender', cal || 'Ohne Kalender'],
    e.note ? ['Notiz', e.note] : null,
  ]
    .filter(Boolean)
    .map(([k, v]) => `<div class="evrow"><span>${k}</span><b>${esc(v)}</b></div>`)
    .join('');
  const open = state.openEv === e.id;
  return `<li class="ev ${open ? 'open' : ''}" data-id="${e.id}" style="--c:${color}">
    <button class="evtop" data-a="toggleev" data-id="${e.id}" aria-expanded="${open}">
      <span class="evtime">${left}</span><i class="evbar"></i>
      <span class="evmain"><span class="evtitle">${esc(e.title)}</span>${meta ? `<span class="evmeta">${esc(meta)}</span>` : ''}</span>
      <span class="chev">›</span>
    </button>
    <div class="evdetail"><div><div class="evinner">${rows}
      <div class="evact"><button class="btn small" data-a="editevent" data-id="${e.id}">Bearbeiten</button><button class="btn small danger" data-a="delevent" data-id="${e.id}">Löschen</button></div>
    </div></div></div></li>`;
}

// ---------- Heute ----------
const PRIO_ORDER = { hoch: 0, mittel: 1, niedrig: 2 };
const PRIO_LABEL = { hoch: 'Hoch', mittel: 'Mittel', niedrig: 'Niedrig' };

const listOf = (x) => state.todoLists.find((l) => l.id === x.list_id);
function listTag(x) {
  const l = listOf(x);
  return l && state.listFilter === 'alle' ? `<span class="sub ltag"><i style="background:${safeColor(l.color)}"></i>${esc(l.name)}</span>` : '';
}
function todoRow(x) {
  const t = today();
  const time = x.due_time ? x.due_time.slice(0, 5) : '';
  const overdue = !x.done && x.due_date && (x.due_date < t || (x.due_date === t && time && time < hm(new Date())));
  const when = x.due_date ? `${x.due_date === t ? 'Heute' : x.due_date === addDaysISO(1) ? 'Morgen' : shortDate(x.due_date)}${time ? `, ${time} Uhr` : ''}` : time ? `${time} Uhr` : '';
  const sub = when ? `<span class="sub ${overdue ? 'overdue' : ''}">${overdue ? 'Überfällig · ' : ''}${when}</span>` : '';
  return `<li class="row trow ${x.done ? 'done' : ''} ${state.justToggled === x.id ? 'arrive' : ''}" data-id="${x.id}">
    <button class="check ${x.done ? 'on' : ''}" data-a="toggletodo" data-id="${x.id}" aria-label="${x.done ? 'Als offen markieren' : 'Erledigen'}"><svg viewBox="0 0 24 24"><path d="M6.5 12.5l3.8 3.8 7.2-8"/></svg></button>
    <button class="main" data-a="edittodo" data-id="${x.id}"><span class="title">${esc(x.title)}</span>${sub}${listTag(x)}${x.note ? `<span class="sub tnote">${esc(x.note)}</span>` : ''}</button>
    <span class="prio ${x.priority}">${PRIO_LABEL[x.priority]}</span></li>`;
}

// Kleines Kalenderblatt als Objekt im Hero.
function heroObject(date) {
  const d = parseISO(date);
  return `<div class="hero-obj" aria-hidden="true"><div class="cal-obj back"></div><div class="cal-obj"><i>${d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', '')}</i><b>${d.getDate()}</b><small>${d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')}</small></div></div>`;
}

function viewToday() {
  const t = today();
  const now = new Date();
  const nowHM = hm(now);
  const cm = calMap();
  const ev = state.agenda.filter((e) => isVisibleEv(e, cm));
  const todayEv = ev.filter((e) => evCovers(e, t)).sort(byTime);
  const nextToday = todayEv.find((e) => e.start_time && e.start_time.slice(0, 5) >= nowHM);
  const later = ev
    .filter((e) => e.date > t)
    .sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b))[0];
  const nxt = nextToday || later;

  // Hero: nächster Termin
  let hero;
  if (nxt) {
    const isToday = nxt.date <= t;
    const st = nxt.start_time?.slice(0, 5);
    let when;
    if (isToday && st) {
      const mins = Number(st.slice(0, 2)) * 60 + Number(st.slice(3)) - (now.getHours() * 60 + now.getMinutes());
      when = `Heute · ${st} Uhr · ${mins < 60 ? `in ${mins} Min.` : `in ${Math.floor(mins / 60)} Std. ${mins % 60 ? `${mins % 60} Min.` : ''}`}`;
    } else when = `${relDay(nxt.date)} · ${st ? `${st} Uhr` : 'ganztägig'}`;
    hero = `<section class="hero"><div class="hero-k">Als Nächstes</div><div class="hero-t">${esc(nxt.title)}</div><div class="hero-s">${esc(when)}</div>
      <div class="hero-b"><button data-a="goday" data-date="${isToday ? t : nxt.date}">Im Kalender ansehen</button></div>${heroObject(isToday ? t : nxt.date)}</section>`;
  } else {
    hero = `<section class="hero"><div class="hero-k">Als Nächstes</div><div class="hero-t">Alles ruhig</div><div class="hero-s">In den nächsten Wochen steht nichts an.</div>
      <div class="hero-b"><button data-a="fabadd" data-k="event">Termin anlegen</button></div>${heroObject(t)}</section>`;
  }

  // To-Dos: überfällig oder heute fällig
  const dueTodos = state.todos
    .filter((x) => !x.done && x.due_date && x.due_date <= t)
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || PRIO_ORDER[a.priority] - PRIO_ORDER[b.priority] || (a.due_time || '99').localeCompare(b.due_time || '99'));

  // Geld
  const cur = monthStart(now);
  const mFrom = iso(cur);
  const mTo = iso(monthEnd(cur));
  const monthAll = [...state.hist.filter((x) => x.date >= mFrom && x.date <= mTo), ...recurringFor(cur)];
  const spent = monthFigures(cur, state.hist.filter((x) => x.date >= mFrom && x.date <= mTo)).fixExp;
  const soon7 = ev.filter((e) => e.date > t && e.date <= addDaysISO(7)).length;
  const overdueN = dueTodos.filter((x) => x.due_date < t).length;
  const prevFix = monthFigures(addMonths(cur, -1), []).fixExp;
  const spentDelta = prevFix > 0 ? `<i class="${spent > prevFix ? 'neg' : 'pos'}">${spent > prevFix ? '+' : '−'}${Math.round((Math.abs(spent - prevFix) / prevFix) * 100)} %</i> ggü. Vormonat` : 'Kein Vergleich';
  const bals = balancesNow();
  const bud = budgetNow();
  const soon = upcomingRecurring(7).slice(0, 3);
  const soonRows = soon
    .map((x) => {
      const d = parseISO(x.date);
      return `<li class="row"><span class="when"><b>${shortDate(x.date)}</b><small>${d.toLocaleDateString('de-DE', { weekday: 'short' })}</small></span>
        <button class="main" data-a="tab" data-tab="finanzen"><span class="title">${esc(x.merchant)}</span><span class="sub">${relDay(x.date)} · ${x.type === 'einnahme' ? 'Einnahme' : 'Abbuchung'}</span></button>
        <span class="amount ${x.type === 'einnahme' ? 'pos' : 'neg'}">${signedEur(x)}</span></li>`;
    })
    .join('');

  const evRows = todayEv
    .map((e) => {
      const st = e.start_time?.slice(0, 5);
      return `<li class="row"><i class="calbar" style="background:${safeColor(cm.get(e.calendar_id)?.color)}"></i><span class="time">${st || 'Ganztag'}</span>
        <button class="main" data-a="goday" data-date="${t}"><span class="title">${esc(e.title)}</span><span class="sub">${esc([cm.get(e.calendar_id)?.name, e.end_time ? `bis ${e.end_time.slice(0, 5)}` : ''].filter(Boolean).join(' · '))}</span></button></li>`;
    })
    .join('');

  return `${head('Heute', dayLabel(t))}
    ${shown('h:hero') ? hero : ''}
    ${shown('h:tiles') ? `<div class="tiles">
      <button class="tile" data-a="goday" data-date="${t}"><b>${todayEv.length}</b><span>Termine heute</span><small class="delta">${soon7 ? `${soon7} in 7 Tagen` : 'Sonst nichts'}</small></button>
      <button class="tile" data-a="goplaner" data-pv="todos"><b>${dueTodos.length}</b><span>Heute fällig</span><small class="delta">${overdueN ? `<i class="neg">${overdueN}</i> überfällig` : 'Alles aktuell'}</small></button>
      <button class="tile" data-a="tab" data-tab="finanzen"><b>${eur.format(spent).replace(/,00(?=\s)/, '')}</b><span>Feste Ausgaben</span><small class="delta">${spentDelta}</small></button>
    </div>` : ''}
    ${shown('h:termine') ? `<section class="card"><h2>Termine heute</h2>${evRows ? `<ul class="list">${evRows}</ul>` : '<p class="empty">Keine Termine heute. Der Tag ist frei.</p>'}</section>` : ''}
    ${shown('h:todos') ? `<section class="card"><h2>Zu erledigen</h2>
      ${dueTodos.length ? `<ul class="list">${dueTodos.slice(0, 5).map(todoRow).join('')}</ul>` : '<p class="empty">Nichts fällig. Alles erledigt.</p>'}
      ${dueTodos.length > 5 ? `<p class="hint" style="margin:8px 0 0">+ ${dueTodos.length - 5} weitere unter „To-Dos“.</p>` : ''}
    </section>` : ''}
    ${shown('h:geld') ? `<section class="card"><h2>Geld</h2>
      ${
        state.accounts.some((a) => a.active)
          ? `<button class="moneytop" data-a="gofin"><span>Frei verfügbar</span><b class="${bud.free < 0 ? 'c-red' : ''}">${eur.format(bud.free)}</b><small>Konten ${eur.format(bud.cash)}${bud.debt ? ` · Schulden −${eur.format(bud.debt)}` : ''} · Übrig nach Fixkosten ${eur.format(bud.left)}</small></button>
             <div class="minicards">${state.accounts
               .filter((a) => a.active)
               .map((a) => `<button class="mini ${brandOf(a).cls}" data-a="gofin" data-id="${a.id}"><span>${esc(a.name)}</span><b>${eur.format(bals.get(a.id).value)}</b></button>`)
               .join('')}</div>`
          : `<div class="stats" style="margin:0"><div class="stat" style="grid-column:1/-1"><span>Feste Ausgaben im ${now.toLocaleDateString('de-DE', { month: 'long' })}</span><b>${eur.format(spent)}</b></div></div>`
      }
      ${soonRows ? `<ul class="list" style="margin-top:10px">${soonRows}</ul>` : ''}
    </section>` : ''}`;
}

// ---------- Kalender ----------
function viewCal() {
  const m = state.calMonth;
  const cm = calMap();
  const colorOf = (e) => safeColor(cm.get(e.calendar_id)?.color);
  const visible = state.events.filter((e) => isVisibleEv(e, cm));
  const switcher = `<div class="seg compact"><button class="${state.calView === 'monat' ? 'on' : ''}" data-a="calview" data-v="monat">Monat</button><button class="${state.calView === 'agenda' ? 'on' : ''}" data-a="calview" data-v="agenda">Agenda</button></div>`;
  const chips = state.calendars
    .map((c) => {
      const off = state.hiddenCals.has(c.id);
      return `<button class="calchip ${off ? 'off' : ''}" data-a="togglecal" data-id="${c.id}" aria-pressed="${!off}"><i style="background:${safeColor(c.color)}"></i>${esc(c.name)}</button>`;
    })
    .join('');
  const addBtn = '<button class="addcal" data-a="addcal" aria-label="Kalender hinzufügen"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>';
  const chipRow = `<div class="subbar">${switcher}${addBtn}</div>${chips ? `<div class="calchips">${chips}</div>` : ''}`;

  if (state.calView === 'agenda') return `${head('Kalender', 'Die nächsten 45 Tage')}${chipRow}${viewAgenda(cm)}`;

  const offset = (m.getDay() + 6) % 7;
  const days = monthEnd(m).getDate();
  // Ein mehrtägiger Termin (z. B. Urlaub) gilt an jedem Tag von "date" bis "end_date".
  const colors = new Map();
  const mStart = iso(m);
  const mEnd = iso(monthEnd(m));
  for (const e of visible) {
    const from = e.date < mStart ? mStart : e.date;
    const to = (e.end_date || e.date) > mEnd ? mEnd : e.end_date || e.date;
    for (let d = parseISO(from); iso(d) <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      colors.set(iso(d), (colors.get(iso(d)) || new Set()).add(colorOf(e)));
    }
  }
  const t = today();
  let cells = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => `<div class="wd">${w}</div>`).join('');
  cells += '<span></span>'.repeat(offset);
  for (let d = 1; d <= days; d++) {
    const date = iso(new Date(m.getFullYear(), m.getMonth(), d));
    const cls = ['day', date === t ? 'today' : '', date === state.selDate ? 'sel' : ''].join(' ');
    const dots = [...(colors.get(date) || [])]
      .slice(0, 3)
      .map((c) => `<i style="background:${c}"></i>`)
      .join('');
    cells += `<button class="${cls}" data-a="selday" data-date="${date}" aria-label="${esc(dayLabel(date))}"><span class="n">${d}</span>${dots ? `<span class="dots">${dots}</span>` : ''}</button>`;
  }

  const sel = state.selDate;
  const sd = parseISO(sel);
  const list = visible.filter((e) => evCovers(e, sel)).sort(byTime);
  const dayCard = `<section class="card dayCard" id="dayDetail">
    <div class="dayhead"><div class="bigday">${sd.getDate()}</div>
      <div><div class="dname">${sd.toLocaleDateString('de-DE', { weekday: 'long' })}</div>
      <div class="dsub">${sd.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })} · ${relDay(sel)}${list.length ? ` · ${list.length} Termin${list.length > 1 ? 'e' : ''}` : ''}</div></div>
      <button class="btn small primary" data-a="addevent">+ Termin</button></div>
    ${list.length ? `<ul class="evlist">${list.map((e) => evHtml(e, sel, cm)).join('')}</ul>` : '<p class="empty">Keine Termine. Der Tag ist frei.</p>'}
  </section>`;

  return `${head('Kalender')}${chipRow}
    <div class="calsplit"><div class="calmain">
    <div class="calhead mhead"><div><div class="mname">${m.toLocaleDateString('de-DE', { month: 'long' })}</div><div class="myear">${m.getFullYear()}</div></div>
      <div class="calctl"><button class="iconbtn" data-a="calprev" aria-label="Vorheriger Monat">‹</button><button class="pill" data-a="caltoday">Heute</button><button class="iconbtn" data-a="calnext" aria-label="Nächster Monat">›</button></div></div>
    <section class="card calcard"><div class="cal">${cells}</div></section>
    </div>${dayCard}</div>`;
}

// Agenda: Termine der nächsten 45 Tage, nach Tag gruppiert.
function viewAgenda(cm) {
  const t = today();
  const groups = new Map();
  for (const e of state.agenda.filter((x) => isVisibleEv(x, cm)).sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b))) {
    const day = e.date < t ? t : e.date;
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(e);
  }
  if (!groups.size) return '<section class="card empty-card"><b>Nichts geplant</b><p>In den nächsten 45 Tagen stehen keine Termine an.</p></section>';
  return `<div class="agenda">${[...groups.entries()]
    .map(
      ([day, evs]) => `<div class="agenda-day">${relDay(day)} <small>${dayLabel(day)}</small></div><ul class="evlist">${evs.map((e) => evHtml(e, day, cm)).join('')}</ul>`,
    )
    .join('')}</div>`;
}

// ---------- Planer (Kalender + To-Dos zusammen) ----------
function viewPlaner() {
  const pv = state.planerView;
  const seg = `<div class="seg"><button class="${pv === 'kalender' ? 'on' : ''}" data-a="planerview" data-v="kalender">Kalender</button><button class="${pv === 'todos' ? 'on' : ''}" data-a="planerview" data-v="todos">To-Dos</button></div>`;
  const inner = pv === 'todos' ? viewTodos() : viewCal();
  // Planer-Seg direkt nach dem öffnenden </header> einfügen
  const cut = inner.indexOf('</header>');
  if (cut === -1) return seg + inner;
  return inner.slice(0, cut + 9) + seg + inner.slice(cut + 9);
}

// ---------- To-Dos ----------
function viewTodos() {
  const t = today();
  const tom = addDaysISO(1);
  const week = addDaysISO(6);
  if (state.listFilter !== 'alle' && state.listFilter !== 'none' && !state.todoLists.some((l) => l.id === state.listFilter)) state.listFilter = 'alle';
  const inList = (x) => state.listFilter === 'alle' || (state.listFilter === 'none' ? !listOf(x) : x.list_id === state.listFilter);
  const filt = (x) => (state.prioFilter === 'alle' || x.priority === state.prioFilter) && inList(x);
  const openAll = state.todos.filter((x) => !x.done);
  const doneAll = state.todos.filter((x) => x.done);
  const sorter = (a, b) =>
    (a.due_date || '9999').localeCompare(b.due_date || '9999') ||
    PRIO_ORDER[a.priority] - PRIO_ORDER[b.priority] ||
    (a.due_time || '99:99').localeCompare(b.due_time || '99:99') ||
    (a.created_at || '').localeCompare(b.created_at || '');
  const gkey = (x) => (!x.due_date ? 'none' : x.due_date < t ? 'overdue' : x.due_date === t ? 'today' : x.due_date === tom ? 'tomorrow' : x.due_date <= week ? 'week' : 'later');
  const GROUPS = [
    ['overdue', 'Überfällig'],
    ['today', 'Heute'],
    ['tomorrow', 'Morgen'],
    ['week', 'Diese Woche'],
    ['later', 'Später'],
    ['none', 'Ohne Datum'],
  ];
  const open = openAll.filter(filt).sort(sorter);
  const sections = GROUPS.map(([k, label]) => {
    const items = open.filter((x) => gkey(x) === k);
    if (!items.length) return '';
    return `<div class="grp ${k === 'overdue' ? 'overdue' : ''}"><span>${label}</span><span class="gcount">${items.length}</span></div>
      <section class="card"><ul class="list">${items.map(todoRow).join('')}</ul></section>`;
  }).join('');

  const done = doneAll.filter(filt).sort((a, b) => (b.due_date || '').localeCompare(a.due_date || '') || (b.created_at || '').localeCompare(a.created_at || ''));
  const bumped = state.justToggled && doneAll.some((x) => x.id === state.justToggled);
  const doneCard = doneAll.length
    ? `<section class="card donecard"><button class="donehead" data-a="toggledone" aria-expanded="${state.showDone}"><span>Erledigt</span><span class="count ${bumped ? 'bump' : ''}">${doneAll.length}</span><span class="chev ${state.showDone ? 'open' : ''}">›</span></button>
        <div class="donebody ${state.showDone ? 'open' : ''}"><div>${done.length ? `<ul class="list">${done.map(todoRow).join('')}</ul>` : '<p class="empty">Keine erledigten To-Dos mit diesem Filter.</p>'}
        <button class="btn small danger clear" data-a="cleardone">Erledigte löschen</button></div></div></section>`
    : '';

  const total = state.todos.length;
  const ratio = total ? doneAll.length / total : 0;
  const ring = `<div class="ring" title="${doneAll.length} von ${total} erledigt"><svg viewBox="0 0 46 46"><circle class="bg" cx="23" cy="23" r="20"/><circle class="fg" cx="23" cy="23" r="20" style="stroke-dashoffset:${(125.7 * (1 - ratio)).toFixed(1)}"/></svg><b>${Math.round(ratio * 100)}%</b></div>`;
  const opt = (v, l) => `<option value="${v}" ${state.prioFilter === v ? 'selected' : ''}>${l}</option>`;
  const empty = !open.length
    ? `<section class="card empty-card"><b>${openAll.length ? 'Nichts mit diesem Filter' : 'Alles erledigt'}</b><p>${openAll.length ? 'Wähle oben eine andere Liste oder Priorität.' : 'Du hast keine offenen To-Dos.'}</p></section>`
    : '';

  const cnt = (id) => openAll.filter((x) => (id === 'alle' ? true : id === 'none' ? !listOf(x) : x.list_id === id)).length;
  const chip = (id, label, color) => `<button class="calchip ${state.listFilter === id ? 'sel' : ''}" data-a="todolist" data-id="${id}" aria-pressed="${state.listFilter === id}">${color ? `<i style="background:${safeColor(color)}"></i>` : ''}${esc(label)} <small>${cnt(id)}</small></button>`;
  const listChips = `<div class="calchips">${chip('alle', 'Alle')}${state.todoLists.map((l) => chip(l.id, l.name, l.color)).join('')}${state.todoLists.length && openAll.some((x) => !listOf(x)) ? chip('none', 'Ohne Liste') : ''}<button class="calchip add" data-a="addlist">+ Liste</button></div>`;
  const curList = state.todoLists.find((l) => l.id === state.listFilter);
  const listBar = curList ? `<div class="listbar"><span><i style="background:${safeColor(curList.color)}"></i>${esc(curList.name)}</span><button class="linkbtn" data-a="editlist" data-id="${curList.id}">Liste bearbeiten</button></div>` : '';

  return `${head('To-Dos', `${openAll.length} offen · ${doneAll.length} erledigt`, total ? ring : '')}
    ${listChips}${listBar}
    <div class="toolbar"><label>Priorität <select data-c="priofilter">${opt('alle', 'Alle')}${opt('hoch', 'Hoch')}${opt('mittel', 'Mittel')}${opt('niedrig', 'Niedrig')}</select></label></div>
    ${sections || empty}${doneCard}`;
}

const INTERVALS = { 1: 'monatlich', 3: 'vierteljährlich', 12: 'jährlich' };
// Fremdwährungen: "Kurs" = wie viele Einheiten der Währung 1 € entsprechen (Kartenabrechnung, nicht Marktkurs).
const CURRENCY_NAMES = { HUF: 'Forint', USD: 'US-Dollar', GBP: 'Pfund', CHF: 'Franken', PLN: 'Zloty', CZK: 'Krone', TRY: 'Lira', SEK: 'Schwedische Krone', NOK: 'Norwegische Krone', DKK: 'Dänische Krone', JPY: 'Yen', RON: 'Leu' };
const CURRENCY_CODES = Object.keys(CURRENCY_NAMES);
const nfx = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
// Fremdbeträge wie 19.550 (Tausenderpunkt) oder 19.550,50 oder 40100 lesen.
function parseForeign(str) {
  const t = String(str ?? '').replace(/[\s']/g, '');
  if (!t) return null;
  const clean = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}
const fxLabel = (x) => (x.currency && x.currency !== 'EUR' && Number(x.foreign_amount) ? `${nfx.format(Number(x.foreign_amount))} ${x.currency}` : '');
function currencyOptions(current) {
  const codes = [...new Set([...CURRENCY_CODES, ...Object.keys(state.rates), current].filter((c) => c && c !== 'EUR'))];
  return [['EUR', 'EUR (Euro)'], ...codes.map((c) => [c, CURRENCY_NAMES[c] ? `${c} (${CURRENCY_NAMES[c]})` : c])];
}
const KINDS = { giro: 'Girokonto', kredit: 'Kreditkarte', anlage: 'Anlage / Depot', sonstig: 'Sonstiges' };
const fullDate = (s) => parseISO(s).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const num0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const accName = (id) => state.accounts.find((a) => a.id === id)?.name;
const sumOf = (list, type) => list.filter((x) => x.type === type).reduce((s, x) => s + Number(x.amount), 0);
const signedEur = (x) => `${x.type === 'einnahme' ? '+' : '−'}${eur.format(Number(x.amount))}`;
const FIN_VIEWS = [
  ['uebersicht', 'Übersicht'],
  ['planung', 'Planung'],
  ['kategorien', 'Kategorien'],
  ['rueckblick', 'Rückblick'],
];
const finViews = () => FIN_VIEWS.filter(([id]) => id === 'uebersicht' || shown(`fv:${id}`));

function finHead() {
  const seg = finViews().map(
    ([id, label]) => `<button class="${state.finView === id ? 'on' : ''}" data-a="finview" data-v="${id}" aria-pressed="${state.finView === id}">${label}</button>`,
  ).join('');
  return `${head('Finanzen')}<div class="seg" role="group" aria-label="Ansicht">${seg}</div>`;
}

function finMonthNav() {
  return `<div class="monthnav">
      <button class="iconbtn" data-a="finprev" aria-label="Vorheriger Monat">‹</button>
      <button class="linkbtn" data-a="fintoday"><strong>${monthLabel(state.finMonth)}</strong></button>
      <button class="iconbtn" data-a="finnext" aria-label="Nächster Monat">›</button>
    </div>`;
}

// Monatszahlen: Ausgaben sind nur die festen (Abos, Miete ...), Einnahmen die festen plus einmalige Extra-Einnahmen.
// Eine einmalige Einnahme mit gleichem Betrag wie ein fester Posten zählt nicht doppelt (z. B. Gehalt aus dem Bankimport).
// Einnahmen in dieser Kategorie zählen bei "Übrig nach Fixkosten" und im Monatssaldo nicht mit (z. B. einmalige Zuwendungen).
const NO_PLAN = 'Nicht in „Übrig“ einrechnen';
function monthFigures(month, txList) {
  // Einnahmen zählen nur auf Konten, die keine Kreditkarte sind (auf der Karte sind Eingänge Rückzahlungen).
  const onCard = (x) => state.accounts.find((a) => a.id === x.account_id)?.kind === 'kredit';
  const all = recurringFor(month);
  const fixedInc = all.filter((x) => x.type === 'einnahme' && x.category !== NO_PLAN && !onCard(x));
  const fixInc = fixedInc.reduce((s, x) => s + Number(x.amount), 0);
  const fixExp = sumOf(all, 'ausgabe');
  const amts = fixedInc.map((x) => Number(x.amount));
  const extraList = txList.filter((x) => x.type === 'einnahme' && x.category !== NO_PLAN && !onCard(x) && !amts.includes(Number(x.amount)));
  const extra = extraList.reduce((s, x) => s + Number(x.amount), 0);
  return { fixInc, fixExp, extra, income: fixInc + extra, saldo: fixInc + extra - fixExp, all, fixedInc, extraList };
}

// ---------- Konten als Karten, Budget, Schulden ----------
const DEBT_KINDS = { klarna: 'Klarna / Später bezahlen', rate: 'Ratenzahlung', privat: 'Privat geliehen', sonstig: 'Sonstiges' };

// Marken-Optik pro Konto, erkannt am Namen. Eigene Wortmarken in den Markenfarben, keine Original-Logos.
function brandOf(a) {
  const n = a.name || '';
  if (/trade\s*republic/i.test(n)) return { cls: 'b-tr', logo: '<span class="logo"><i class="lg-sq">TR</i><span>Trade Republic</span></span>' };
  if (/adv[a-z]*nzia/i.test(n)) return { cls: 'b-adv', logo: '<span class="logo"><b class="lg-adv">advanzia</b><em>GOLD</em></span>' };
  if (/\bing\b/i.test(n)) return { cls: 'b-ing', logo: '<span class="logo"><i class="lg-pill">ING</i></span>' };
  if (/haspa|hamburger sparkasse/i.test(n)) return { cls: 'b-haspa', logo: '<span class="logo"><i class="lg-pill">Haspa</i></span>' };
  return { cls: 'b-def', logo: `<span class="logo"><i class="lg-sq">${esc((n.trim()[0] || '?').toUpperCase())}</i><span>${esc(n)}</span></span>` };
}

// Depot: Wert der Positionen in Euro. Kurse in US-Dollar werden mit dem Kurs EUR/USD umgerechnet.
function fxRate() {
  return Number(state.quotes['EURUSD=X']?.price) || 0;
}
function toEur(price, q) {
  const p = Number(price);
  if (!q || !Number.isFinite(p)) return null;
  if (q.currency === 'EUR') return p;
  if (q.currency === 'USD') return fxRate() ? p / fxRate() : null;
  return null;
}
function depotFigures(accId) {
  let value = 0;
  let cost = 0;
  let day = 0;
  let quoted = 0;
  const list = state.positions.filter((x) => x.account_id === accId);
  const rows = list.map((x) => {
    const q = state.quotes[x.symbol];
    const price = toEur(q?.price, q);
    const prev = toEur(q?.prev_close, q);
    const shares = Number(x.shares);
    const buy = Number(x.buy_price);
    const c = shares * buy;
    const v = price === null ? c : shares * price;
    const d = price !== null && prev !== null ? shares * (price - prev) : 0;
    if (price !== null) quoted += 1;
    value += v;
    cost += c;
    day += d;
    return { ...x, q, price, shares, buy, cost: c, value: v, gain: v - c, pct: c ? ((v - c) / c) * 100 : 0, day: d };
  });
  const times = rows.map((r) => Date.parse(r.q?.quoted_at || '') || 0).filter(Boolean);
  return { rows, value, cost, gain: value - cost, pct: cost ? ((value - cost) / cost) * 100 : 0, day, quoted, at: times.length ? Math.max(...times) : 0 };
}
const depotEur = (v) => (v > 0.004 ? '+' : v < -0.004 ? '−' : '') + eur.format(Math.abs(v));
const depotPct = (v) => (v > 0.04 ? '+' : v < -0.04 ? '−' : '') + Math.abs(v).toFixed(1).replace('.', ',') + ' %';
const depotCls = (v) => (v > 0.004 ? 'c-green' : v < -0.004 ? 'c-red' : '');

// Kreditkarte mit Limit: groß der noch verfügbare Betrag, darunter Balken und genutzter Anteil.
function cardBalance(a, b) {
  if (a.kind === 'anlage') {
    const d = depotFigures(a.id);
    if (d.rows.length) return `<span class="acard-bal"><small>Gesamt</small>${eur.format(b.value + d.value)}</span><span class="limit-t">Bargeld ${eur.format(b.value)} · Depot ${eur.format(d.value)} (${depotPct(d.pct)})</span>`;
  }
  const limit = Number(a.credit_limit) || 0;
  if (a.kind !== 'kredit' || !limit) return `<span class="acard-bal">${eur.format(b.value)}</span>`;
  const used = Math.max(0, -b.value);
  const credit = Math.max(0, b.value);
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return `<span class="acard-bal"><small>Verfügbar</small>${eur.format(limit - used + credit)}</span>
    <span class="limit"><i style="width:${pct}%"></i></span>
    <span class="limit-t">${credit > 0 ? `Guthaben ${eur.format(credit)} · Limit ${eur.format(limit)}` : `Genutzt ${eur.format(used)} von ${eur.format(limit)}`}</span>`;
}

function accountCard(a, b) {
  const br = brandOf(a);
  const age = a.balance_date ? dayDiff(a.balance_date, today()) : null;
  const stale = age === null || age > 7;
  return `<button class="acard ${br.cls}" data-a="accopen" data-id="${a.id}" aria-label="${esc(a.name)} öffnen">
    <span class="acard-top">${br.logo}<span class="acard-kind">${KINDS[a.kind] || ''}</span></span>
    ${cardBalance(a, b)}
    <span class="acard-foot"><span>${esc(a.name)}</span>${stale ? '<span class="acard-warn">Stand prüfen</span>' : ''}</span></button>`;
}

function accountsRow() {
  const balances = balancesNow();
  const act = state.accounts.filter((a) => a.active);
  const idle = state.accounts.filter((a) => !a.active);
  const cards = act.map((a) => accountCard(a, balances.get(a.id))).join('');
  const idleRows = idle
    .map((a) => `<li class="row"><button class="main" data-a="editacc" data-id="${a.id}"><span class="title">${esc(a.name)}</span><span class="sub">${KINDS[a.kind] || ''} · nicht genutzt</span></button><span class="amount">${eur.format(balances.get(a.id).value)}</span></li>`)
    .join('');
  return `<div class="acards">${cards}<button class="acard add" data-a="addacc"><span class="plus">+</span><span>Konto hinzufügen</span></button></div>
    ${idle.length ? `<details class="idle"><summary>Nicht genutzte Konten (${idle.length})</summary><ul class="list">${idleRows}</ul></details>` : ''}`;
}

// Budget: "Frei verfügbar" ist das noch freie Kreditlimit der Kreditkarte (Advanzia), mit der du bezahlst.
// Die Kacheln zeigen alle Konten zusammen, die offenen Schulden, die Fixkosten des Monats und was nach Fixkosten und Einnahmen übrig bleibt.
// Die Zahlen des laufenden Monats, wie sie die Kacheln und ihre Detailansicht zeigen.
function curFigures() {
  const cur = monthStart(new Date());
  return monthFigures(cur, state.hist.filter((x) => x.date >= iso(cur) && x.date <= iso(monthEnd(cur))));
}

function budgetNow() {
  const bals = balancesNow();
  const act = state.accounts.filter((a) => a.active);
  // Konten gesamt: alle genutzten (aktiven) Konten, im Plus oder Minus.
  const cash = act.reduce((s, a) => s + bals.get(a.id).value + (a.kind === 'anlage' ? depotFigures(a.id).value : 0), 0);
  const cards = act.filter((a) => a.kind === 'kredit');
  const free = cards.reduce((s, a) => s + (Number(a.credit_limit) || 0) + bals.get(a.id).value, 0);
  const openDebts = state.debts.filter((d) => !d.paid);
  const debt = openDebts.reduce((s, d) => s + Number(d.amount), 0);
  const fig = curFigures();
  return { cash, free, cardName: cards[0]?.name || '', hasLimit: cards.some((a) => Number(a.credit_limit) > 0), debt, debtCount: openDebts.length, fixExp: fig.fixExp, left: fig.saldo };
}

function budgetHero() {
  const b = budgetNow();
  if (!state.accounts.some((a) => a.active)) {
    return `<section class="budget"><div class="hero-k">Frei verfügbar</div><div class="budget-n">–</div><div class="hero-s">Lege dein erstes Konto an, dann rechnet die App dein Budget aus.</div></section>`;
  }
  const chip = (id, label, v, sign) => `<button data-a="fintile" data-v="${id}" aria-haspopup="dialog"><span>${label}</span><b>${sign}${eur0.format(Math.abs(v))}</b></button>`;
  return `<section class="budget"><div class="hero-k">Frei verfügbar</div>
    <div class="budget-n">${eur.format(b.free)}</div>
    <div class="budget-sub">${b.hasLimit ? `Noch freies Limit · ${esc(b.cardName)}` : 'Lege bei deiner Kreditkarte ein Kreditlimit fest'}</div>
    <div class="budget-chips two">
      ${chip('konten', 'Konten gesamt', b.cash, b.cash < 0 ? '−' : '+')}
      ${chip('schulden', `Schulden${b.debtCount ? ` (${b.debtCount})` : ''}`, b.debt, '−')}
      ${chip('fix', 'Fixkosten im Monat', b.fixExp, '−')}
      ${chip('uebrig', 'Übrig nach Fixkosten', b.left, b.left < 0 ? '−' : '+')}
    </div></section>`;
}

// Antippen einer Kachel öffnet ein Blatt mit der Aufschlüsselung. Die Seite darunter bleibt, wie sie ist.
function finTile(id) {
  const money = (v) => `${v < 0 ? '−' : '+'}${eur.format(Math.abs(v))}`;
  const row = (title, sub, v) => `<li class="row"><div class="main"><span class="title">${esc(title)}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</div><span class="amount ${v > 0 ? 'pos' : ''}">${money(v)}</span></li>`;
  const list = (rows, empty) => (rows.length ? `<ul class="list">${rows.join('')}</ul>` : `<p class="hint">${empty}</p>`);
  const total = (label, v) => `<p class="sumline"><span>${label}</span><b>${money(v)}</b></p>`;
  const bySize = (a, b) => Number(b.amount) - Number(a.amount);
  const item = (x, sign) => row(x.merchant || x.note || x.category || 'Ohne Namen', [x.category, shortDate(x.date), accName(x.account_id)].filter(Boolean).join(' · '), sign * Number(x.amount));
  const fig = curFigures();
  const fixed = fig.all.filter((x) => x.type === 'ausgabe').sort(bySize);
  const month = monthLabel(monthStart(new Date()));
  let title;
  let html;
  if (id === 'konten') {
    const bals = balancesNow();
    const act = state.accounts.filter((a) => a.active);
    title = 'Konten gesamt';
    html = list(act.map((a) => row(a.name, KINDS[a.kind], bals.get(a.id).value)), 'Noch keine Konten.') + total('Zusammen', budgetNow().cash);
  } else if (id === 'schulden') {
    const open = state.debts.filter((d) => !d.paid).sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
    title = 'Schulden';
    html = list(open.map((d) => row(d.name, [DEBT_KINDS[d.kind], d.due_date ? `fällig am ${fullDate(d.due_date)}` : 'ohne Fälligkeit', d.note].filter(Boolean).join(' · '), -Number(d.amount))), 'Nichts offen.')
      + total('Offen gesamt', -budgetNow().debt);
  } else if (id === 'fix') {
    title = `Fixkosten ${month}`;
    html = list(fixed.map((x) => item(x, -1)), 'Keine festen Ausgaben in diesem Monat.') + total('Zusammen', -fig.fixExp);
  } else {
    title = `Übrig nach Fixkosten ${month}`;
    const income = [...fig.fixedInc, ...fig.extraList].sort(bySize);
    html = `<h4 class="sheet-h">Einnahmen</h4>${list(income.map((x) => item(x, 1)), 'Keine Einnahmen in diesem Monat.')}${total('Einnahmen gesamt', fig.income)}
      <h4 class="sheet-h">Fixkosten</h4>${list(fixed.map((x) => item(x, -1)), 'Keine festen Ausgaben in diesem Monat.')}${total('Fixkosten gesamt', -fig.fixExp)}
      <p class="sumline"><span><b>Übrig</b></span><b>${money(fig.saldo)}</b></p>`;
  }
  openInfo(title, html);
}

function debtsCard() {
  const t = today();
  const open = state.debts.filter((d) => !d.paid).sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') || a.name.localeCompare(b.name));
  const paid = state.debts.filter((d) => d.paid).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  const row = (d) => {
    const over = !d.paid && d.due_date && d.due_date < t;
    const due = d.due_date ? `${over ? 'überfällig seit' : 'fällig am'} ${fullDate(d.due_date)}` : 'ohne Fälligkeit';
    const sub = [DEBT_KINDS[d.kind], due, d.note].filter(Boolean).join(' · ');
    return `<li class="row debt ${d.paid ? 'done' : ''}"><button class="check ${d.paid ? 'on' : ''}" data-a="paydebt" data-id="${d.id}" aria-label="${d.paid ? 'Wieder als offen markieren' : 'Als bezahlt markieren'}"><svg viewBox="0 0 24 24"><path d="M6.5 12.5l3.8 3.8 7.2-8"/></svg></button>
      <button class="main" data-a="editdebt" data-id="${d.id}"><span class="title">${esc(d.name)}</span><span class="sub ${over ? 'overdue' : ''}">${esc(sub)}</span></button>
      <span class="amount">${eur.format(Number(d.amount))}</span></li>`;
  };
  const total = open.reduce((s, d) => s + Number(d.amount), 0);
  return `<section class="card"><h2>Schulden &amp; offene Zahlungen</h2>
    ${open.length ? `<ul class="list">${open.map(row).join('')}</ul><p class="sumline"><span>Offen gesamt: <b>${eur.format(total)}</b></span><span>${open.length} Posten</span></p>` : '<p class="hint" style="margin:0">Nichts offen. Trage hier Klarna-Käufe, Raten oder Geliehenes ein, damit sie dein Budget mindern.</p>'}
    ${paid.length ? `<details class="idle"><summary>Bezahlt (${paid.length})</summary><ul class="list">${paid.map(row).join('')}</ul></details>` : ''}
    <button class="btn block" data-a="adddebt" style="margin-top:10px">Schuld eintragen</button></section>`;
}

function debtForm(d) {
  openSheet({
    title: d ? 'Eintrag bearbeiten' : 'Neue Schuld',
    text: 'Zum Beispiel ein Klarna-Kauf, eine Rate oder Geld, das du jemandem schuldest. Offene Posten werden von deinem freien Budget abgezogen.',
    fields: [
      { name: 'name', label: 'Wofür / an wen', required: true, value: d?.name, placeholder: 'z. B. Klarna – Zalando' },
      [
        { name: 'amount', label: 'Offener Betrag (€)', required: true, inputmode: 'decimal', placeholder: '0,00', value: d ? String(d.amount).replace('.', ',') : '' },
        { name: 'kind', label: 'Art', type: 'select', value: d?.kind || 'klarna', options: Object.entries(DEBT_KINDS) },
      ],
      { name: 'due_date', label: 'Fällig am (optional)', type: 'date', value: d?.due_date },
      { name: 'note', label: 'Notiz (optional)', value: d?.note },
    ],
    onSave: (v) => {
      const amount = parseAmount(v.amount);
      if (amount === null || amount < 0) {
        toast('Bitte einen gültigen Betrag eingeben.');
        return false;
      }
      const row = { name: v.name, kind: v.kind, amount, due_date: v.due_date, note: v.note };
      return run(() => (d ? db.update('debts', d.id, row) : db.insert('debts', row)), 'Gespeichert');
    },
    onDelete: d && (() => run(() => db.remove('debts', d.id), 'Gelöscht')),
  });
}

// Detailansicht eines Kontos: alle Buchungen des Monats, neueste oben, nach Tagen gruppiert.
const modeSeg = () => `<div class="seg" role="group" aria-label="Ansicht">${[['konto', 'Konto'], ['depot', 'Depot']].map(([id, l]) => `<button class="${state.accMode === id ? 'on' : ''}" data-a="accmode" data-v="${id}" aria-pressed="${state.accMode === id}">${l}</button>`).join('')}</div>`;

function viewDepot(a) {
  const b = balancesNow().get(a.id);
  const br = brandOf(a);
  const d = depotFigures(a.id);
  const at = d.at ? new Date(d.at) : null;
  const when = at ? `Kurs vom ${at.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} ${at.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : 'Noch keine Kurse';
  const row = (r) => `<li class="row pos"><button class="main" data-a="editpos" data-id="${r.id}"><span class="title">${esc(r.name)}</span>
      <span class="sub">${String(r.shares).replace('.', ',')} Stk · Einstand ${eur.format(r.buy)} · ${r.price === null ? 'Kurs fehlt' : `Kurs ${eur.format(r.price)}`}</span></button>
      <span class="amount posv"><b>${eur.format(r.value)}</b><small class="${depotCls(r.gain)}">${depotEur(r.gain)} · ${depotPct(r.pct)}</small></span></li>`;
  return `<div class="backrow"><button class="linkbtn" data-a="accback">‹ Alle Konten</button><button class="linkbtn" data-a="editacc" data-id="${a.id}">Bearbeiten</button></div>
    <section class="acard big ${br.cls}" aria-label="${esc(a.name)}">
      <span class="acard-top">${br.logo}<span class="acard-kind">${KINDS[a.kind] || ''}</span></span>
      <span class="acard-bal"><small>Depot</small>${eur.format(d.value)}</span>
      <span class="limit-t">${d.rows.length ? `${depotEur(d.gain)} (${depotPct(d.pct)}) seit Kauf` : 'Noch keine Aktien im Depot'}</span>
      <span class="acard-foot"><span>${esc(a.name)}</span><span>${esc(when)}</span></span></section>
    ${modeSeg(a)}
    <div class="stats"><div class="stat"><span>Gewinn / Verlust</span><b class="${depotCls(d.gain)}">${depotEur(d.gain)}</b><small class="${depotCls(d.gain)}">${depotPct(d.pct)}</small></div><div class="stat"><span>Heute</span><b class="${depotCls(d.day)}">${d.quoted ? depotEur(d.day) : '–'}</b></div></div>
    <section class="card">${d.rows.length ? `<ul class="list">${d.rows.map(row).join('')}</ul><p class="sumline"><span>Investiert ${eur.format(d.cost)}</span><b>${eur.format(d.value)}</b></p>` : '<p class="empty">Noch keine Aktien im Depot</p>'}
      <p class="hint" style="margin:10px 0 0">Kurse werden jede Minute geholt, solange die Börsen offen sind, und können von deiner Bank-App abweichen.</p>
      <button class="btn block" data-a="addpos" data-id="${a.id}" style="margin-top:10px">Aktie hinzufügen</button></section>`;
}

function ratesForm() {
  const codes = [...new Set([...CURRENCY_CODES, ...Object.keys(state.rates)])];
  const fields = [];
  for (let i = 0; i < codes.length; i += 2) {
    fields.push(codes.slice(i, i + 2).map((c) => ({ name: c, label: `1 € = … ${c}${CURRENCY_NAMES[c] ? ` (${CURRENCY_NAMES[c]})` : ''}`, inputmode: 'decimal', value: state.rates[c] ? String(state.rates[c]).replace('.', ',') : '' })));
  }
  openSheet({
    title: 'Wechselkurse',
    text: 'Wie viele Einheiten der Währung entsprechen 1 €? Leer lassen, wenn du die Währung nicht brauchst.',
    fields,
    onSave: (v) => {
      const rates = {};
      for (const [c, val] of Object.entries(v)) {
        if (val === null || val === undefined || val === '') continue;
        const n = Number(String(val).replace(',', '.'));
        if (!(n > 0)) {
          toast(`Der Kurs für ${c} ist keine gültige Zahl.`);
          return false;
        }
        rates[c] = n;
      }
      return run(() => db.saveSettings({ currency_rates: rates }), 'Kurse gespeichert');
    },
  });
}

function positionForm(pos, accId) {
  const num = (v) => {
    const n = Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : null;
  };
  openSheet({
    title: pos ? 'Aktie bearbeiten' : 'Aktie hinzufügen',
    text: 'Kurs-Kürzel wie bei Yahoo Finance, zum Beispiel MBG.DE (Mercedes-Benz, Xetra) oder ANT (Anthropic, Nasdaq).',
    fields: [
      { name: 'name', label: 'Name', required: true, value: pos?.name, placeholder: 'Mercedes-Benz Group' },
      { name: 'symbol', label: 'Kurs-Kürzel', required: true, value: pos?.symbol, placeholder: 'MBG.DE' },
      [
        { name: 'shares', label: 'Anteile', required: true, inputmode: 'decimal', value: pos ? String(pos.shares).replace('.', ',') : '', placeholder: '2,613354' },
        { name: 'buy_price', label: 'Einstandskurs (€)', required: true, inputmode: 'decimal', value: pos ? String(pos.buy_price).replace('.', ',') : '', placeholder: '38,65' },
      ],
    ],
    onSave: (v) => {
      const shares = num(v.shares);
      const buy = num(v.buy_price);
      if (!(shares > 0) || !(buy > 0)) {
        toast('Bitte Anteile und Einstandskurs als Zahl eintragen');
        return false;
      }
      const row = { name: v.name, symbol: v.symbol.trim().toUpperCase(), shares, buy_price: buy };
      return run(() => (pos ? db.update('positions', pos.id, row) : db.insert('positions', { ...row, account_id: accId })), 'Gespeichert');
    },
    onDelete: pos && (() => run(() => db.remove('positions', pos.id), 'Gelöscht')),
  });
}

// Kurse im geöffneten Depot alle 30 Sekunden neu laden.
let quoteTimer = null;
function syncQuoteTimer() {
  const on = state.tab === 'finanzen' && state.accDetail && state.accMode === 'depot' && state.accounts.find((x) => x.id === state.accDetail)?.kind === 'anlage';
  if (on && !quoteTimer) {
    quoteTimer = setInterval(async () => {
      if (document.hidden || $sheet.open) return;
      await loadQuotes();
      render();
    }, 30000);
  } else if (!on && quoteTimer) {
    clearInterval(quoteTimer);
    quoteTimer = null;
  }
}

function viewAccountDetail() {
  const a = state.accounts.find((x) => x.id === state.accDetail);
  if (!a) {
    state.accDetail = null;
    return viewFinOverview();
  }
  if (a.kind === 'anlage' && state.accMode === 'depot') return viewDepot(a);
  const b = balancesNow().get(a.id);
  const br = brandOf(a);
  const t = today();
  const month = [...state.tx, ...recurringFor(state.finMonth)].filter((x) => x.account_id === a.id || x.to_account_id === a.id);
  // Richtung nach Art der Buchung, nicht nach dem Betrag: Auch eine Buchung über 0 € gehört zu Einnahmen oder Ausgaben.
  const dir = (x) => (x.type === 'umbuchung' ? (x.to_account_id === a.id ? 1 : -1) : x.type === 'einnahme' ? 1 : -1);
  const net = (x) => dir(x) * Number(x.amount);
  // Eingänge und Ausgänge seit dem eingetragenen Stand: genau die Buchungen, die den Kontostand seitdem verändert haben
  // (gleiche Regel wie bei der Berechnung des Kontostands). So passen die Kacheln zu "Genutzt" und "Verfügbar".
  const since = a.balance_date || '';
  const setAt = Date.parse(a.balance_set_at || a.created_at || '') || 0;
  const mine = (x) => x.account_id === a.id || x.to_account_id === a.id;
  const counted = state.accTx.filter((x) => mine(x) && x.date <= t && (x.date > since || (x.date === since && Date.parse(x.created_at) > setAt)));
  if (since) {
    for (let m = monthStart(parseISO(since)); m <= monthStart(new Date()); m = addMonths(m, 1)) {
      for (const x of recurringFor(m)) if (mine(x) && x.date > since && x.date <= t) counted.push(x);
    }
  }
  const inc = counted.filter((x) => dir(x) > 0).reduce((s, x) => s + net(x), 0);
  const out = counted.filter((x) => dir(x) < 0).reduce((s, x) => s - net(x), 0);
  const sinceLabel = since ? `seit ${shortDate(since)}` : 'seit Stand';
  const seg = state.accSeg;
  const shown = month
    .filter((x) => seg === 'alle' || (seg === 'ein' ? dir(x) > 0 : dir(x) < 0))
    // Neueste Buchung oben, Monatsanfang unten (alle Konten gleich).
    .sort((p, q) => q.date.localeCompare(p.date) || (q.created_at || '').localeCompare(p.created_at || ''));
  const row = (x) => {
    const v = net(x);
    const up = dir(x) > 0;
    const transfer = x.type === 'umbuchung';
    const title = transfer ? x.merchant || 'Umbuchung' : x.merchant || x.note || x.category || (x.type === 'einnahme' ? 'Einnahme' : 'Ausgabe');
    const sub = [
      transfer ? `${accName(x.account_id) || '?'} → ${accName(x.to_account_id) || '?'}` : x.category || (x.type === 'ausgabe' && !x.recurringId ? 'Kategorie wählen' : ''),
      fxLabel(x),
      x.source === 'apple_pay' ? 'Apple Pay' : '',
      x.recurringId ? (x.date > t ? 'geplant' : 'fest') : '',
      x.overridden ? 'nur dieser Monat angepasst' : '',
      Array.isArray(x.attachments) && x.attachments.length ? 'Beleg' : '',
      !x.recurringId && Number(x.amount) === 0 ? 'Betrag fehlt, antippen' : '',
    ].filter(Boolean).join(' · ');
    const target = x.recurringId ? `data-a="recmonth" data-id="${x.recurringId}" data-month="${x.date.slice(0, 7)}"` : `data-a="edittx" data-id="${x.id}"`;
    return `<li class="row"><span class="dot ${up ? 'in' : 'out'}">${transfer ? '⇄' : up ? '↓' : '↑'}</span>
      <button class="main" ${target}><span class="title">${esc(title)}</span><span class="sub">${esc(sub)}</span></button>
      <span class="amount ${up ? 'pos' : 'neg'}">${up ? '+' : '−'}${eur.format(Math.abs(v))}</span></li>`;
  };
  let lastDay = '';
  const groups = shown
    .map((x) => {
      const head = x.date === lastDay ? '' : `<li class="dayh">${esc(relDay(x.date) === 'Heute' || relDay(x.date) === 'Gestern' ? `${relDay(x.date)} · ${dayLabel(x.date)}` : dayLabel(x.date))}</li>`;
      lastDay = x.date;
      return head + row(x);
    })
    .join('');
  const segBtn = ([id, label]) => `<button class="${seg === id ? 'on' : ''}" data-a="accseg" data-v="${id}" aria-pressed="${seg === id}">${label}</button>`;
  return `<div class="backrow"><button class="linkbtn" data-a="accback">‹ Alle Konten</button><button class="linkbtn" data-a="editacc" data-id="${a.id}">Bearbeiten</button></div>
    <section class="acard big ${br.cls}" aria-label="${esc(a.name)}">
      <span class="acard-top">${br.logo}<span class="acard-kind">${KINDS[a.kind] || ''}</span></span>
      ${a.kind === 'anlage' ? `<span class="acard-bal"><small>Konto</small>${eur.format(b.value)}</span>` : cardBalance(a, b)}
      <span class="acard-foot"><span>${esc(a.name)}</span><span>${a.balance_date ? `Stand-Eintrag ${fullDate(a.balance_date)}` : 'noch kein Eintrag'}</span></span></section>
    ${a.kind === 'anlage' ? modeSeg(a) : ''}
    <div class="stats"><div class="stat"><span>Eingänge ${sinceLabel}</span><b class="c-green">+${eur.format(inc)}</b></div><div class="stat"><span>Ausgänge ${sinceLabel}</span><b>−${eur.format(out)}</b></div></div>
    ${finMonthNav()}
    <div class="seg" role="group" aria-label="Filter">${[['alle', 'Alle'], ['ein', 'Einnahmen'], ['aus', 'Ausgaben']].map(segBtn).join('')}</div>
    <section class="card">${shown.length ? `<ul class="list bookings">${groups}</ul><p class="sumline"><span>${shown.length} Buchung${shown.length === 1 ? '' : 'en'}</span></p>` : '<p class="empty">Keine Buchungen in diesem Monat</p>'}
      <button class="btn block" data-a="addtx" style="margin-top:10px">Buchung hinzufügen</button></section>`;
}

const eur0 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const secHead = (title, right = '') => `<div class="sec"><h3>${title}</h3>${right}</div>`;

// ---------- Diagramme (SVG, ohne Bibliothek) ----------
const CHART_COLORS = ['#f5c542', '#4ade80', '#60a5fa', '#f472b6', '#a78bfa', '#fb923c', '#94a3b8'];

// Kreisdiagramm: größte Kategorien einzeln, der Rest als "Weitere".
function donutChart(list, total) {
  if (!list.length || !total) return '';
  const top = list.slice(0, 6);
  const rest = list.slice(6).reduce((s, [, v]) => s + v, 0);
  const items = rest > 0 ? [...top, ['Weitere', rest]] : top;
  const R = 56;
  const C = 2 * Math.PI * R;
  let off = 0;
  const arcs = items
    .map(([, v], i) => {
      const len = (v / total) * C;
      const gap = items.length > 1 ? 2 : 0;
      const el = `<circle class="seg-arc" cx="74" cy="74" r="${R}" stroke="${CHART_COLORS[i % CHART_COLORS.length]}" stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${(C - Math.max(0, len - gap)).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" style="animation-delay:${i * 70}ms"/>`;
      off += len;
      return el;
    })
    .join('');
  const legend = items
    .map(([k, v], i) => `<div><i style="background:${CHART_COLORS[i % CHART_COLORS.length]}"></i><span>${esc(k)}</span><b>${Math.round((v / total) * 100)} %</b></div>`)
    .join('');
  return `<div class="donutbox"><div class="donutmid"><svg class="donut" viewBox="0 0 148 148" aria-hidden="true"><circle class="track" cx="74" cy="74" r="${R}"/>${arcs}</svg>
    <div class="mid"><b>${eur0.format(total)}</b><span>Gesamt</span></div></div><div class="legend">${legend}</div></div>`;
}

// Liniendiagramm je Monat: Einnahmen und Ausgaben als weiche, leicht leuchtende Kurven.
function monthBars(data, label) {
  const W = 360;
  const H = 170;
  const padL = 40;
  const padB = 22;
  const padT = 10;
  const max = Math.max(1, ...data.flatMap((d) => [d.inc, d.exp]));
  const nice = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / nice) * nice;
  const ph = H - padB - padT;
  const step = (W - padL - 12) / Math.max(1, data.length - 1);
  const X = (i) => padL + step * i;
  const Y = (v) => padT + ph - (v / top) * ph;
  const fmtK = (v) => (v >= 1000 ? `${num0.format(v / 1000)}k` : num0.format(v));
  // Weiche Kurve durch alle Punkte (Catmull-Rom als Bezier).
  const path = (vals) => {
    const pts = vals.map((v, i) => [X(i), Y(v)]);
    let p = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      p += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return p;
  };
  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => `<line class="gl" x1="${padL}" x2="${W}" y1="${Y(top * f).toFixed(1)}" y2="${Y(top * f).toFixed(1)}"/><text class="y" x="${padL - 8}" y="${(Y(top * f) + 3).toFixed(1)}">${fmtK(top * f)}</text>`)
    .join('');
  const xs = data.map((d, i) => `<text x="${X(i).toFixed(1)}" y="${H - 6}">${label(d.m)}</text>`).join('');
  const dots = (vals, cls) => vals.map((v, i) => `<circle class="pt ${cls}" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="2.6"/>`).join('');
  const inc = data.map((d) => d.inc);
  const exp = data.map((d) => d.exp);
  return `<div class="chart"><svg class="bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="Einnahmen und Ausgaben der letzten 6 Monate">${grid}${xs}
    <path class="ln ln-exp" d="${path(exp)}" pathLength="1"/><path class="ln ln-inc" d="${path(inc)}" pathLength="1"/>${dots(exp, 'exp')}${dots(inc, 'inc')}</svg>
    <div class="chartkey"><span><i class="k-inc"></i>Einnahmen</span><span><i class="k-exp"></i>Ausgaben</span></div></div>`;
}

function viewFinOverview() {
  const fig = monthFigures(state.finMonth, state.tx);
  const parts = [];
  if (shown('f:budget')) parts.push(budgetHero());
  if (shown('f:konten')) parts.push(secHead('Konten', '<button class="linkbtn" data-a="addacc">+ Konto</button>') + accountsRow());
  if (shown('f:monat')) {
    parts.push(`${secHead('Monat')}${finMonthNav()}
      <div class="trio">
        <div class="stat"><span>Einnahmen</span><b>${eur0.format(fig.income)}</b>${fig.extra > 0 ? `<small class="statnote">${eur0.format(fig.extra)} extra</small>` : ''}</div>
        <div class="stat"><span>Fixkosten</span><b>${eur0.format(fig.fixExp)}</b></div>
        <div class="stat saldo"><span>Saldo</span><b class="${fig.saldo < 0 ? 'c-red' : 'c-green'}">${eur0.format(fig.saldo)}</b></div>
      </div>`);
  }
  if (shown('f:schulden')) parts.push(debtsCard());
  return parts.join('') || '<p class="empty">Alles ausgeblendet. Unter „Mehr → Ansicht anpassen“ blendest du Bereiche wieder ein.</p>';
}

// Ausgaben (und Einnahmen) des Monats nach Kategorie, inklusive Apple Pay und Einkäufen.
function viewFinCategories() {
  const all = [...state.tx, ...recurringFor(state.finMonth)];
  const block = (type, title, empty) => {
    const byCat = new Map();
    for (const x of all) {
      if (x.type !== type) continue;
      const k = x.category || 'Ohne Kategorie';
      byCat.set(k, (byCat.get(k) || 0) + Number(x.amount));
    }
    const list = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
    const total = list.reduce((s, [, v]) => s + v, 0);
    const bars = list
      .map(
        ([k, v]) => `<div class="bar-row"><div class="bar-label"><span>${esc(k)}</span><span>${eur.format(v)} · ${Math.round((v / total) * 100)} %</span></div>
          <div class="bar"><i style="width:${Math.max(3, (v / list[0][1]) * 100)}%"></i></div></div>`,
      )
      .join('');
    return `<section class="card"><h2>${title}</h2>${type === 'ausgabe' ? donutChart(list, total) : ''}${bars || `<p class="empty">${empty}</p>`}${list.length ? `<p class="sumline"><span>Gesamt: <b>${eur.format(total)}</b></span></p>` : ''}</section>`;
  };
  return `${finMonthNav()}${block('ausgabe', 'Ausgaben nach Kategorie', 'Noch keine Ausgaben')}${block('einnahme', 'Einnahmen nach Kategorie', 'Noch keine Einnahmen')}`;
}

function upcomingCard() {
  const t = today();
  const next = upcomingRecurring(30);
  const shownRows = next.slice(0, 6);
  const rows = shownRows
    .map((x) => {
      const d = parseISO(x.date);
      const inDays = Math.round((d - parseISO(t)) / 864e5);
      const when = inDays === 0 ? 'heute' : inDays === 1 ? 'morgen' : `in ${inDays} Tagen`;
      const sub = `${when} · ${x.type === 'einnahme' ? 'Einnahme' : 'Abbuchung'}`;
      return `<li class="row"><span class="when"><b>${shortDate(x.date)}</b><small>${d.toLocaleDateString('de-DE', { weekday: 'short' })}</small></span>
        <button class="main" data-a="recmonth" data-id="${x.recurringId}" data-month="${x.date.slice(0, 7)}"><span class="title">${esc(x.merchant)}</span><span class="sub">${esc(sub)}</span></button>
        <span class="amount ${x.type === 'einnahme' ? 'pos' : 'neg'}">${signedEur(x)}</span></li>`;
    })
    .join('');
  return `<section class="card"><h2>Anstehend · nächste 30 Tage</h2>
    ${rows ? `<ul class="list">${rows}</ul>${next.length > shownRows.length ? `<p class="hint" style="margin:8px 0 0">+ ${next.length - shownRows.length} weitere</p>` : ''}` : '<p class="hint" style="margin:0">Nichts anstehend. Feste Einnahmen und Ausgaben trägst du weiter unten bei „Feste Posten“ ein.</p>'}</section>`;
}

// Feste Einnahmen und Ausgaben (Abos, Gehalt, Miete ...). "Bis" leer = unbefristet.
function recRow(r) {
  const span = r.end_date ? `${fullDate(r.start_date)} bis ${fullDate(r.end_date)}` : `ab ${fullDate(r.start_date)}, unbefristet`;
  const sub = [INTERVALS[r.interval_months], span, accName(r.account_id), r.category, Array.isArray(r.attachments) && r.attachments.length ? 'Beleg' : ''].filter(Boolean).join(' · ');
  return `<li class="row"><button class="main" data-a="editrec" data-id="${r.id}"><span class="title">${esc(r.name)}</span><span class="sub">${esc(sub)}</span></button>
    <span class="amount ${r.type === 'einnahme' ? 'pos' : 'neg'}">${signedEur(r)}</span></li>`;
}

function viewFinPlan() {
  const t = today();
  const live = (r) => !r.end_date || r.end_date >= t;
  const active = state.recurring.filter(live);
  const ended = state.recurring.filter((r) => !live(r));
  const perMonth = (type) => active.filter((r) => r.type === type && r.start_date <= t).reduce((s, r) => s + Number(r.amount) / (r.interval_months || 1), 0);
  const group = (type, title) => {
    const list = active.filter((r) => r.type === type).sort((a, b) => (a.end_date || '9999').localeCompare(b.end_date || '9999') || a.name.localeCompare(b.name));
    return `<div class="fgroup"><div class="fgroup-h"><span>${title}</span><b>${eur.format(perMonth(type))} / Monat</b></div>
      ${list.length ? `<ul class="list">${list.map(recRow).join('')}</ul>` : '<p class="hint" style="margin:0 0 4px">Noch nichts eingetragen.</p>'}</div>`;
  };
  // Prognose: nur feste Posten, für die nächsten 6 Monate.
  const months = [0, 1, 2, 3, 4, 5].map((i) => addMonths(monthStart(new Date()), i));
  const forecastRows = months
    .map((m) => {
      const list = recurringFor(m);
      const i = sumOf(list, 'einnahme');
      const e = sumOf(list, 'ausgabe');
      return `<tr><th scope="row">${m.toLocaleDateString('de-DE', { month: 'short', year: '2-digit' })}</th><td>${num0.format(i)}</td><td>${num0.format(e)}</td><td class="${i - e < 0 ? 'c-red' : 'c-green'}">${num0.format(i - e)}</td></tr>`;
    })
    .join('');
  const horizon = iso(addMonths(monthStart(new Date()), 12));
  const notes = active
    .filter((r) => r.end_date && r.end_date <= horizon)
    .sort((a, b) => a.end_date.localeCompare(b.end_date))
    .map((r) => {
      const eq = eur.format(Number(r.amount) / (r.interval_months || 1));
      return r.type === 'einnahme'
        ? `<li><b>${esc(r.name)}</b> endet am ${fullDate(r.end_date)}. Danach fehlen dir ${eq} pro Monat, falls nichts Neues dazukommt.</li>`
        : `<li><b>${esc(r.name)}</b> endet am ${fullDate(r.end_date)}. Danach sparst du ${eq} pro Monat.</li>`;
    })
    .join('');
  const parts = [];
  if (shown('p:anstehend')) parts.push(upcomingCard());
  if (shown('p:prognose')) {
    parts.push(`<section class="card"><h2>Prognose · 6 Monate</h2>
      <div class="tablewrap"><table class="tbl"><thead><tr><th></th><th>Einnahmen</th><th>Ausgaben</th><th>Saldo</th></tr></thead><tbody>${forecastRows}</tbody></table></div>
      <p class="hint" style="margin:8px 0 0">Beträge in €, nur feste Posten. Ein Posten mit „Bis“ fällt danach automatisch weg.</p>
      ${notes ? `<ul class="notes">${notes}</ul>` : ''}</section>`);
  }
  if (shown('p:fest')) {
    parts.push(`<section class="card"><h2>Feste Posten</h2>
      ${group('einnahme', 'Einnahmen')}${group('ausgabe', 'Ausgaben &amp; Abos')}
      <div class="btnrow" style="margin-top:6px"><button class="btn small grow" data-a="addrec" data-type="einnahme">+ Einnahme</button><button class="btn small grow" data-a="addrec" data-type="ausgabe">+ Ausgabe</button></div>
      ${ended.length ? `<details class="idle"><summary>Beendet (${ended.length})</summary><ul class="list">${ended.map(recRow).join('')}</ul></details>` : ''}</section>`);
  }
  return parts.join('') || '<p class="empty">Alles ausgeblendet. Unter „Mehr → Ansicht anpassen“ blendest du Bereiche wieder ein.</p>';
}

// Rückblick: letzte 6 Monate als Tabelle, dazu Ausgaben je Kategorie und Monat.
function viewFinReview() {
  const months = [-5, -4, -3, -2, -1, 0].map((i) => addMonths(monthStart(new Date()), i));
  const data = months.map((m) => {
    const from = iso(m);
    const to = iso(monthEnd(m));
    const list = [...state.hist.filter((x) => x.date >= from && x.date <= to), ...recurringFor(m)];
    return { m, list, inc: sumOf(list, 'einnahme'), exp: sumOf(list, 'ausgabe') };
  });
  const label = (m) => m.toLocaleDateString('de-DE', { month: 'short', year: '2-digit' });
  const sumRows = data
    .map((d) => `<tr><th scope="row">${label(d.m)}</th><td>${num0.format(d.inc)}</td><td>${num0.format(d.exp)}</td><td class="${d.inc - d.exp < 0 ? 'c-red' : 'c-green'}">${num0.format(d.inc - d.exp)}</td></tr>`)
    .join('');
  const full = data.slice(0, -1);
  const avg = full.length ? full.reduce((s, d) => s + d.exp, 0) / full.length : 0;
  const cats = new Map();
  data.forEach((d, i) => {
    for (const x of d.list) {
      if (x.type !== 'ausgabe') continue;
      const k = x.category || 'Ohne Kategorie';
      if (!cats.has(k)) cats.set(k, Array(data.length).fill(0));
      cats.get(k)[i] += Number(x.amount);
    }
  });
  const catList = [...cats.entries()].map(([k, v]) => [k, v, v.reduce((s, n) => s + n, 0)]).sort((a, b) => b[2] - a[2]);
  const catRows = catList
    .map(([k, v, tot]) => `<tr><th scope="row">${esc(k)}</th>${v.map((n) => `<td>${n ? num0.format(n) : '–'}</td>`).join('')}<td><b>${num0.format(tot)}</b></td></tr>`)
    .join('');
  const colTotals = data.map((d) => `<td><b>${num0.format(d.exp)}</b></td>`).join('');
  return `<section class="card"><h2>Die letzten 6 Monate</h2>
      ${monthBars(data, label)}
      <div class="tablewrap"><table class="tbl"><thead><tr><th></th><th>Einnahmen</th><th>Ausgaben</th><th>Saldo</th></tr></thead><tbody>${sumRows}</tbody></table></div>
      <p class="hint" style="margin:8px 0 0">Beträge in €. Der laufende Monat ist noch nicht abgeschlossen. Ø Ausgaben pro Monat (ohne laufenden Monat): <b>${eur.format(avg)}</b></p>
    </section>
    <section class="card"><h2>Wofür ausgegeben</h2>
      ${
        catRows
          ? `<div class="tablewrap"><table class="tbl cat"><thead><tr><th></th>${data.map((d) => `<th>${label(d.m)}</th>`).join('')}<th>Summe</th></tr></thead>
              <tbody>${catRows}</tbody><tfoot><tr><th scope="row">Gesamt</th>${colTotals}<td><b>${num0.format(data.reduce((s, d) => s + d.exp, 0))}</b></td></tr></tfoot></table></div>`
          : '<p class="empty">Noch keine Ausgaben</p>'
      }
    </section>`;
}

function viewFin() {
  if (state.accDetail) return `${head('Finanzen')}${viewAccountDetail()}`;
  if (!finViews().some(([id]) => id === state.finView)) state.finView = 'uebersicht';
  const body = { uebersicht: viewFinOverview, planung: viewFinPlan, kategorien: viewFinCategories, rueckblick: viewFinReview }[state.finView]();
  return `${finHead()}${body}`;
}

// ---------- Bewerbungstracker ----------
const JOB_STATUS = ['Neu', 'Interessant', 'Kontakt aufgenommen', 'Beworben', 'Interview', 'Angebot', 'Absage', 'Abgelaufen'];
const JOB_GROUPS = {
  neu: ['Neu', 'Interessant'],
  pipeline: ['Kontakt aufgenommen', 'Beworben', 'Interview'],
  archiv: ['Angebot', 'Absage', 'Abgelaufen'],
};
const JOB_TYPES = ['Praktikum', 'Summer Analyst', 'Graduate / Trainee', 'Junior', 'Werkstudent', 'Erfahren (Stretch)'];
const JOB_FITS = ['Top', 'Gut', 'Mittel', 'Stretch'];
const COUNTRY_LABEL = { CH: 'Schweiz', DE: 'Deutschland', PL: 'Polen', andere: 'Andere' };
const FIT_RANK = { Top: 0, Gut: 1, Mittel: 2, Stretch: 3 };

async function loadJobs() {
  state.jobs = await db.list('jobs');
}

function jobMatches(j) {
  const f = state.jobFilter;
  return (
    (f.country === 'alle' || j.country === f.country) &&
    (f.city === 'alle' || j.city === f.city) &&
    (f.type === 'alle' || j.job_type === f.type) &&
    (f.area === 'alle' || (j.areas || []).includes(f.area)) &&
    (f.fit === 'alle' || j.fit === f.fit)
  );
}

function jobCard(j) {
  const t = today();
  const dl = j.deadline ? dayDiff(t, j.deadline) : null;
  const dlText = dl === null ? '' : dl < 0 ? `Frist vorbei (${shortDate(j.deadline)})` : dl === 0 ? 'Frist heute' : dl <= 7 ? `Frist in ${dl} Tg.` : `Frist ${shortDate(j.deadline)}`;
  const place = [j.company, j.city || j.location].filter(Boolean).join(' · ');
  const chips = [
    j.fit ? `<span class="jchip fit-${esc(j.fit)}">${esc(j.fit)}</span>` : '',
    j.docs_status === 'angefordert' || j.docs_status === 'in_arbeit' ? '<span class="jchip docs">Unterlagen werden erstellt</span>' : j.docs_status === 'bereit' ? '<span class="jchip docs">📄 Unterlagen bereit</span>' : j.docs_status === 'beworben' ? '<span class="jchip docs">✓ Beworben</span>' : '',
    j.job_type ? `<span class="jchip">${esc(j.job_type)}</span>` : '',
    state.jobSeg === 'alle' ? `<span class="jchip st">${esc(j.status)}</span>` : '',
    dlText ? `<span class="jchip ${dl !== null && dl >= 0 && dl <= 7 ? 'warn' : ''}">${esc(dlText)}</span>` : '',
  ].join('');
  const opts = JOB_STATUS.map((s) => `<option ${s === j.status ? 'selected' : ''}>${s}</option>`).join('');
  return `<li class="job"><button class="jobmain" data-a="editjob" data-id="${j.id}"><span class="jtitle">${esc(j.title)}</span><span class="jsub">${esc(place)}</span><span class="jchips">${chips}</span></button>
    <div class="jobact"><select class="jstatus" data-c="jobstatus" data-id="${j.id}" aria-label="Status">${opts}</select>${j.link ? `<a class="jlink" href="${esc(j.link)}" target="_blank" rel="noopener">Stelle öffnen ↗</a>` : ''}</div></li>`;
}

function viewJobs() {
  const t = today();
  const all = state.jobs;
  const inGroup = (g) => all.filter((j) => JOB_GROUPS[g].includes(j.status));
  const soon = all.filter((j) => JOB_GROUPS.neu.concat(JOB_GROUPS.pipeline).includes(j.status) && j.deadline && dayDiff(t, j.deadline) >= 0 && dayDiff(t, j.deadline) <= 7).length;
  const parts = [];

  if (shown('j:stats')) {
    parts.push(`<div class="tiles jtiles">
      <button class="tile" data-a="jobseg" data-v="neu"><b>${inGroup('neu').length}</b><span>Neu</span></button>
      <button class="tile" data-a="jobseg" data-v="pipeline"><b>${inGroup('pipeline').length}</b><span>In Bearbeitung</span></button>
      <button class="tile"><b class="${soon ? 'c-red' : ''}">${soon}</b><span>Frist ≤ 7 Tage</span></button>
    </div>`);
  }

  const segBtn = ([id, label, n]) => `<button class="${state.jobSeg === id ? 'on' : ''}" data-a="jobseg" data-v="${id}" aria-pressed="${state.jobSeg === id}">${label} <small>${n}</small></button>`;
  parts.push(`<div class="seg" role="group" aria-label="Ansicht">${[['neu', 'Neu', inGroup('neu').length], ['pipeline', 'Aktiv', inGroup('pipeline').length], ['archiv', 'Archiv', inGroup('archiv').length], ['alle', 'Alle', all.length]].map(segBtn).join('')}</div>`);

  if (shown('j:filter')) {
    const f = state.jobFilter;
    const countries = [...new Set(all.map((j) => j.country).filter(Boolean))];
    const cities = [...new Set(all.filter((j) => f.country === 'alle' || j.country === f.country).map((j) => j.city).filter(Boolean))].sort();
    const types = JOB_TYPES.filter((x) => all.some((j) => j.job_type === x));
    const areas = [...new Set(all.flatMap((j) => j.areas || []))].sort();
    const sel = (key, label, list, fmt = (x) => x) =>
      `<select class="filtersel" data-c="jobfilter" data-k="${key}" aria-label="${label}"><option value="alle">${label}: alle</option>${list.map((v) => `<option value="${esc(v)}" ${f[key] === v ? 'selected' : ''}>${esc(fmt(v))}</option>`).join('')}</select>`;
    parts.push(`<div class="jobfilters">${sel('country', 'Land', countries, (c) => COUNTRY_LABEL[c] || c)}${sel('city', 'Stadt', cities)}${sel('type', 'Art', types)}${sel('area', 'Bereich', areas)}${sel('fit', 'Fit', JOB_FITS)}</div>`);
  }

  const groupList = state.jobSeg === 'alle' ? all : inGroup(state.jobSeg);
  const list = groupList
    .filter(jobMatches)
    .sort((a, b) => (FIT_RANK[a.fit] ?? 9) - (FIT_RANK[b.fit] ?? 9) || (a.deadline || '9999').localeCompare(b.deadline || '9999') || (b.found_on || '').localeCompare(a.found_on || ''));
  const visible = list.slice(0, state.jobLimit);
  parts.push(
    list.length
      ? `<ul class="joblist">${visible.map(jobCard).join('')}</ul>${list.length > visible.length ? `<button class="btn block" data-a="jobmore">Mehr anzeigen (${list.length - visible.length})</button>` : ''}`
      : `<section class="card empty-card"><b>${all.length ? 'Keine Stellen mit diesem Filter' : 'Noch keine Stellen'}</b><p>${all.length ? 'Ändere oben den Filter.' : 'Hier erscheinen die täglich gefundenen Finance-Stellen.'}</p></section>`,
  );
  return `${head('Bewerbungen', `${all.length} Stellen · ${list.length} in dieser Ansicht`)}${parts.join('')}`;
}

function jobDocsHTML(j) {
  if (!j.docs_status || j.docs_status === 'keine') {
    return `<div class="docsbox"><h4>Unterlagen</h4><p class="hint">Lebenslauf und Anschreiben für diese Stelle erstellen lassen. Sie landen auf deinem Mac im Ordner Bewerbungen/${esc(j.city || 'Stadt')}/. Das dauert je nach Auslastung bis zu einer Stunde und läuft nur, wenn dein Mac an ist.</p><button type="button" class="btn primary block" data-docs-req>Unterlagen erstellen</button></div>`;
  }
  if (j.docs_status === 'angefordert' || j.docs_status === 'in_arbeit') {
    return `<div class="docsbox"><h4>${j.docs_status === 'in_arbeit' ? 'Unterlagen werden erstellt …' : 'Unterlagen angefordert'}</h4><p class="hint">${j.docs_status === 'in_arbeit' ? 'Die Agenten arbeiten gerade daran.' : 'Wird beim nächsten Durchlauf erstellt (alle 30 Minuten, wenn dein Mac an ist).'}</p>${j.docs_log ? `<div class="dl"><b>Verlauf</b><span>${esc(j.docs_log).replace(/\n/g, '<br>')}</span></div>` : ''}</div>`;
  }
  const line = (label, v) => (v ? `<div class="dl"><b>${label}</b><span>${esc(v).replace(/\n/g, '<br>')}</span></div>` : '');
  const kw = (j.keywords || []).length ? `<div class="dl"><b>Schlüsselwörter</b><span class="jchips">${j.keywords.map((k) => `<span class="jchip">${esc(k)}</span>`).join('')}</span></div>` : '';
  const when = j.docs_created_at ? new Date(j.docs_created_at).toLocaleDateString('de-DE') : '';
  return `<div class="docsbox"><h4>Unterlagen ${j.docs_status === 'beworben' ? 'verschickt' : 'bereit'}${when ? ` · ${when}` : ''}</h4>
    ${line('Ordner (Mac)', j.docs_folder)}${line('Zusammenfassung', j.docs_summary)}${kw}${line('Offene Punkte', j.docs_open_points)}${line('Verlauf', j.docs_log)}</div>`;
}

function jobForm(job) {
  const j = job || {};
  openSheet({
    title: job ? 'Stelle bearbeiten' : 'Neue Stelle',
    html: job ? jobDocsHTML(j) : '',
    fields: [
      { name: 'title', label: 'Stelle', required: true, value: j.title },
      { name: 'company', label: 'Firma', value: j.company },
      [
        { name: 'country', label: 'Land', type: 'select', value: j.country || 'CH', options: Object.entries(COUNTRY_LABEL) },
        { name: 'city', label: 'Stadt', value: j.city, placeholder: 'z. B. Zug, Hamburg' },
      ],
      [
        { name: 'job_type', label: 'Art', type: 'select', value: j.job_type || '', options: [['', '–'], ...JOB_TYPES.map((x) => [x, x])] },
        { name: 'fit', label: 'Fit', type: 'select', value: j.fit || '', options: [['', '–'], ...JOB_FITS.map((x) => [x, x])] },
      ],
      { name: 'status', label: 'Status', type: 'select', value: j.status || 'Neu', options: JOB_STATUS.map((x) => [x, x]) },
      [
        { name: 'deadline', label: 'Frist', type: 'date', value: j.deadline },
        { name: 'start_text', label: 'Start', value: j.start_text, placeholder: 'z. B. ab 09/2027' },
      ],
      { name: 'link', label: 'Link zur Stelle', type: 'url', value: j.link },
      { name: 'areas', label: 'Bereiche (mit Komma getrennt)', value: (j.areas || []).join(', '), placeholder: 'M&A / Transaction, Corporate Finance' },
      { name: 'contact_person', label: 'Ansprechperson', value: j.contact_person },
      [
        { name: 'contact_email', label: 'E-Mail', type: 'email', value: j.contact_email },
        { name: 'contact_phone', label: 'Telefon', value: j.contact_phone },
      ],
      { name: 'contact_linkedin', label: 'LinkedIn des Kontakts', type: 'url', value: j.contact_linkedin },
      { name: 'notes', label: 'Notizen', type: 'textarea', value: j.notes },
    ],
    onSave: (v) => {
      const row = { ...v, areas: (v.areas || '').split(',').map((x) => x.trim()).filter(Boolean), updated_at: new Date().toISOString() };
      return run(() => (job ? db.update('jobs', job.id, row) : db.insert('jobs', { ...row, found_on: today() })), 'Gespeichert');
    },
    onDelete: job && (() => run(() => db.remove('jobs', job.id), 'Gelöscht')),
  });
  const req = $sheet.querySelector('[data-docs-req]');
  if (req && job) {
    req.onclick = async () => {
      const stamp = new Date().toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const log = `${job.docs_log ? job.docs_log + '\n' : ''}${stamp} Unterlagen in der App angefordert`;
      await run(() => db.update('jobs', job.id, { docs_status: 'angefordert', docs_log: log, updated_at: new Date().toISOString() }), 'Angefordert');
      closeSheet();
    };
  }
}

const UI_GROUPS = [
  ['Reiter unten', [['tab:heute', 'Heute'], ['tab:planer', 'Planer'], ['tab:finanzen', 'Finanzen'], ['tab:jobs', 'Bewerbungen']]],
  ['Startseite', [['h:hero', 'Nächster Termin'], ['h:tiles', 'Kacheln'], ['h:termine', 'Termine heute'], ['h:todos', 'Zu erledigen'], ['h:geld', 'Geld']]],
  ['Finanzen: Reiter oben', [['fv:planung', 'Planung'], ['fv:kategorien', 'Kategorien'], ['fv:rueckblick', 'Rückblick']]],
  ['Finanzen: Übersicht', [['f:budget', 'Frei verfügbar'], ['f:konten', 'Konten'], ['f:monat', 'Monatszahlen'], ['f:schulden', 'Schulden']]],
  ['Bewerbungen', [['j:stats', 'Kacheln'], ['j:filter', 'Filter']]],
  ['Finanzen: Planung', [['p:anstehend', 'Anstehend'], ['p:prognose', 'Prognose'], ['p:fest', 'Feste Posten']]],
];

function viewSettings() {
  const chipsOf = (list, k) =>
    list
      .map((c, i) => `<span class="chip"><button class="chipname" data-a="rencat" data-k="${k}" data-i="${i}" aria-label="${esc(c)} umbenennen">${esc(c)}</button><button data-a="delcat" data-k="${k}" data-i="${i}" aria-label="${esc(c)} entfernen">×</button></span>`)
      .join('');
  const chips = state.categories
    .map((c, i) => `<span class="chip"><button class="chipname" data-a="rencat" data-k="exp" data-i="${i}" aria-label="${esc(c)} umbenennen">${esc(c)}</button><button data-a="delcat" data-k="exp" data-i="${i}" aria-label="${esc(c)} entfernen">×</button></span>`)
    .join('');
  const account = DEMO
    ? `<p class="hint">Demo-Modus: Die Daten liegen nur in diesem Browser und werden nicht synchronisiert.</p>
       <button class="btn block" data-a="exitdemo">Demo beenden und anmelden</button>`
    : `<p class="hint">Angemeldet als ${esc(state.user?.email)}</p><button class="btn block" data-a="logout">Abmelden</button>`;
  const rpc = `${SUPABASE_URL}/rest/v1/rpc/add_expense`;
  const connect = DEMO
    ? '<p class="hint">Im Demo-Modus nicht verfügbar. Melde dich an, um Apple Pay und das Widget zu verbinden.</p>'
    : state.token
      ? `<p class="hint">Dein geheimes Token. Wer es kennt, kann Ausgaben eintragen und die Widget-Übersicht lesen.</p>
         <div class="code">${esc(state.token)}</div>
         <div class="btnrow"><button class="btn small" data-a="copytoken">Token kopieren</button><button class="btn small danger" data-a="gentoken">Neu erzeugen</button></div>
         <details style="margin-top:14px"><summary>Apple-Pay-Kurzbefehl einrichten</summary>
           <ol class="steps">
             <li>Kurzbefehle-App → <b>Automation</b> → <b>+</b> → <b>Transaktion</b>. Karte auswählen, „Sofort ausführen“ → Weiter → „Neue leere Automation“.</li>
             <li>Aktion <b>Liste</b> hinzufügen und deine Kategorien eintragen.</li>
             <li>Aktion <b>Aus Liste auswählen</b> (Hinweis: „Kategorie?“).</li>
             <li>Aktion <b>Inhalte von URL abrufen</b>, Methode <b>POST</b>, URL:
               <div class="code">${esc(rpc)}</div>
               Header <b>apikey</b>:
               <div class="code">${esc(SUPABASE_KEY)}</div>
               Anforderungstext <b>JSON</b> mit vier Textfeldern:<br>
               <b>p_token</b> = dein Token<br>
               <b>p_amount</b> = Kurzbefehlseingabe → Betrag<br>
               <b>p_merchant</b> = Kurzbefehlseingabe → Händler<br>
               <b>p_category</b> = Ausgewähltes Objekt</li>
           </ol>
           <p class="hint">Die ausführliche Anleitung steht in ANLEITUNG.md.</p>
         </details>`
      : `<p class="hint">Erzeuge ein Token, damit der Apple-Pay-Kurzbefehl Ausgaben eintragen und das Widget deine Übersicht lesen kann.</p>
         <button class="btn primary block" data-a="gentoken">Token erzeugen</button>`;
  return `${head('Einstellungen')}
    <section class="card"><h2>Konto</h2>${account}</section>
    <section class="card"><h2>Ansicht anpassen</h2>
      <p class="hint" style="margin-top:0">Schalte aus, was du nicht brauchst. Das gilt nur für dieses Gerät.</p>
      ${UI_GROUPS.map(([title, items]) => `<div class="swgroup"><h4>${title}</h4>${items.map(([id, label]) => `<label class="swrow"><span>${label}</span><input type="checkbox" class="sw" data-a="toggleui" data-id="${id}" ${shown(id) ? 'checked' : ''}></label>`).join('')}</div>`).join('')}
    </section>
    <section class="card"><h2>Darstellung</h2>
      <div class="swatches">${ACCENTS.map(([c, n]) => `<button class="sw ${(getLook().accent || ACCENTS[0][0]) === c ? 'on' : ''}" style="--c:${c}" data-a="setaccent" data-c="${c}" aria-label="${n}"></button>`).join('')}</div>
      <h4 style="margin:14px 0 8px">Stil</h4>
      <div class="seg" style="margin:0 0 14px">${[['business', 'Business'], ['glas', 'Glas']].map(([v, l]) => `<button class="${getLook().style === v ? 'on' : ''}" data-a="setstyle" data-v="${v}">${l}</button>`).join('')}</div>
      <p class="hint" style="margin:-6px 0 14px">Business: dunkel, flach, mit Seitenleiste. Glas: der bisherige Stil mit Glasflächen und Blau.</p>
      <h4 style="margin:14px 0 8px">Layout</h4>
      <div class="seg" style="margin:0 0 14px">${[['auto', 'Automatisch'], ['mobile', 'Handy'], ['laptop', 'Laptop']].map(([v, l]) => `<button class="${getLook().view === v ? 'on' : ''}" data-a="setview" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="seg" style="margin:0 0 14px">${[['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, l]) => `<button class="${getLook().theme === v ? 'on' : ''}" data-a="settheme" data-t="${v}">${l}</button>`).join('')}</div>
      <h4 style="margin:14px 0 8px">Kalendergröße</h4>
      <div class="seg" style="margin:0 0 8px">${[['auto', 'Automatisch'], ['klein', 'Klein'], ['mittel', 'Mittel'], ['gross', 'Groß']].map(([v, l]) => `<button class="${getLook().cal === v ? 'on' : ''}" data-a="setcal" data-v="${v}">${l}</button>`).join('')}</div>
      <p class="hint" style="margin:0">Automatisch passt den Monat an die Höhe deines Bildschirms an. Sonst wählst du die Größe der Tageszellen selbst.</p>
    </section>
    <section class="card"><h2>Währungen</h2>
      <p class="hint" style="margin-top:0">Für Zahlungen im Ausland: Hinterlege, wie viele Einheiten einer Währung 1 € entsprechen. Bei einer Buchung in Fremdwährung rechnet die App damit in Euro um. Am besten nimmst du den Kurs deiner Bank.</p>
      <div class="chips">${Object.entries(state.rates).map(([c, r]) => `<span class="chip">1 € = ${nfx.format(Number(r))} ${esc(c)}</span>`).join('') || '<span class="hint">Noch keine Kurse hinterlegt</span>'}</div>
      <button class="btn block" data-a="editrates" style="margin-top:10px">Wechselkurse bearbeiten</button></section>
    <section class="card"><h2>Kategorien für Ausgaben</h2><p class="hint">Tippe auf eine Kategorie, um sie umzubenennen. Bestehende Buchungen werden mit umbenannt.</p><div class="chips">${chips}</div>
      <form class="inline" data-f="addcat"><input name="cat" placeholder="Neue Kategorie" maxlength="40" aria-label="Neue Kategorie"><button class="btn">Hinzufügen</button></form>
      ${suggestedCategories().length ? `<button class="btn block" data-a="addsuggested" style="margin-top:10px">${suggestedCategories().length} Vorschläge hinzufügen</button><p class="hint" style="margin:6px 0 0">${esc(suggestedCategories().join(', '))}</p>` : ''}
    </section>
    <section class="card"><h2>Kategorien für Einnahmen</h2><p class="hint">Z. B. Gehalt. Sie erscheinen bei „Einnahme“ in der Kategorie-Auswahl.</p><div class="chips">${chipsOf(state.incomeCategories, 'inc')}</div>
      <form class="inline" data-f="addinc"><input name="cat" placeholder="Neue Kategorie" maxlength="40" aria-label="Neue Einnahme-Kategorie"><button class="btn">Hinzufügen</button></form>
    </section>
    ${
      state.isOwner
        ? `<section class="card"><h2>Personen einladen</h2>
      <p class="hint">Nur eingeladene E-Mail-Adressen können sich ein Konto erstellen. Jede Person bekommt ein eigenes Konto mit eigenen Daten und sieht deine Einträge nicht.</p>
      ${
        state.invites.length
          ? `<ul class="list">${state.invites
              .map(
                (i) =>
                  `<li class="row"><span class="main"><span class="title">${esc(i.email)}</span></span><a class="btn small" href="${esc(inviteMailto(i.email))}">Mail</a><button class="btn small danger" data-a="delinvite" data-id="${i.id}" aria-label="Einladung für ${esc(i.email)} zurückziehen">Entfernen</button></li>`,
              )
              .join('')}</ul>`
          : ''
      }
      <form class="inline" data-f="invite" style="margin-top:10px"><input name="email" type="email" required placeholder="E-Mail-Adresse" aria-label="E-Mail-Adresse der Person" autocomplete="off"><button class="btn">Einladen</button></form>
    </section>`
        : ''
    }
    <section class="card"><h2>Kalender</h2>
      ${
        state.calendars.length
          ? `<ul class="list">${state.calendars
              .map(
                (c) =>
                  `<li class="row"><i class="caldot" style="background:${safeColor(c.color)}"></i><button class="main" data-a="editcal" data-id="${c.id}"><span class="title">${esc(c.name)}</span></button><span class="sub">Bearbeiten</span></li>`,
              )
              .join('')}</ul>`
          : '<p class="hint">Lege Kalender an, z. B. Privat, Arbeit oder Uni. Jeder bekommt eine eigene Farbe.</p>'
      }
      <button class="btn block" data-a="addcal" style="margin-top:10px">Neuer Kalender</button>
    </section>
    <section class="card"><h2>Kalender importieren</h2>
      <p class="hint">Termine aus Apple Kalender, Google Kalender oder Outlook übernehmen: dort den Kalender als .ics-Datei exportieren und hier auswählen. Bereits vorhandene Termine werden übersprungen.</p>
      <label class="btn block">.ics-Datei auswählen<input type="file" accept=".ics,text/calendar" data-c="icsfile" hidden></label>
    </section>
    <section class="card"><h2>Apple Pay &amp; Widget</h2>${connect}</section>`;
}

function renderAuth() {
  const signup = state.authMode === 'signup';
  $app.dataset.anim = '';
  $app.innerHTML = `<div class="auth">
    <h1>Planer</h1><p>Kalender, To-Dos und Finanzen auf allen Geräten.</p>
    ${state.authMsg ? `<div class="msg ${state.authMsg.err ? 'err' : ''}">${esc(state.authMsg.text)}</div>` : ''}
    <form data-f="auth">
      <label class="field"><span>E-Mail</span><input name="email" type="email" autocomplete="email" required value="${esc(state.authEmail)}"></label>
      <label class="field"><span>Passwort</span><input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="6" required></label>
      <button class="btn primary block">${signup ? 'Konto erstellen' : 'Anmelden'}</button>
    </form>
    ${ALLOW_SIGNUP ? `<div class="center"><button class="linkbtn" data-a="authmode">${signup ? 'Ich habe schon ein Konto' : 'Mit Einladung registrieren'}</button></div>` : ''}
  </div>`;
}

function render() {
  const authed = state.user || DEMO;
  document.body.classList.toggle('auth-mode', !authed);
  if (!authed) {
    $bar.hidden = true;
    $fab.hidden = true;
    return renderAuth();
  }
  const view = { heute: viewToday, planer: viewPlaner, finanzen: viewFin, jobs: viewJobs, mehr: viewSettings }[state.tab]();
  // Eintritts-Animationen laufen nur nach einem Wechsel (Tab, Monat, Tag), nicht bei jedem Neuzeichnen.
  $app.dataset.anim = state.anim || '';
  state.anim = null;
  $app.innerHTML = `${state.error ? `<div class="msg err">${esc(state.error)}</div>` : ''}<main class="page" data-view="${state.tab}">${view}</main>`;
  state.justToggled = null;
  updateBar();
  updateFab();
  syncQuoteTimer();
}


// ---------- Belege: Foto oder PDF lesen und anhängen ----------
// Die Texterkennung läuft komplett im Browser (Tesseract.js, pdf.js). Das Bild verlässt dein Gerät dafür nicht.
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';
const PDFJS_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs';
const BELEG_MAX = 10 * 1024 * 1024;
let tesseractLib = null;
let pdfjsLib = null;

async function ocrCanvas(canvas, onProgress) {
  tesseractLib ||= import(TESSERACT_URL);
  const mod = await tesseractLib;
  const T = mod.default || mod;
  const worker = await T.createWorker('deu', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress?.(Math.round(m.progress * 100));
    },
  });
  try {
    const { data } = await worker.recognize(canvas);
    return data.text || '';
  } finally {
    await worker.terminate();
  }
}

// Foto verkleinern, damit die Erkennung auch auf dem Handy zügig läuft.
async function imageToCanvas(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

// PDF: erst den eingebetteten Text lesen, bei gescannten PDFs die erste Seite als Bild erkennen.
async function readPdf(file, onProgress) {
  pdfjsLib ||= import(PDFJS_URL);
  const pdfjs = await pdfjsLib;
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let text = '';
  for (let p = 1; p <= Math.min(doc.numPages, 3); p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    let lastY = null;
    for (const it of tc.items) {
      if (lastY !== null && Math.abs(it.transform[5] - lastY) > 3) text += '\n';
      else if (lastY !== null) text += ' ';
      text += it.str;
      lastY = it.transform[5];
    }
    text += '\n';
  }
  if (text.replace(/\s/g, '').length >= 20) return text;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const c = document.createElement('canvas');
  c.width = viewport.width;
  c.height = viewport.height;
  await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
  return ocrCanvas(c, onProgress);
}

// Aus dem erkannten Text Betrag, Datum, Händler und Einzelheiten herausholen.
function parseBeleg(raw) {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
  const amountRe = /(\d{1,3}(?:[.\s]\d{3})*|\d+)[,.](\d{2})(?!\d)/g;
  const toNum = (m) => Number(`${m[1].replace(/[.\s]/g, '')}.${m[2]}`);
  const dateRe = /\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g;
  const amountsIn = (s) => [...s.replace(dateRe, ' ').matchAll(amountRe)].map(toNum).filter((n) => n > 0 && n < 1e6);
  const strongest = /(gesamt|summe|total|zu zahlen|zahlbetrag|endbetrag|rechnungsbetrag|bruttobetrag)/i;
  const strong = /(gesamt|summe|total|zu zahlen|zahlbetrag|endbetrag|rechnungsbetrag|bruttobetrag|bar\b|betrag|gegeben|rückgeld)/i;
  let amount = null;
  for (const re of [strongest, /betrag/i]) {
    for (let i = lines.length - 1; i >= 0 && amount === null; i--) {
      if (!re.test(lines[i]) || /mwst|ust|steuer|netto|r(?:ü|ue)ckgeld|gegeben|zwischen/i.test(lines[i])) continue;
      const found = amountsIn(lines[i]).concat(amountsIn(lines[i + 1] || ''));
      if (found.length) amount = found[0];
    }
  }
  if (amount === null) {
    const all = lines.flatMap(amountsIn);
    if (all.length) amount = Math.max(...all);
  }
  let date = null;
  const dm = raw.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})\b/);
  if (dm) {
    const y = dm[3].length === 2 ? `20${dm[3]}` : dm[3];
    const d = new Date(Number(y), Number(dm[2]) - 1, Number(dm[1]));
    if (d.getFullYear() === Number(y) && d.getMonth() === Number(dm[2]) - 1) date = iso(d);
  }
  const merchant = (lines.find((l) => /[A-Za-zÄÖÜäöüß]{3,}/.test(l) && !/^\d/.test(l) && !/rechnung|kassenbon|beleg|datum/i.test(l)) || '').slice(0, 60);
  const items = lines.filter((l) => amountsIn(l).length && !strong.test(l) && !/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/.test(l) && !/mwst|ust|steuer|netto|r(?:ü|ue)ckgeld|gegeben|tel|iban|bic/i.test(l)).slice(0, 25);
  const note = items.length ? `Beleg:\n${items.join('\n')}`.slice(0, 1500) : '';
  return { amount, date, merchant, note };
}

// Abschnitt "Beleg" für Formulare. Gibt HTML zurück und eine Steuerung zum Anbinden, Hochladen und Aufräumen.
function belegSection(existing = [], prefill = {}) {
  let kept = [...existing];
  let pending = [];
  const removed = [];
  let root = null;
  const status = (t) => {
    const el = root.querySelector('.beleg-status');
    el.hidden = !t;
    el.textContent = t || '';
  };
  const renderList = () => {
    root.querySelector('.beleg-list').innerHTML = [
      ...kept.map((f) => `<li><button type="button" class="beleg-open" data-a="openfile" data-path="${esc(f.path)}">${esc(f.name)}</button><button type="button" class="beleg-x" data-bel-del="kept" data-path="${esc(f.path)}" aria-label="Entfernen">×</button></li>`),
      ...pending.map((p, i) => `<li><span class="beleg-new">${esc(p.name)} <small>wird beim Speichern hochgeladen</small></span><button type="button" class="beleg-x" data-bel-del="new" data-i="${i}" aria-label="Entfernen">×</button></li>`),
    ].join('');
  };
  const apply = (form, p) => {
    const set = (name, value, force) => {
      const el = form.elements[name];
      if (el && value && (force || !el.value)) el.value = value;
    };
    if (p.amount) set(prefill.amount || 'amount', p.amount.toFixed(2).replace('.', ','), true);
    set(prefill.merchant || 'merchant', p.merchant, false);
    set(prefill.date || 'date', p.date, true);
    if (p.note) {
      const el = form.elements[prefill.note || 'note'];
      if (el) el.value = el.value ? `${el.value}\n${p.note}` : p.note;
    }
  };
  const handle = async (form, files) => {
    for (const file of files) {
      if (file.size > BELEG_MAX) {
        toast(`„${file.name}“ ist größer als 10 MB.`);
        continue;
      }
      pending.push(file);
      renderList();
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (!isPdf && !file.type.startsWith('image/')) continue;
      try {
        status('Beleg wird gelesen …');
        const text = isPdf ? await readPdf(file, (n) => status(`Beleg wird gelesen … ${n} %`)) : await ocrCanvas(await imageToCanvas(file), (n) => status(`Beleg wird gelesen … ${n} %`));
        const p = parseBeleg(text);
        apply(form, p);
        status(p.amount || p.merchant ? `Gelesen: ${[p.amount ? eur.format(p.amount) : '', p.merchant, p.date ? fullDate(p.date) : ''].filter(Boolean).join(' · ')} (bitte prüfen)` : 'Nichts Eindeutiges erkannt. Der Beleg wird trotzdem angehängt.');
      } catch (e) {
        status('Der Beleg konnte nicht gelesen werden. Er wird trotzdem angehängt.');
      }
    }
  };
  return {
    html: `<div class="beleg"><div class="beleg-head"><b>Beleg</b><span>Foto oder PDF, der Betrag wird automatisch gelesen</span></div>
      <div class="beleg-actions">
        <label class="btn small"><input type="file" accept="image/*" capture="environment" hidden data-bel="photo">Foto aufnehmen</label>
        <label class="btn small"><input type="file" accept="image/*,application/pdf" multiple hidden data-bel="file">Foto oder PDF wählen</label>
      </div><p class="hint beleg-status" hidden></p><ul class="beleg-list"></ul></div>`,
    attach() {
      root = $sheet.querySelector('.beleg');
      const form = $sheet.querySelector('form');
      renderList();
      root.addEventListener('change', async (e) => {
        if (!e.target.dataset.bel) return;
        const files = [...e.target.files];
        e.target.value = '';
        await handle(form, files);
      });
      root.addEventListener('click', (e) => {
        const del = e.target.closest('[data-bel-del]');
        if (!del) return;
        if (del.dataset.belDel === 'kept') {
          const f = kept.find((x) => x.path === del.dataset.path);
          kept = kept.filter((x) => x !== f);
          removed.push(f.path);
        } else pending.splice(Number(del.dataset.i), 1);
        renderList();
      });
    },
    // Lädt neue Dateien hoch und liefert die neue Liste (oder null, wenn sich nichts geändert hat).
    async collect() {
      if (!pending.length && !removed.length) return null;
      const uploaded = [];
      for (const f of pending) uploaded.push(await db.uploadFile(f));
      return [...kept, ...uploaded];
    },
    async cleanup() {
      await db.removeFiles(removed).catch(() => {});
    },
  };
}

// ---------- Formular-Sheet ----------
function fieldHTML(f) {
  if (Array.isArray(f)) return `<div class="two">${f.map(fieldHTML).join('')}</div>`;
  const v = esc(f.value ?? '');
  const req = f.required ? 'required' : '';
  let input;
  if (f.type === 'select') {
    input = `<select name="${f.name}" ${req}>${f.options
      .map(([val, label]) => `<option value="${esc(val)}" ${String(f.value ?? '') === String(val) ? 'selected' : ''}>${esc(label)}</option>`)
      .join('')}</select>`;
  } else if (f.type === 'textarea') {
    input = `<textarea name="${f.name}" rows="4" ${req} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}>${v}</textarea>`;
  } else {
    input = `<input name="${f.name}" type="${f.type || 'text'}" value="${v}" ${req} ${f.inputmode ? `inputmode="${f.inputmode}"` : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} autocomplete="off">`;
  }
  return `<label class="field" ${f.showIf ? `data-if="${esc(f.showIf)}"` : ''}><span>${esc(f.label)}</span>${input}</label>`;
}

// Schließt das Sheet mit Animation.
function closeSheet() {
  if (!$sheet.open || $sheet.classList.contains('closing')) return;
  $sheet.classList.add('closing');
  setTimeout(() => {
    $sheet.close();
    $sheet.classList.remove('closing');
  }, 250);
}

// Blatt nur zum Ansehen, ohne Eingabefelder.
function openInfo(title, html) {
  $sheet.innerHTML = `<div class="grab"></div><h3>${esc(title)}</h3>${html}<div class="btnrow"><button type="button" class="btn grow" data-s="cancel">Schließen</button></div>`;
  $sheet.querySelector('[data-s="cancel"]').onclick = () => closeSheet();
  $sheet.showModal();
}

function openSheet({ title, text, html = '', fields = [], saveLabel = 'Speichern', deleteLabel = 'Löschen', onSave, onDelete }) {
  $sheet.innerHTML = `<form><div class="grab"></div><h3>${esc(title)}</h3>${text ? `<p class="hint">${esc(text)}</p>` : ''}${html}${fields.map(fieldHTML).join('')}
    <div class="btnrow">
      ${onDelete ? `<button type="button" class="btn danger" data-s="del">${esc(deleteLabel)}</button>` : ''}
      <button type="button" class="btn" data-s="cancel">Abbrechen</button>
      <button class="btn primary grow">${esc(saveLabel)}</button>
    </div></form>`;
  const form = $sheet.querySelector('form');
  // Felder mit data-if="feld=wert" (oder "feld!=wert") sind nur sichtbar, solange die Bedingung gilt.
  // Mehrere Bedingungen: "a&b" (alle) oder "a|b" (eine).
  const syncVisibility = () => {
    for (const el of form.querySelectorAll('[data-if]')) {
      // "a|b" = eine der Bedingungen genügt, "a&b" = alle müssen gelten.
      const test = (cond) => {
        const m = cond.match(/^(.+?)(!?=)(.*)$/);
        const current = form.elements[m[1]]?.value;
        return m[2] === '=' ? current === m[3] : current !== m[3];
      };
      el.hidden = !el.dataset.if.split('|').some((alt) => alt.split('&').every(test));
      for (const c of el.querySelectorAll('input, select, textarea')) c.disabled = el.hidden;
    }
  };
  form.addEventListener('change', syncVisibility);
  syncVisibility();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const values = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim() === '' ? null : String(v).trim()]));
    if ((await onSave(values)) !== false) closeSheet();
  };
  $sheet.querySelector('[data-s="cancel"]').onclick = () => closeSheet();
  if (onDelete) {
    $sheet.querySelector('[data-s="del"]').onclick = async () => {
      if ((await onDelete()) !== false) closeSheet();
    };
  }
  $sheet.showModal();
}
$sheet.addEventListener('click', (e) => {
  if (e.target === $sheet) closeSheet();
});

// Auswahlfeld "Kalender" für Formulare. Über "+ Neuer Kalender" lässt sich direkt im Formular
// ein Kalender mit Name und Farbe anlegen; die beiden Zusatzfelder erscheinen nur dann.
const NEW_CAL = '__new__';
function calendarField(value) {
  const known = state.calendars.some((c) => c.id === value);
  const used = new Set(state.calendars.map((c) => c.color));
  const nextColor = (CAL_COLORS.find(([c]) => !used.has(c)) || CAL_COLORS[0])[0];
  return [
    {
      name: 'calendar_id',
      label: 'Kalender',
      type: 'select',
      value: known ? value : '',
      options: [['', 'Ohne Kalender'], ...state.calendars.map((c) => [c.id, c.name]), [NEW_CAL, '+ Neuer Kalender …']],
    },
    [
      { name: 'new_cal_name', label: 'Name des neuen Kalenders', placeholder: 'z. B. Privat', showIf: `calendar_id=${NEW_CAL}` },
      { name: 'new_cal_color', label: 'Farbe', type: 'select', value: nextColor, options: CAL_COLORS, showIf: `calendar_id=${NEW_CAL}` },
    ],
  ];
}

function newCalendarMissingName(v) {
  if (v.calendar_id !== NEW_CAL || v.new_cal_name) return false;
  toast('Bitte einen Namen für den neuen Kalender eingeben.');
  return true;
}

// Legt bei Bedarf den neuen Kalender an und liefert die Formularwerte mit echter calendar_id zurück.
async function resolveCalendar({ new_cal_name, new_cal_color, ...v }) {
  if (v.calendar_id === NEW_CAL) {
    const cal = await db.insert('calendars', { name: new_cal_name, color: new_cal_color });
    v.calendar_id = cal.id;
  }
  return v;
}

function calendarForm(cal) {
  const used = new Set(state.calendars.map((c) => c.color));
  const nextColor = (CAL_COLORS.find(([c]) => !used.has(c)) || CAL_COLORS[0])[0];
  openSheet({
    title: cal ? 'Kalender bearbeiten' : 'Neuer Kalender',
    text: cal ? 'Beim Löschen bleiben die Termine erhalten, sie gehören dann zu keinem Kalender mehr.' : '',
    fields: [
      { name: 'name', label: 'Bezeichnung', required: true, value: cal?.name, placeholder: 'z. B. Privat, Arbeit, Uni' },
      { name: 'color', label: 'Farbe', type: 'select', value: cal?.color || nextColor, options: CAL_COLORS },
    ],
    onSave: (v) => run(() => (cal ? db.update('calendars', cal.id, v) : db.insert('calendars', v)), 'Gespeichert'),
    onDelete: cal && (() => run(() => db.remove('calendars', cal.id), 'Gelöscht')),
  });
}

function eventForm(ev) {
  openSheet({
    title: ev ? 'Termin bearbeiten' : 'Neuer Termin',
    fields: [
      { name: 'title', label: 'Titel', required: true, value: ev?.title },
      [
        { name: 'date', label: 'Von', type: 'date', required: true, value: ev?.date || state.selDate },
        { name: 'end_date', label: 'Bis (optional)', type: 'date', value: ev?.end_date },
      ],
      [
        { name: 'start_time', label: 'Beginn', type: 'time', value: ev?.start_time?.slice(0, 5) },
        { name: 'end_time', label: 'Ende', type: 'time', value: ev?.end_time?.slice(0, 5) },
      ],
      ...calendarField(ev ? ev.calendar_id : state.lastCal),
      // Beim Bearbeiten: Kalender nur für diesen Termin oder für alle Termine mit demselben Titel setzen
      // (z. B. alle Termine einer importierten Serie).
      ...(ev
        ? [
            {
              name: 'scope',
              label: 'Kalender zuweisen für',
              type: 'select',
              value: 'one',
              options: [
                ['one', 'Nur diesen Termin'],
                ['all', `Alle Termine „${ev.title}“`],
                ['none', 'Alle Termine ohne Kalender'],
              ],
            },
          ]
        : []),
      { name: 'note', label: 'Notiz', value: ev?.note },
    ],
    onSave: ({ scope, ...raw }) => {
      if (raw.end_date && raw.end_date < raw.date) {
        toast('„Bis“ liegt vor „Von“.');
        return false;
      }
      if (raw.end_date === raw.date) raw.end_date = null;
      if (newCalendarMissingName(raw)) return false;
      return run(async () => {
        const v = await resolveCalendar(raw);
        state.lastCal = v.calendar_id;
        if (ev) await db.update('events', ev.id, v);
        else await db.insert('events', v);
        if (ev && scope === 'all') await db.updateWhere('events', 'title', ev.title, { calendar_id: v.calendar_id });
        if (ev && scope === 'none' && v.calendar_id) await db.updateWhere('events', 'calendar_id', null, { calendar_id: v.calendar_id });
        state.selDate = v.date;
        state.calMonth = monthStart(parseISO(v.date));
      }, 'Gespeichert');
    },
    onDelete: ev && (() => run(() => db.remove('events', ev.id), 'Gelöscht')),
  });
}

function listForm(list) {
  const used = new Set(state.todoLists.map((l) => l.color));
  const nextColor = (CAL_COLORS.find(([c]) => !used.has(c)) || CAL_COLORS[0])[0];
  openSheet({
    title: list ? 'Liste bearbeiten' : 'Neue Liste',
    text: list ? 'Beim Löschen bleiben die To-Dos erhalten, sie gehören dann zu keiner Liste mehr.' : 'Zum Beispiel Uni, Privat, Arbeit oder Wichtig.',
    fields: [
      { name: 'name', label: 'Bezeichnung', required: true, value: list?.name, placeholder: 'z. B. Uni, Wichtig, Freizeit' },
      { name: 'color', label: 'Farbe', type: 'select', value: list?.color || nextColor, options: CAL_COLORS },
    ],
    onSave: (v) =>
      run(async () => {
        if (list) await db.update('todo_lists', list.id, v);
        else state.listFilter = (await db.insert('todo_lists', v)).id;
      }, 'Gespeichert'),
    onDelete:
      list &&
      (() =>
        run(async () => {
          await db.remove('todo_lists', list.id);
          if (state.listFilter === list.id) state.listFilter = 'alle';
        }, 'Gelöscht')),
  });
}

function todoForm(td) {
  openSheet({
    title: td ? 'To-Do bearbeiten' : 'Neues To-Do',
    fields: [
      { name: 'title', label: 'Was ist zu tun?', required: true, value: td?.title },
      [
        { name: 'priority', label: 'Priorität', type: 'select', value: td?.priority || 'mittel', options: Object.entries(PRIO_LABEL) },
        { name: 'due_date', label: 'Fällig am', type: 'date', value: td?.due_date },
      ],
      ...(state.todoLists.length
        ? [{ name: 'list_id', label: 'Liste', type: 'select', value: (td ? listOf(td)?.id : state.todoLists.find((l) => l.id === state.listFilter)?.id) || '', options: [['', 'Keine Liste'], ...state.todoLists.map((l) => [l.id, l.name])] }]
        : []),
      { name: 'due_time', label: 'Uhrzeit (optional)', type: 'time', value: td?.due_time?.slice(0, 5) },
      { name: 'note', label: 'Notiz (optional)', type: 'textarea', value: td?.note, placeholder: 'Details, Links, woran du denken willst …' },
    ],
    onSave: (v) => {
      // Eine Uhrzeit ohne Datum hat keinen Bezugstag, deshalb gilt sie für heute.
      if (v.due_time && !v.due_date) v.due_date = today();
      return run(() => (td ? db.update('todos', td.id, v) : db.insert('todos', { ...v, done: false })), 'Gespeichert');
    },
    onDelete: td && (() => run(() => db.remove('todos', td.id), 'Gelöscht')),
  });
}

// Kategorie-Auswahl je nach Art: bei Ausgabe die Ausgaben-Kategorien, bei Einnahme die Einnahme-Kategorien.
// Beide Felder heißen "category"; gespeichert wird nur das gerade sichtbare.
function categoryFields(type, value) {
  const isInc = type === 'einnahme';
  const list = (base, own) => {
    const l = [...base];
    if (own && value && !l.includes(value)) l.unshift(value);
    return [['', 'Ohne Kategorie'], ...l.map((c) => [c, c])];
  };
  return [
    { name: 'category', label: 'Kategorie', type: 'select', value: isInc ? '' : value || '', options: list(state.categories, !isInc), showIf: 'type=ausgabe' },
    { name: 'category', label: 'Kategorie', type: 'select', value: isInc ? value || '' : '', options: list(state.incomeCategories, isInc), showIf: 'type=einnahme' },
  ];
}

// Auswahl "Konto": nur genutzte Konten (das aktuell gewählte bleibt auch dann sichtbar, wenn es nicht mehr genutzt wird).
function accountField(selected) {
  if (!state.accounts.length) return [];
  const opts = state.accounts.filter((a) => a.active || a.id === selected).map((a) => [a.id, a.name]);
  return [{ name: 'account_id', label: 'Konto', type: 'select', value: selected || '', options: [['', 'Kein Konto'], ...opts] }];
}

// Konto-Auswahl für Buchungen. Bei "Umbuchung" gibt es "Von Konto" und "Nach Konto", sonst ein Feld "Konto".
// Beide "account_id"-Felder gehören zusammen; gespeichert wird nur das sichtbare.
function txAccountFields(tx, defAcc) {
  if (!state.accounts.length) return [];
  const isTransfer = tx?.type === 'umbuchung';
  const from = isTransfer ? tx.account_id : tx ? tx.account_id : defAcc;
  const defFrom = state.accounts.find((a) => a.active && a.kind === 'giro')?.id || defAcc;
  const defTo = state.accounts.find((a) => a.active && a.kind === 'kredit' && a.id !== defFrom)?.id || '';
  const opts = (sel) => state.accounts.filter((a) => a.active || a.id === sel).map((a) => [a.id, a.name]);
  const fromSel = isTransfer ? from : defFrom;
  const toSel = isTransfer ? tx.to_account_id : defTo;
  return [
    { name: 'account_id', label: 'Konto', type: 'select', value: tx ? from : defAcc, options: [['', 'Kein Konto'], ...opts(from)], showIf: 'type!=umbuchung' },
    [
      { name: 'account_id', label: 'Von Konto', type: 'select', value: fromSel || '', options: [['', 'Bitte wählen'], ...opts(fromSel)], showIf: 'type=umbuchung' },
      { name: 'to_account_id', label: 'Nach Konto', type: 'select', value: toSel || '', options: [['', 'Bitte wählen'], ...opts(toSel)], showIf: 'type=umbuchung' },
    ],
  ];
}

function txForm(tx, preset = {}) {
  const beleg = belegSection(tx?.attachments || []);
  const inMonth = iso(monthStart(state.finMonth)) === iso(monthStart(new Date()));
  const defAcc = preset.acc || state.accounts.find((a) => a.id === state.lastAcc && a.active)?.id || state.accounts.find((a) => a.active)?.id || '';
  const type0 = tx?.type || preset.type || 'ausgabe';
  openSheet({
    title: tx ? 'Buchung bearbeiten' : 'Neue Buchung',
    text: tx?.type === 'umbuchung' ? 'Eine Umbuchung verschiebt Geld zwischen deinen Konten. Sie zählt nicht als Einnahme oder Ausgabe.' : '',
    html: beleg.html,
    fields: [
      [
        { name: 'type', label: 'Art', type: 'select', value: type0, options: [['ausgabe', 'Ausgabe'], ['einnahme', 'Einnahme'], ['umbuchung', 'Umbuchung (zwischen Konten)']] },
        { name: 'amount', label: 'Betrag (€)', inputmode: 'decimal', placeholder: '0,00', value: tx ? String(tx.amount).replace('.', ',') : '' },
      ],
      [
        { name: 'currency', label: 'Währung', type: 'select', value: tx?.currency || 'EUR', options: currencyOptions(tx?.currency), showIf: 'type!=umbuchung' },
        { name: 'foreign_amount', label: 'Betrag in Fremdwährung', inputmode: 'decimal', placeholder: '0', value: tx?.foreign_amount ? String(tx.foreign_amount).replace('.', ',') : '', showIf: 'currency!=EUR&type!=umbuchung' },
      ],
      ...categoryFields(type0, tx?.category),
      ...txAccountFields(tx, defAcc),
      { name: 'merchant', label: 'Händler / Bezeichnung', value: tx?.merchant, placeholder: 'z. B. Kartenausgleich' },
      // Neu: einmalig oder wiederkehrend (z. B. Gehalt) mit Zeitraum. "Bis" leer = unbefristet.
      ...(tx
        ? []
        : [
            {
              name: 'repeat',
              label: 'Wiederholung',
              type: 'select',
              value: '0',
              options: [['0', 'Nur dieser Monat (einmalig)'], ['1', 'Jeden Monat'], ['3', 'Jedes Quartal'], ['12', 'Jedes Jahr']],
              showIf: 'type!=umbuchung',
            },
          ]),
      { name: 'date', label: 'Datum', type: 'date', required: true, value: tx?.date || (inMonth ? today() : iso(state.finMonth)), showIf: tx ? '' : 'repeat=0|type=umbuchung' },
      ...(tx
        ? []
        : [
            [
              { name: 'start_date', label: 'Von', type: 'date', required: true, value: inMonth ? today() : iso(state.finMonth), showIf: 'repeat!=0&type!=umbuchung' },
              { name: 'end_date', label: 'Bis (leer = unbefristet)', type: 'date', showIf: 'repeat!=0&type!=umbuchung' },
            ],
          ]),
      { name: 'note', label: 'Notiz', type: 'textarea', value: tx?.note },
    ],
    onSave: (v) => {
      const cur = v.type === 'umbuchung' ? 'EUR' : v.currency || 'EUR';
      let amount = parseAmount(v.amount);
      let foreign = null;
      if (cur !== 'EUR') {
        // Fremdwährung: Euro-Betrag aus Kurs berechnen, wenn er leer ist oder der Fremdbetrag geändert wurde.
        foreign = parseForeign(v.foreign_amount);
        if (foreign === null) {
          toast(`Bitte den Betrag in ${cur} eingeben.`);
          return false;
        }
        const changed = tx && Number(tx.foreign_amount) !== foreign && amount === Number(tx.amount);
        if (amount === null || changed) {
          const rate = Number(state.rates[cur]);
          if (!rate) {
            toast(`Für ${cur} fehlt der Kurs. Trage ihn unter Mehr → Währungen ein oder gib den Euro-Betrag selbst ein.`);
            return false;
          }
          amount = Math.round((foreign / rate) * 100) / 100;
        }
      }
      if (amount === null) {
        toast('Bitte einen gültigen Betrag eingeben.');
        return false;
      }
      if (v.type === 'umbuchung') {
        if (!v.account_id || !v.to_account_id || v.account_id === v.to_account_id) {
          toast('Bitte zwei verschiedene Konten wählen.');
          return false;
        }
      } else if (v.account_id) state.lastAcc = v.account_id;
      // Wiederkehrend: wird als fester Posten gespeichert und zählt in jedem fälligen Monat mit.
      if (!tx && v.repeat && v.repeat !== '0') {
        if (v.end_date && v.end_date < v.start_date) {
          toast('„Bis“ liegt vor „Von“.');
          return false;
        }
        const rec = {
          name: v.merchant || v.category || (v.type === 'einnahme' ? 'Einnahme' : 'Ausgabe'),
          type: v.type,
          amount,
          category: v.category,
          account_id: v.account_id ?? null,
          interval_months: Number(v.repeat),
          start_date: v.start_date,
          end_date: v.end_date,
        };
        return run(async () => {
          const att = await beleg.collect();
          if (att) rec.attachments = att;
          await db.insert('recurring', rec);
          await beleg.cleanup();
          state.finView = 'planung';
        }, v.type === 'einnahme' ? 'Feste Einnahme gespeichert' : 'Feste Ausgabe gespeichert');
      }
      const { repeat, start_date, end_date, ...single } = v;
      const row = { ...single, amount, currency: cur, foreign_amount: foreign };
      // Umbuchung: Zielkonto, keine Kategorie. Sonst Zielkonto leeren (z. B. nach dem Umstellen der Art).
      row.to_account_id = v.type === 'umbuchung' ? v.to_account_id : null;
      if (v.type === 'umbuchung') row.category = null;
      return run(async () => {
        const att = await beleg.collect();
        if (att) row.attachments = att;
        if (tx) await db.update('transactions', tx.id, row);
        else await db.insert('transactions', { ...row, source: 'manuell' });
        await beleg.cleanup();
        state.finMonth = monthStart(parseISO(v.date));
      }, 'Gespeichert');
    },
    onDelete: tx && (() => run(async () => {
      await db.remove('transactions', tx.id);
      await db.removeFiles((tx.attachments || []).map((f) => f.path)).catch(() => {});
    }, 'Gelöscht')),
  });
  beleg.attach();
}

// Betrag eines festen Postens nur für einen Monat ändern (z. B. Weihnachtsgeld obendrauf).
// Der nächste Monat läuft mit dem normalen Betrag weiter.
function recMonthForm(rec, ym) {
  if (!rec) return;
  const monthDate = parseISO(`${ym}-01`);
  const monthKey = iso(monthDate);
  const label = monthDate.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  const ov = state.overrides.find((o) => o.recurring_id === rec.id && String(o.month).slice(0, 7) === ym);
  const base = Number(rec.amount);
  const current = ov ? Number(ov.amount) : base;
  const income = rec.type === 'einnahme';
  openSheet({
    title: `${rec.name} · ${label}`,
    text: `Normaler Betrag: ${eur.format(base)}. Was du hier einträgst, gilt nur für ${label}. Ab dem nächsten Monat läuft wieder der normale Betrag.`,
    html: `<button type="button" class="btn small" style="margin:0 0 14px" data-a="editrec" data-id="${rec.id}">Für alle Monate ändern</button>`,
    fields: [
      { name: 'amount', label: income ? `Betrag in ${label} (€), inkl. Extra` : `Betrag in ${label} (€)`, required: true, inputmode: 'decimal', value: String(current).replace('.', ',') },
      ...(income ? [{ name: 'extra', label: 'Oder: Extra obendrauf (€), z. B. Weihnachtsgeld', inputmode: 'decimal', placeholder: '0,00' }] : []),
    ],
    saveLabel: 'Für diesen Monat speichern',
    deleteLabel: 'Zurücksetzen',
    onSave: (v) => {
      let amount = parseAmount(v.amount);
      const extra = v.extra ? parseAmount(v.extra) : null;
      if (extra !== null && extra > 0) amount = Math.round((base + extra) * 100) / 100;
      if (amount === null) {
        toast('Bitte einen gültigen Betrag eingeben.');
        return false;
      }
      return run(async () => {
        if (state.overridesMissing) throw new Error('Die Monatsanpassung braucht eine kleine Datenbank-Erweiterung: supabase/migration-monatsanpassung.sql im Supabase SQL Editor ausführen.');
        if (amount === base) {
          if (ov) await db.remove('recurring_overrides', ov.id);
        } else if (ov) await db.update('recurring_overrides', ov.id, { amount });
        else await db.insert('recurring_overrides', { recurring_id: rec.id, month: monthKey, amount });
      }, `Gilt nur für ${label}`);
    },
    onDelete: ov && (() => run(() => db.remove('recurring_overrides', ov.id), 'Zurückgesetzt')),
  });
}
function recForm(rec, presetType) {
  const beleg = belegSection(rec?.attachments || [], { merchant: 'name' });
  const type = rec?.type || presetType || 'ausgabe';
  const income = type === 'einnahme';
  const defAcc = rec ? rec.account_id : state.accounts.find((a) => a.active && a.kind === 'giro')?.id || state.accounts.find((a) => a.active)?.id || '';
  openSheet({
    title: income ? (rec ? 'Feste Einnahme bearbeiten' : 'Neue feste Einnahme') : rec ? 'Feste Ausgabe bearbeiten' : 'Neue feste Ausgabe',
    text: income
      ? '„Bis“ ist der letzte Tag, an dem du diese Einnahme bekommst, z. B. bis zum Jobwechsel. Ohne „Bis“ läuft sie unbefristet. Eine neue Stelle trägst du als weitere Einnahme mit „Von“ ein.'
      : 'Mit „Bis“ endet die Ausgabe an diesem Tag und fällt danach automatisch weg. Ohne „Bis“ läuft sie unbefristet.',
    html: beleg.html,
    fields: [
      { name: 'name', label: 'Bezeichnung', required: true, value: rec?.name, placeholder: income ? 'z. B. Gehalt, Kindergeld' : 'z. B. Netflix, Miete, Handyvertrag' },
      [
        { name: 'type', label: 'Art', type: 'select', value: type, options: [['ausgabe', 'Ausgabe'], ['einnahme', 'Einnahme']] },
        { name: 'amount', label: 'Betrag (€)', required: true, inputmode: 'decimal', placeholder: '0,00', value: rec ? String(rec.amount).replace('.', ',') : '' },
      ],
      [
        { name: 'interval_months', label: 'Rhythmus', type: 'select', value: rec?.interval_months || 1, options: Object.entries(INTERVALS) },
      ],
      ...categoryFields(type, rec ? rec.category : !income && state.categories.includes('Abo') ? 'Abo' : income && state.incomeCategories.includes('Gehalt') ? 'Gehalt' : ''),
      ...accountField(defAcc),
      [
        { name: 'start_date', label: 'Von', type: 'date', required: true, value: rec?.start_date || today() },
        { name: 'end_date', label: 'Bis (leer = unbefristet)', type: 'date', value: rec?.end_date },
      ],
    ],
    onSave: (v) => {
      const amount = parseAmount(v.amount);
      if (amount === null) {
        toast('Bitte einen gültigen Betrag eingeben.');
        return false;
      }
      if (v.end_date && v.end_date < v.start_date) {
        toast('„Bis“ liegt vor „Von“.');
        return false;
      }
      const row = { ...v, amount, interval_months: Number(v.interval_months) };
      return run(async () => {
        const att = await beleg.collect();
        if (att) row.attachments = att;
        await (rec ? db.update('recurring', rec.id, row) : db.insert('recurring', row));
        await beleg.cleanup();
      }, 'Gespeichert');
    },
    onDelete: rec && (() => run(async () => {
      await db.remove('recurring', rec.id);
      await db.removeFiles((rec.attachments || []).map((f) => f.path)).catch(() => {});
    }, 'Gelöscht')),
  });
  beleg.attach();
}

// Kontostand: "12.345,67", bei anderen Konten auch mit Minus (Dispo).
function parseBalance(str) {
  const neg = /[-−–]/.test(String(str));
  const n = parseAmount(String(str).replace(/[-−–]/g, ''));
  return n === null ? null : neg ? -n : n;
}

function accForm(acc) {
  const cur = acc ? balancesNow().get(acc.id) : null;
  const shown = acc ? (acc.kind === 'kredit' ? Math.abs(cur.value) : cur.value) : '';
  openSheet({
    title: acc ? 'Konto bearbeiten' : 'Neues Konto',
    text: `${
      acc
        ? `Aktuell berechnet: ${eur.format(cur.value)}. Das ist dein Eintrag vom ${fullDate(acc.balance_date)} (${eur.format(cur.base)}) plus alle Buchungen und fälligen festen Posten seitdem. `
        : 'Gib den Stand ein, den dein Konto jetzt hat. Ab dann rechnet die App neue Buchungen automatisch dazu. '
    }Weicht der Betrag von deiner Bank ab, trage hier den richtigen ein. Bei einer Kreditkarte gibst du das Limit und den noch verfügbaren Betrag ein.`,
    fields: [
      { name: 'name', label: 'Bezeichnung', required: true, value: acc?.name, placeholder: 'z. B. ING, Trade Republic' },
      [
        { name: 'kind', label: 'Art', type: 'select', value: acc?.kind || 'giro', options: Object.entries(KINDS) },
        { name: 'active', label: 'Wird genutzt', type: 'select', value: acc && !acc.active ? '0' : '1', options: [['1', 'Ja'], ['0', 'Nein']] },
      ],
      { name: 'credit_limit', label: 'Kreditlimit (€)', showIf: 'kind=kredit', inputmode: 'decimal', placeholder: '6000', value: acc?.credit_limit ? String(acc.credit_limit).replace('.', ',') : '' },
      [
        { name: 'balance', label: 'Kontostand (€)', required: true, showIf: 'kind!=kredit', placeholder: '0,00', value: acc ? String(shown).replace('.', ',') : '' },
        { name: 'avail', label: 'Noch verfügbar (€)', required: true, showIf: 'kind=kredit', inputmode: 'decimal', placeholder: '0,00', value: acc && acc.credit_limit ? String(Math.round((Number(acc.credit_limit) + cur.value) * 100) / 100).replace('.', ',') : '' },
        { name: 'balance_date', label: 'Stand vom', type: 'date', value: today() },
      ],
    ],
    onSave: (v) => {
      let balance;
      let limit = null;
      if (v.kind === 'kredit') {
        // Kreditkarte: Limit und noch verfügbarer Betrag; intern wird der genutzte Betrag als Minus gespeichert.
        limit = parseAmount(v.credit_limit);
        const avail = parseAmount(v.avail);
        if (limit === null || avail === null) {
          toast('Bitte Kreditlimit und verfügbaren Betrag eingeben.');
          return false;
        }
        balance = -(limit - avail);
      } else {
        balance = parseBalance(v.balance);
        if (balance === null) {
          toast('Bitte einen gültigen Kontostand eingeben.');
          return false;
        }
      }
      // Ändert sich der Betrag nicht (z. B. nur der Name), bleibt der alte Eintrag samt Datum bestehen.
      const unchanged = acc && acc.balance_date && Math.abs(balance - cur.value) < 0.005;
      const row = { name: v.name, kind: v.kind, active: v.active === '1', credit_limit: limit };
      if (!unchanged) Object.assign(row, { balance, balance_date: v.balance_date || today(), balance_set_at: new Date().toISOString() });
      return run(() => (acc ? db.update('accounts', acc.id, row) : db.insert('accounts', row)), 'Gespeichert');
    },
    onDelete: acc && (() => run(() => db.remove('accounts', acc.id), 'Gelöscht')),
  });
}

// Benennt eine Kategorie um. Bestehende Buchungen und feste Posten werden mit umbenannt.
// Der alte Name bleibt als Alias gespeichert, damit der Apple-Pay-Kurzbefehl weiter funktioniert.
async function doRename(old, name) {
  const cats = state.categories.map((c) => (c === old ? name : c));
  const aliases = { ...state.aliases };
  for (const k of Object.keys(aliases)) if (aliases[k] === old) aliases[k] = name;
  aliases[old] = name;
  await db.saveSettings({ categories: cats, category_aliases: aliases });
  await db.updateWhere('transactions', 'category', old, { category: name });
  await db.updateWhere('recurring', 'category', old, { category: name });
  state.categories = cats;
  state.aliases = aliases;
}

function renameCategory(i, k = 'exp') {
  if (k === 'inc') return renameIncomeCategory(i);
  const old = state.categories[i];
  openSheet({
    title: 'Kategorie umbenennen',
    text: 'Der Apple-Pay-Kurzbefehl darf den alten Namen weiter senden, er wird automatisch in den neuen umgewandelt.',
    fields: [{ name: 'name', label: 'Name', required: true, value: old }],
    onSave: (v) => {
      const name = v.name.trim();
      if (name === old) return true;
      if (state.categories.includes(name)) {
        toast('Diese Kategorie gibt es schon.');
        return false;
      }
      return run(() => doRename(old, name), 'Umbenannt');
    },
  });
}

// Einnahme-Kategorien: Umbenennen ändert auch bestehende Buchungen und feste Posten mit diesem Namen.
function renameIncomeCategory(i) {
  const old = state.incomeCategories[i];
  openSheet({
    title: 'Kategorie umbenennen',
    fields: [{ name: 'name', label: 'Name', required: true, value: old }],
    onSave: (v) => {
      const name = v.name.trim();
      if (name === old) return true;
      if (state.incomeCategories.includes(name)) {
        toast('Diese Kategorie gibt es schon.');
        return false;
      }
      return run(async () => {
        await db.saveSettings({ income_categories: state.incomeCategories.map((c, j) => (j === i ? name : c)) });
        await db.updateWhere('transactions', 'category', old, { category: name });
        await db.updateWhere('recurring', 'category', old, { category: name });
      }, 'Umbenannt');
    },
  });
}

// Führt die Umbenennungen aus config.js (CATEGORY_RENAMES) aus, sobald der alte Name noch vorkommt.
async function applyConfigRenames() {
  let changed = false;
  for (const [old, name] of Object.entries(CATEGORY_RENAMES)) {
    if (!state.categories.includes(old) || state.categories.includes(name)) continue;
    await doRename(old, name);
    changed = true;
  }
  return changed;
}

// Vorschläge: Standard-Kategorien, die es (dem Namen nach) noch nicht gibt.
const catKey = (c) => c.toLowerCase().replace(/[^a-zäöüß]/g, '').slice(0, 6);
function suggestedCategories() {
  const have = new Set(state.categories.map(catKey));
  return DEFAULT_CATEGORIES.filter((c) => !have.has(catKey(c)));
}

// ---------- Kalender-Import (.ics) ----------
const icsUnescape = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function parseIcsDate(v) {
  const m = v.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined) return { d: new Date(+y, mo - 1, +d), allDay: true };
  // "Z" = Weltzeit, wird in die Ortszeit des Geräts umgerechnet. Sonst gilt die Uhrzeit wie angegeben.
  return { d: z ? new Date(Date.UTC(+y, mo - 1, +d, +h, +mi, +(s || 0))) : new Date(+y, mo - 1, +d, +h, +mi), allDay: false };
}

function parseICS(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out = [];
  let cur = null;
  let nested = 0;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      cur = { exdates: [] };
      nested = 0;
      continue;
    }
    if (!cur) continue;
    if (line === 'END:VEVENT') {
      if (cur.start) out.push(cur);
      cur = null;
      continue;
    }
    if (line.startsWith('BEGIN:')) nested++;
    else if (line.startsWith('END:')) nested--;
    else if (!nested) {
      const m = line.match(/^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*))*):(.*)$/);
      if (!m) continue;
      const name = m[1].toUpperCase();
      const val = m[3];
      if (name === 'SUMMARY') cur.title = icsUnescape(val).trim();
      else if (name === 'DESCRIPTION') cur.desc = icsUnescape(val).trim();
      else if (name === 'LOCATION') cur.loc = icsUnescape(val).trim();
      else if (name === 'UID') cur.uid = val;
      else if (name === 'DTSTART') cur.start = parseIcsDate(val);
      else if (name === 'DTEND') cur.end = parseIcsDate(val);
      else if (name === 'RRULE') cur.rrule = val;
      else if (name === 'RECURRENCE-ID') cur.overrides = parseIcsDate(val);
      else if (name === 'STATUS' && val.trim() === 'CANCELLED') cur.cancelled = true;
      else if (name === 'EXDATE') {
        for (const v of val.split(',')) {
          const d = parseIcsDate(v);
          if (d) cur.exdates.push(iso(d.d));
        }
      }
    }
  }
  // Einzeln geänderte Termine einer Serie ersetzen den ursprünglichen Serientermin.
  for (const ev of out) {
    if (!ev.overrides) continue;
    const master = out.find((x) => x.uid === ev.uid && x.rrule);
    if (master) master.exdates.push(iso(ev.overrides.d));
  }
  return out;
}

// Liefert die Starttermine einer Serie. Seltene, komplexe Regeln (z. B. "jeder 2. Dienstag im Monat")
// werden nicht aufgelöst; dann kommt nur der erste Termin zurück.
function icsOccurrences(ev, horizon) {
  const start = ev.start.d;
  if (!ev.rrule) return { dates: [start], simplified: false };
  const r = Object.fromEntries(ev.rrule.split(';').map((p) => p.split('=')));
  const byday = (r.BYDAY || '').split(',').filter(Boolean);
  const supported = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.FREQ);
  if (!supported || r.BYSETPOS || byday.some((x) => /\d/.test(x)) || (byday.length && !['DAILY', 'WEEKLY'].includes(r.FREQ))) {
    return { dates: [start], simplified: true };
  }
  const interval = Math.max(1, +r.INTERVAL || 1);
  const count = r.COUNT ? +r.COUNT : Infinity;
  const until = r.UNTIL ? parseIcsDate(r.UNTIL) : null;
  let end = horizon;
  if (until) {
    const u = new Date(until.d.getFullYear(), until.d.getMonth(), until.d.getDate(), 23, 59, 59);
    if (u < end) end = u;
  }
  const DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const [Y, M, D] = [start.getFullYear(), start.getMonth(), start.getDate()];
  const at = (y, m, d) => new Date(y, m, d, start.getHours(), start.getMinutes());
  const dates = [];
  const done = (d) => d > end || dates.length >= count;
  if (r.FREQ === 'DAILY') {
    for (let i = 0; i < 5000; i++) {
      const d = at(Y, M, D + i * interval);
      if (done(d)) break;
      if (!byday.length || byday.includes(DOW[d.getDay()])) dates.push(d);
    }
  } else if (r.FREQ === 'WEEKLY') {
    const days = byday.length ? byday.map((x) => DOW.indexOf(x)) : [start.getDay()];
    const monday = D - ((start.getDay() + 6) % 7);
    outer: for (let w = 0; w < 2000; w++) {
      for (let off = 0; off < 7; off++) {
        const d = at(Y, M, monday + w * 7 * interval + off);
        if (d < start) continue;
        if (done(d)) break outer;
        if (days.includes(d.getDay())) dates.push(d);
      }
    }
  } else {
    const step = r.FREQ === 'MONTHLY' ? interval : interval * 12;
    for (let i = 0; i < 2000; i++) {
      const d = at(Y, M + i * step, D);
      if (done(d)) break;
      if (d.getDate() === D) dates.push(d); // z. B. der 31. existiert nicht in jedem Monat
    }
  }
  return { dates, simplified: false };
}

function icsToRows(text) {
  const horizon = new Date();
  horizon.setFullYear(horizon.getFullYear() + 2);
  const rows = [];
  let simplified = 0;
  for (const ev of parseICS(text)) {
    if (ev.cancelled) continue;
    const occ = icsOccurrences(ev, horizon);
    if (occ.simplified) simplified++;
    const durMs = ev.end ? ev.end.d - ev.start.d : 0;
    const note = [ev.loc, ev.desc].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 300) || null;
    const title = (ev.title || '(Ohne Titel)').slice(0, 200);
    for (const d of occ.dates) {
      if (ev.exdates.includes(iso(d))) continue;
      if (ev.start.allDay) {
        // Mehrtägige ganztägige Termine (z. B. Urlaub) werden als ein Termin mit Von/Bis eingetragen.
        const days = Math.max(1, Math.round(durMs / 864e5) || 1);
        const last = days > 1 ? iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days - 1)) : null;
        rows.push({ title, date: iso(d), end_date: last, start_time: null, end_time: null, note });
      } else {
        const e = new Date(d.getTime() + durMs);
        rows.push({ title, date: iso(d), end_date: null, start_time: hm(d), end_time: durMs > 0 && iso(e) === iso(d) ? hm(e) : null, note });
      }
    }
  }
  return { rows, simplified };
}

async function importICS(file) {
  if (!file) return;
  try {
    const { rows, simplified } = icsToRows(await file.text());
    if (!rows.length) return toast('In der Datei wurden keine Termine gefunden.');
    const key = (r) => `${r.title}|${r.date}|${(r.start_time || '').slice(0, 5)}`;
    const have = new Set((await db.listAll('events')).map(key));
    const fresh = [];
    for (const r of rows) {
      const k = key(r);
      if (have.has(k)) continue;
      have.add(k);
      fresh.push(r);
    }
    if (!fresh.length) return toast('Alle Termine aus der Datei sind schon vorhanden.');
    const skipped = rows.length - fresh.length;
    const info = [
      skipped ? `${skipped} sind schon vorhanden und werden übersprungen.` : '',
      'Serientermine werden bis zwei Jahre in die Zukunft eingetragen.',
      simplified ? `Serien mit komplexer Regel (${simplified}) werden nur einmal eingetragen.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    openSheet({
      title: `${fresh.length} Termine importieren?`,
      text: info,
      saveLabel: 'Importieren',
      fields: calendarField(state.lastCal),
      onSave: (raw) =>
        !newCalendarMissingName(raw) &&
        run(async () => {
          const v = await resolveCalendar(raw);
          await db.insertMany('events', fresh.map((r) => ({ ...r, calendar_id: v.calendar_id || null })));
        }, `${fresh.length} Termine importiert`),
    });
  } catch (e) {
    toast(friendlyError(e));
  }
}

// ---------- Aussehen (Akzentfarbe, Hell/Dunkel) ----------
const ACCENTS = [
  ['#5b5cf0', 'Indigo'],
  ['#2f80ed', 'Blau'],
  ['#0ea5a4', 'Türkis'],
  ['#16a34a', 'Grün'],
  ['#f97316', 'Orange'],
  ['#e11d74', 'Pink'],
  ['#8b5cf6', 'Violett'],
];
function getLook() {
  try {
    return { accent: localStorage.getItem('planer-accent') || '', theme: localStorage.getItem('planer-theme') || 'dark', view: localStorage.getItem('planer-view') || 'auto', style: localStorage.getItem('planer-style') === 'glas' ? 'glas' : 'business', cal: ['klein', 'mittel', 'gross'].includes(localStorage.getItem('planer-cal')) ? localStorage.getItem('planer-cal') : 'auto' };
  } catch {
    return { accent: '', theme: 'dark', view: 'auto', style: 'business', cal: 'auto' };
  }
}
function applyLook() {
  const { accent, theme, view, style, cal } = getLook();
  const root = document.documentElement;
  root.dataset.style = style;
  root.dataset.cal = cal;
  const biz = document.getElementById('style-business');
  if (biz) biz.media = style === 'glas' ? 'not all' : 'all';
  root.dataset.layout = view === 'laptop' || view === 'mobile' ? view : window.matchMedia('(min-width: 900px)').matches ? 'laptop' : 'mobile';
  if (/^#[0-9a-f]{6}$/i.test(accent)) root.style.setProperty('--accent', accent);
  else root.style.removeProperty('--accent');
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
}
function setLook(patch) {
  try {
    if ('accent' in patch) localStorage.setItem('planer-accent', patch.accent);
    if ('theme' in patch) localStorage.setItem('planer-theme', patch.theme);
    if ('view' in patch) localStorage.setItem('planer-view', patch.view);
    if ('style' in patch) localStorage.setItem('planer-style', patch.style);
    if ('cal' in patch) localStorage.setItem('planer-cal', patch.cal);
  } catch {
    /* Speicher nicht verfügbar */
  }
  applyLook();
  render();
}

// Scrollt weich zur Tagesansicht unter dem Monat.
function scrollToDay() {
  requestAnimationFrame(() => document.getElementById('dayDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

// ---------- Aktionen ----------
function setCalMonth(m) {
  state.calMonth = m;
  const t = today();
  state.selDate = iso(monthStart(parseISO(t))) === iso(m) ? t : iso(m);
  return refresh();
}

const actions = {
  tab: (el) => {
    state.fabOpen = false;
    if (state.tab === el.dataset.tab) return window.scrollTo({ top: 0, behavior: 'smooth' });
    state.tab = el.dataset.tab;
    state.anim = 'view';
    render();
    window.scrollTo(0, 0);
  },
  fab: () => {
    state.fabOpen = !state.fabOpen;
    updateFab();
  },
  fabadd: (el) => {
    state.fabOpen = false;
    updateFab();
    if (el.dataset.k === 'tx') txForm(null, state.tab === 'finanzen' && state.accDetail ? { acc: state.accDetail } : {});
    else if (el.dataset.k === 'job') jobForm();
    else ({ event: eventForm, todo: todoForm })[el.dataset.k]();
  },
  addtx: () => txForm(null, { acc: state.accDetail, type: state.accSeg === 'ein' ? 'einnahme' : 'ausgabe' }),
  toggleui: (el) => {
    const id = el.dataset.id;
    if (state.hiddenUI.has(id)) state.hiddenUI.delete(id);
    else state.hiddenUI.add(id);
    saveHiddenUI();
    if (id.startsWith('tab:')) {
      buildBar();
      updateBar();
    }
  },
  addevent: () => eventForm(),
  planerview: (el) => {
    state.planerView = el.dataset.v;
    render();
    window.scrollTo(0, 0);
  },
  goplaner: (el) => {
    state.tab = 'planer';
    state.planerView = el.dataset.pv || 'kalender';
    state.anim = 'view';
    render();
    window.scrollTo(0, 0);
  },
  jobseg: (el) => {
    state.jobSeg = el.dataset.v;
    state.jobLimit = 40;
    render();
  },
  jobmore: () => {
    state.jobLimit += 40;
    render();
  },
  editjob: (el) => jobForm(state.jobs.find((x) => x.id === el.dataset.id)),
  todolist: (el) => {
    state.listFilter = el.dataset.id;
    render();
  },
  addlist: () => listForm(),
  editlist: (el) => listForm(state.todoLists.find((l) => l.id === el.dataset.id)),
  selday: (el) => {
    state.selDate = el.dataset.date;
    state.openEv = null;
    state.anim = 'day';
    render();
    scrollToDay();
  },
  goday: (el) => {
    state.tab = 'planer';
    state.planerView = 'kalender';
    state.calView = 'monat';
    state.selDate = el.dataset.date;
    state.calMonth = monthStart(parseISO(el.dataset.date));
    state.openEv = null;
    state.anim = 'view';
    window.scrollTo(0, 0);
    return refresh().then(scrollToDay);
  },
  calview: (el) => {
    state.calView = el.dataset.v;
    state.anim = 'view';
    render();
    window.scrollTo(0, 0);
  },
  calprev: () => ((state.anim = 'prev'), setCalMonth(addMonths(state.calMonth, -1))),
  calnext: () => ((state.anim = 'next'), setCalMonth(addMonths(state.calMonth, 1))),
  caltoday: () => ((state.anim = 'view'), setCalMonth(monthStart(new Date()))),
  toggleev: (el) => {
    // Ohne Neuzeichnen, damit das Aufklappen weich animiert.
    const li = el.closest('.ev');
    const was = li.classList.contains('open');
    document.querySelectorAll('.ev.open').forEach((x) => {
      x.classList.remove('open');
      x.querySelector('.evtop')?.setAttribute('aria-expanded', 'false');
    });
    if (!was) {
      li.classList.add('open');
      el.setAttribute('aria-expanded', 'true');
    }
    state.openEv = was ? null : li.dataset.id;
  },
  delevent: (el) => {
    if (!confirm('Diesen Termin löschen?')) return;
    state.openEv = null;
    return run(() => db.remove('events', el.dataset.id), 'Gelöscht');
  },
  toggledone: (el) => {
    state.showDone = !state.showDone;
    const card = el.closest('.donecard');
    card.querySelector('.donebody').classList.toggle('open', state.showDone);
    card.querySelector('.chev').classList.toggle('open', state.showDone);
    el.setAttribute('aria-expanded', String(state.showDone));
  },
  cleardone: () => {
    const done = state.todos.filter((x) => x.done);
    if (!done.length || !confirm(`${done.length} erledigte To-Dos endgültig löschen?`)) return;
    return run(async () => {
      for (const x of done) await db.remove('todos', x.id);
    }, 'Erledigte gelöscht');
  },
  setaccent: (el) => setLook({ accent: el.dataset.c }),
  settheme: (el) => setLook({ theme: el.dataset.t }),
  setview: (el) => setLook({ view: el.dataset.v }),
  setstyle: (el) => setLook({ style: el.dataset.v }),
  setcal: (el) => setLook({ cal: el.dataset.v }),
  finprev: () => ((state.finMonth = addMonths(state.finMonth, -1)), refresh()),
  finnext: () => ((state.finMonth = addMonths(state.finMonth, 1)), refresh()),
  fintoday: () => ((state.finMonth = monthStart(new Date())), refresh()),
  delinvite: (el) => run(() => db.remove('invites', el.dataset.id), 'Einladung zurückgezogen'),
  finview: (el) => {
    state.finView = el.dataset.v;
    state.accDetail = null;
    render();
    window.scrollTo(0, 0);
  },
  fintile: (el) => finTile(el.dataset.v),
  accopen: (el) => {
    state.accDetail = el.dataset.id;
    state.accSeg = 'alle';
    state.anim = 'next';
    render();
    window.scrollTo(0, 0);
  },
  accback: () => {
    state.accDetail = null;
    state.anim = 'prev';
    render();
    window.scrollTo(0, 0);
  },
  accseg: (el) => {
    state.accSeg = el.dataset.v;
    render();
  },
  accmode: (el) => {
    state.accMode = el.dataset.v;
    render();
  },
  addpos: (el) => positionForm(null, el.dataset.id),
  editrates: () => ratesForm(),
  editpos: (el) => positionForm(state.positions.find((x) => x.id === el.dataset.id)),
  adddebt: () => debtForm(),
  editdebt: (el) => debtForm(state.debts.find((x) => x.id === el.dataset.id)),
  paydebt: (el) => {
    const d = state.debts.find((x) => x.id === el.dataset.id);
    if (d) run(() => db.update('debts', d.id, { paid: !d.paid }), d.paid ? 'Wieder offen' : 'Als bezahlt markiert');
  },
  gofin: (el) => {
    state.tab = 'finanzen';
    state.finView = 'uebersicht';
    state.accDetail = el.dataset.id || null;
    state.accSeg = 'alle';
    state.anim = 'view';
    render();
    window.scrollTo(0, 0);
  },
  addacc: () => accForm(),
  editacc: (el) => accForm(state.accounts.find((x) => x.id === el.dataset.id)),
  rencat: (el) => renameCategory(Number(el.dataset.i), el.dataset.k),
  addsuggested: () => run(() => db.saveSettings({ categories: [...state.categories, ...suggestedCategories()] }), 'Kategorien hinzugefügt'),
  addrec: (el) => recForm(null, el.dataset.type),
  editrec: (el) => recForm(state.recurring.find((x) => x.id === el.dataset.id)),
  openfile: async (el) => {
    const w = window.open('', '_blank');
    try {
      const url = await db.fileUrl(el.dataset.path);
      if (w) w.location = url;
      else location.href = url;
    } catch (e) {
      w?.close();
      toast(friendlyError(e));
    }
  },
  recmonth: (el) => recMonthForm(state.recurring.find((x) => x.id === el.dataset.id), el.dataset.month),
  addcal: () => calendarForm(),
  editcal: (el) => calendarForm(state.calendars.find((x) => x.id === el.dataset.id)),
  togglecal: (el) => {
    const id = el.dataset.id;
    if (state.hiddenCals.has(id)) state.hiddenCals.delete(id);
    else state.hiddenCals.add(id);
    saveHiddenCals();
    render();
  },
  editevent: (el) => eventForm([...state.events, ...state.agenda].find((x) => x.id === el.dataset.id)),
  edittodo: (el) => todoForm(state.todos.find((x) => x.id === el.dataset.id)),
  edittx: (el) => txForm(state.tx.find((x) => x.id === el.dataset.id)),
  toggletodo: (el) => {
    // Erst die Abhak-Animation zeigen (Haken, Zeile klappt zu), dann speichern. Das To-Do landet danach
    // im Bereich "Erledigt" bzw. wieder bei den offenen.
    const td = state.todos.find((x) => x.id === el.dataset.id);
    if (!td || el.dataset.busy) return;
    el.dataset.busy = '1';
    const willDone = !td.done;
    el.classList.toggle('on', willDone);
    el.closest('.row')?.classList.add(willDone ? 'completing' : 'restoring');
    state.justToggled = td.id;
    setTimeout(async () => {
      if (!(await run(() => db.update('todos', td.id, { done: willDone })))) {
        state.justToggled = null;
        render();
      }
    }, 480);
  },
  delcat: (el) => {
    const i = Number(el.dataset.i);
    if (el.dataset.k === 'inc') return run(() => db.saveSettings({ income_categories: state.incomeCategories.filter((_, j) => j !== i) }));
    return run(() => db.saveSettings({ categories: state.categories.filter((_, j) => j !== i) }));
  },
  gentoken: () => {
    if (state.token && !confirm('Neues Token erzeugen? Das alte funktioniert danach nicht mehr, Kurzbefehl und Widget müssen angepasst werden.')) return;
    const token = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => pad(b.toString(16))).join('');
    return run(() => db.saveSettings({ api_token: token }), 'Token erzeugt');
  },
  copytoken: async () => {
    try {
      await navigator.clipboard.writeText(state.token);
      toast('Token kopiert');
    } catch {
      toast('Kopieren nicht möglich – bitte Text markieren.');
    }
  },
  logout: () => sb.auth.signOut(),
  authmode: () => {
    state.authMode = state.authMode === 'login' ? 'signup' : 'login';
    state.authMsg = null;
    state.authEmail = $app.querySelector('[name=email]')?.value || '';
    render();
  },
  demo: () => (location.search = '?demo'),
  exitdemo: () => (location.search = ''),
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (el) actions[el.dataset.a]?.(el);
});

document.addEventListener('change', (e) => {
  if (e.target.dataset.c === 'jobfilter') {
    state.jobFilter[e.target.dataset.k] = e.target.value;
    if (e.target.dataset.k === 'country') state.jobFilter.city = 'alle';
    state.jobLimit = 40;
    render();
  }
  if (e.target.dataset.c === 'jobstatus') {
    run(() => db.update('jobs', e.target.dataset.id, { status: e.target.value, updated_at: new Date().toISOString() }), 'Status geändert');
  }
  if (e.target.dataset.c === 'priofilter') {
    state.prioFilter = e.target.value;
    render();
  }
  if (e.target.dataset.c === 'icsfile') {
    const file = e.target.files[0];
    e.target.value = '';
    importICS(file);
  }
});

document.addEventListener('submit', async (e) => {
  const kind = e.target.dataset.f;
  if (!kind) return;
  e.preventDefault();
  const data = new FormData(e.target);
  if (kind === 'addinc') {
    const cat = String(data.get('cat') || '').trim();
    if (!cat || state.incomeCategories.includes(cat)) return;
    await run(() => db.saveSettings({ income_categories: [...state.incomeCategories, cat] }));
  }
  if (kind === 'addcat') {
    const cat = String(data.get('cat') || '').trim();
    if (!cat || state.categories.includes(cat)) return;
    await run(() => db.saveSettings({ categories: [...state.categories, cat] }));
  }
  if (kind === 'invite') {
    const email = String(data.get('email') || '').trim().toLowerCase();
    if (!email) return;
    if (state.invites.some((i) => i.email === email)) return toast('Diese Adresse ist schon eingeladen.');
    const saved = await run(() => db.insert('invites', { email }), 'Eingeladen');
    // Die Einladungs-Mail wird im eigenen Mail-Programm vorbereitet und von dort verschickt.
    if (saved) location.href = inviteMailto(email);
  }
  if (kind === 'auth') {
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    state.authEmail = email;
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      if (state.authMode === 'signup') {
        const { data: res, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        if (!res.session) {
          state.authMode = 'login';
          state.authMsg = { text: 'Fast geschafft: Bestätige den Link in der E-Mail von Supabase und melde dich dann hier an.' };
          render();
        }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      state.authMsg = { text: friendlyError(err), err: true };
      render();
    } finally {
      btn.disabled = false;
    }
  }
});

// ---------- Start ----------
let channel = null;
let syncTimer;
function subscribe() {
  if (channel) sb.removeChannel(channel);
  channel = sb
    .channel('sync')
    .on('postgres_changes', { event: '*', schema: 'public' }, () => {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(refresh, 250);
    })
    .subscribe();
}

async function start() {
  if (DEMO) {
    db = localDb();
    return refresh();
  }
  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
    sb = createClient(SUPABASE_URL, SUPABASE_KEY);
  } catch {
    state.authMsg = { text: 'Keine Verbindung zum Server. Prüfe deine Internetverbindung und lade die Seite neu.', err: true };
    return render();
  }
  db = supaDb();
  sb.auth.onAuthStateChange((event, session) => {
    const before = state.user?.id;
    state.user = session?.user || null;
    if (state.user?.id === before && event !== 'INITIAL_SESSION') return;
    // Nicht direkt im Callback weitere Supabase-Aufrufe starten.
    setTimeout(() => {
      if (state.user) {
        state.authMsg = null;
        subscribe();
        refresh();
      } else {
        if (channel) sb.removeChannel(channel);
        channel = null;
        render();
      }
    }, 0);
  });
}

// Mitteilungs-Schleier schließt das Schnell-Hinzufügen-Menü.
$scrim.addEventListener('click', () => {
  state.fabOpen = false;
  updateFab();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.fabOpen) {
    state.fabOpen = false;
    updateFab();
  }
});
// Kopfzeile bekommt beim Scrollen einen Glas-Hintergrund und wird kleiner.
window.addEventListener('scroll', () => document.body.classList.toggle('scrolled', window.scrollY > 24), { passive: true });
// Im Monat nach links/rechts wischen = nächster/voriger Monat.
let swipe = null;
document.addEventListener(
  'touchstart',
  (e) => {
    swipe = e.target.closest('.calcard') && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  },
  { passive: true },
);
document.addEventListener(
  'touchend',
  (e) => {
    if (!swipe) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipe.x;
    const dy = t.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) (dx < 0 ? actions.calnext : actions.calprev)();
  },
  { passive: true },
);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (state.user || DEMO) && !$sheet.open) refresh();
});

// Beim Öffnen prüfen, ob eine neuere Version online ist. Dann einmal neu laden, damit nie eine alte Version hängen bleibt.
(async () => {
  try {
    const mine = new URL(import.meta.url).searchParams.get('v');
    const html = await (await fetch(`index.html?t=${Date.now()}`, { cache: 'no-store' })).text();
    const latest = (html.match(/app\.js\?v=(\d+)/) || [])[1];
    if (mine && latest && mine !== latest && !sessionStorage.getItem(`planer-update-${latest}`)) {
      sessionStorage.setItem(`planer-update-${latest}`, '1');
      location.reload();
    }
  } catch {
    /* offline: einfach weiterarbeiten */
  }
})();

applyLook();
window.matchMedia('(min-width: 900px)').addEventListener('change', applyLook);
start();
