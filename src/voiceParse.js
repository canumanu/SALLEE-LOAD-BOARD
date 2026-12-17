// Free, rule-based reader for spoken Load Board commands, e.g.
//   "Build a load Kentucky to South Florida Thursday, Sebastian, auto-fill"
//   "Palmettos to Ocala tomorrow for Juan C, 18 stalls"
// Matches against this board's own lanes (the origin/destination values on the
// board) plus track nicknames, the Dispatch Board's drivers, and spoken dates.
// Returns a draft; nothing is saved from it directly.
//
// Swappable: parseLoadCommand is the only "understanding" step -- replace it
// (e.g. with an AI) and the panel, preview and confirm steps stay the same.

import { normalize } from "./speech.js";

// spoken words -> lane (region) names used on the board. Only used when that
// region actually exists in the board's current origins/destinations.
const REGION_ALIASES = {
  KENTUCKY: ["kentucky", "ky", "lexington", "keeneland", "the barn", "sallee barn", "churchill", "churchill downs",
    "louisville", "horse park", "kentucky horse park", "fasig", "fasig tipton", "turfway", "ellis", "ellis park", "kentucky downs"],
  "SOUTH FLORIDA": ["south florida", "gulfstream", "gulf stream", "gulfstream park", "palm meadows", "palmettos", "palmetto",
    "payson", "payson park", "miami", "fort lauderdale", "palm beach", "wellington"],
  OCALA: ["ocala", "ocala florida"],
  "EAST COAST": ["east coast", "new york", "belmont", "belmont park", "saratoga", "aqueduct", "fair hill", "maryland", "laurel",
    "delaware", "delaware park", "monmouth", "new jersey", "jersey", "parx", "penn national", "pennsylvania", "virginia", "colonial"],
  "NEW ORLEANS": ["new orleans", "louisiana"],
  FAIRGROUNDS: ["fairgrounds", "fair grounds", "the fairgrounds", "fair ground"],
};

const WEEKDAYS = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, weds: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
const MONTHS = { january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12 };
const FILLER = new Set(["a", "an", "the", "and", "for", "on", "from", "to", "load", "loads", "build", "make", "create", "new",
  "with", "please", "driver", "truck", "day", "at", "of", "in", "it", "up", "fill", "auto", "autofill", "capacity", "stalls",
  "stall", "this", "that", "next", "is", "be", "will", "going", "go", "run", "can", "you", "me", "us", "we", "i"]);

function lev(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function wordEq(heard, want) {
  if (heard === want || heard === want + "s" || want === heard + "s") return true;
  return want.length >= 5 && heard.length >= 4 && lev(heard, want) <= 1;
}

export function fmtIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
function monthDay(mo, day) {
  const today = startOfToday();
  let d = new Date(today.getFullYear(), mo - 1, day);
  if (d.getMonth() !== mo - 1) return null;
  if (today - d > 60 * 86400000) d = new Date(today.getFullYear() + 1, mo - 1, day);
  return d;
}
function weekday(wd, mod) {
  const d = startOfToday();
  d.setDate(d.getDate() + ((wd - d.getDay() + 7) % 7));
  if (mod === "next") {
    const t = startOfToday();
    const sunday = new Date(t);
    sunday.setDate(t.getDate() + ((7 - t.getDay()) % 7)); // end of this Mon-Sun week
    if (d <= sunday) d.setDate(d.getDate() + 7);
  } else if (mod === "last") d.setDate(d.getDate() - 7);
  return d;
}

// "12/18", "2026-12-18", "Dec 18" ... -> "YYYY-MM-DD" (or "" if it can't tell)
export function toIsoDate(text) {
  const s = String(text || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  let m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (m) {
    let d;
    if (m[3]) {
      let y = +m[3];
      if (y < 100) y += 2000;
      d = new Date(y, +m[1] - 1, +m[2]);
    } else d = monthDay(+m[1], +m[2]);
    return d ? fmtIso(d) : "";
  }
  const p = parseLoadCommand(s, { origins: [], destinations: [], drivers: [] });
  return p.tripDate || "";
}

function driverIndex(drivers) {
  const out = [];
  for (const d of drivers || []) {
    for (const nm of [d.name1, d.name2]) {
      const t = normalize(String(nm || "").replace(/\./g, " ")).split(" ").filter(Boolean);
      if (!t.length || t[0].length < 2) continue;
      out.push({ first: t[0], initial: (t[1] || "")[0] || "", driverId: d.id });
    }
  }
  return out;
}

export function parseLoadCommand(rawText, { origins = [], destinations = [], drivers = [] } = {}) {
  const draft = { origin: "", destination: "", heardOrigin: "", heardDestination: "", driverId: "", ambiguous: null,
    tripDate: "", capacity: null, autoFill: true };
  let text = normalize(rawText);
  if (/\b(dont|do not|no|without) (auto ?fill|fill)/.test(text)) draft.autoFill = false;

  // capacity: "18 stalls", "capacity 18", "21 stall"
  let m = text.match(/\b(?:capacity|cap)\s+(?:of\s+)?(\d{1,2}(?:\.\d)?)\b/) || text.match(/\b(\d{1,2}(?:\.\d)?)\s+stalls?\b/);
  if (m) {
    const c = parseFloat(m[1]);
    if (c >= 1.5 && c <= 40) draft.capacity = c;
    text = text.replace(m[0], " | ");
  }

  const tok = text.split(" ").filter(Boolean);
  const used = tok.map((t) => t === "|");
  const take = (i, n) => { for (let k = i; k < i + n; k++) used[k] = true; };
  const phraseAt = (i, words) => {
    for (let k = 0; k < words.length; k++) if (i + k >= tok.length || used[i + k] || !wordEq(tok[i + k], words[k])) return false;
    return true;
  };

  // date (first one spoken)
  for (let i = 0; i < tok.length && !draft.tripDate; i++) {
    if (used[i]) continue;
    const w = tok[i];
    let d = null, n = 1;
    if (w === "today" || w === "tonight") d = startOfToday();
    else if (w === "tomorrow") { d = startOfToday(); d.setDate(d.getDate() + 1); }
    else if (w === "day" && tok[i + 1] === "after" && tok[i + 2] === "tomorrow") { d = startOfToday(); d.setDate(d.getDate() + 2); n = 3; }
    else if ((w === "next" || w === "this" || w === "last" || w === "coming") && WEEKDAYS[tok[i + 1]] !== undefined) {
      d = weekday(WEEKDAYS[tok[i + 1]], w === "coming" ? "this" : w); n = 2;
    } else if (WEEKDAYS[w] !== undefined) d = weekday(WEEKDAYS[w], null);
    else if (MONTHS[w] !== undefined && /^\d{1,2}$/.test(tok[i + 1] || "")) { d = monthDay(MONTHS[w], +tok[i + 1]); n = 2; }
    else if ((m = w.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) {
      if (m[3]) { let y = +m[3]; if (y < 100) y += 2000; d = new Date(y, +m[1] - 1, +m[2]); } else d = monthDay(+m[1], +m[2]);
    } else if (w === "the" && /^\d{1,2}$/.test(tok[i + 1] || "") && +tok[i + 1] <= 31) {
      d = monthDay(new Date().getMonth() + 1, +tok[i + 1]); n = 2;
    }
    if (d) { draft.tripDate = fmtIso(d); take(i, n); }
  }

  // lanes: board regions + nicknames, longest phrase first
  const regions = Array.from(new Set([...origins, ...destinations].filter(Boolean)));
  const entries = [];
  for (const r of regions) {
    entries.push({ t: normalize(r).split(" "), region: r });
    for (const a of REGION_ALIASES[r] || []) entries.push({ t: a.split(" "), region: r });
  }
  entries.sort((a, b) => b.t.length - a.t.length);
  const found = [];
  for (let i = 0; i < tok.length; i++) {
    if (used[i]) continue;
    for (const e of entries) {
      if (phraseAt(i, e.t)) {
        found.push({ i, region: e.region, heard: tok.slice(i, i + e.t.length).join(" ") });
        take(i, e.t.length);
        i += e.t.length - 1;
        break;
      }
    }
  }
  for (const f of found) {
    let k = f.i - 1;
    while (k >= 0 && tok[k] === "the") k--;
    f.role = tok[k] === "to" ? "dest" : tok[k] === "from" ? "orig" : null;
  }
  const orig = found.find((f) => f.role === "orig");
  const dest = found.find((f) => f.role === "dest");
  const rest = found.filter((f) => f !== orig && f !== dest);
  const o = orig || (rest.length && (dest ? rest[0].i < dest.i : true) ? rest.shift() : null);
  const de = dest || rest.shift() || null;
  if (o) { draft.origin = origins.includes(o.region) ? o.region : ""; draft.heardOrigin = o.heard; }
  if (de) { draft.destination = destinations.includes(de.region) ? de.region : ""; draft.heardDestination = de.heard; }

  // driver
  const idx = driverIndex(drivers);
  for (let i = 0; i < tok.length && !draft.driverId && !draft.ambiguous; i++) {
    if (used[i]) continue;
    if (tok[i] === "truck" && /^\d{3,4}$/.test(tok[i + 1] || "")) {
      const d = drivers.find((x) => String(x.truck || "") === tok[i + 1]);
      if (d) { draft.driverId = d.id; take(i, 2); continue; }
    }
    const w = tok[i];
    if (w.length < 2 || FILLER.has(w)) continue;
    const cands = idx.filter((e) => wordEq(w, e.first));
    if (!cands.length) continue;
    let ids = Array.from(new Set(cands.map((c) => c.driverId)));
    const nxt = tok[i + 1] || "";
    if (ids.length > 1 && nxt) {
      const narrowed = Array.from(new Set(cands.filter((c) => c.initial && nxt[0] === c.initial).map((c) => c.driverId)));
      if (narrowed.length) ids = narrowed;
    }
    used[i] = true;
    if (ids.length === 1) draft.driverId = ids[0];
    else draft.ambiguous = { heard: w, candidates: ids };
  }
  return draft;
}
