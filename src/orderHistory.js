// "Find an order" data: every order from BOTH sources, including completed
// and canceled ones, read live with the signed-in person's own Microsoft
// sign-in (nothing is copied anywhere, and past orders never go into the
// public data/orders.json).
//
//  - ORDERS_LIST_2026.xlsx: read through Graph's Excel API exactly the way
//    scripts/sync_orders.py reads it (same header names, same horse/stall
//    pairing, same 12-character ID), but keeping completed/canceled rows.
//  - Load Orders list ("+ New Order"): all items, any status.
//
// Finding the workbook: config.js `ordersFileUrl` (the file's SharePoint
// link) if set; otherwise a SharePoint search for `ordersFileName`
// (default "ORDERS_LIST_2026.xlsx"). The search only finds the file if the
// signed-in person can open it.

import { graphFetch } from "./auth.js";
import { fetchAllAppOrders } from "./sharepoint.js";

const cfg = (typeof window !== "undefined" && window.SALLEE_LOAD_BOARD_CONFIG) || {};
const FILE_NAME = cfg.ordersFileName || "ORDERS_LIST_2026.xlsx";
const SHEET_NAME = cfg.ordersWorksheet || "ORDERS ";
const FILE_CACHE_KEY = "sallee-load-board:orders-file";

// Same as scripts/sync_orders.py HEADER_MAP (matched after trimming).
const HEADER_MAP = {
  "DATE ORDER\nTAKEN": "dateTaken",
  "REQUESTED\n DATES": "requestedDates",
  " TAKEN BY": "takenBy",
  "REQUESTED BY": "requestedBy",
  "ORIGIN FARM": "originFarm",
  "ORIGIN TRAINER": "originTrainer",
  "ORIGIN TRACK": "originTrack",
  ORIGIN: "origin",
  DESTINATION: "destination",
  "DESTINATION TRACK": "track",
  "DESTINATION TRAINER": "destinationTrainer",
  "DESTINATION FARM": "destinationFarm",
  "HORSE NAME(S)": "horseNamesRaw",
  " STALL SPACE": "stallSpaceRaw",
  COMPLETED: "completed",
  "TRIP DATE": "tripDate",
  DRIVERS: "drivers",
  CANCELED: "cancel",
};
const NORMALIZED_MAP = Object.fromEntries(Object.entries(HEADER_MAP).map(([k, v]) => [k.trim(), v]));

function encodeShareUrl(url) {
  const b64 = btoa(unescape(encodeURIComponent(url)));
  return "u!" + b64.replace(/=+$/, "").replace(/\//g, "_").replace(/\+/g, "-");
}

async function findWorkbook() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(FILE_CACHE_KEY) || "null");
    if (cached && cached.driveId && cached.itemId) return cached;
  } catch {
    // ignore
  }
  let found = null;
  if (cfg.ordersFileUrl) {
    const item = await graphFetch(`/shares/${encodeShareUrl(cfg.ordersFileUrl)}/driveItem`);
    found = { driveId: item.parentReference.driveId, itemId: item.id, name: item.name };
  } else {
    const resp = await graphFetch(`/search/query`, {
      method: "POST",
      body: JSON.stringify({
        requests: [{ entityTypes: ["driveItem"], query: { queryString: `filename:"${FILE_NAME}"` }, from: 0, size: 25 }],
      }),
    });
    const hits = ((resp.value || [])[0]?.hitsContainers || []).flatMap((c) => c.hits || []);
    const exact = hits
      .map((h) => h.resource)
      .filter((r) => r && String(r.name || "").toLowerCase() === FILE_NAME.toLowerCase())
      .sort((a, b) => String(b.lastModifiedDateTime || "").localeCompare(String(a.lastModifiedDateTime || "")));
    const r = exact[0];
    if (!r) {
      const err = new Error(`Couldn't find ${FILE_NAME} in SharePoint (or you don't have access to it).`);
      err.code = "FILE_NOT_FOUND";
      throw err;
    }
    found = { driveId: r.parentReference.driveId, itemId: r.id, name: r.name };
  }
  try {
    sessionStorage.setItem(FILE_CACHE_KEY, JSON.stringify(found));
  } catch {
    // ignore
  }
  return found;
}

async function readUsedRange(driveId, itemId) {
  const tryName = async (name) =>
    graphFetch(
      `/drives/${driveId}/items/${itemId}/workbook/worksheets(${encodeURIComponent(`'${name}'`)})/usedRange(valuesOnly=true)`
    );
  try {
    return (await tryName(SHEET_NAME)).values || [];
  } catch (err) {
    if (SHEET_NAME.trim() !== SHEET_NAME) return (await tryName(SHEET_NAME.trim())).values || [];
    throw err;
  }
}

function excelSerialToDate(v) {
  if (typeof v === "number") {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400000));
    return d.toISOString().slice(0, 10);
  }
  return v;
}
function splitList(raw) {
  if (raw === null || raw === undefined || raw === "") return [];
  return String(raw)
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}
function parseHorses(namesRaw, stallsRaw) {
  const names = splitList(namesRaw);
  const stalls = splitList(stallsRaw).map((s) => {
    const n = parseFloat(s);
    return Number.isNaN(n) ? null : n;
  });
  if (!names.length && !stalls.length) return [];
  const count = Math.max(names.length, stalls.length);
  const out = [];
  for (let i = 0; i < count; i++) out.push({ name: i < names.length ? names[i] : null, stallSpace: i < stalls.length ? stalls[i] : null });
  return out;
}

// Python str() of the values sync_orders.py hashes, so IDs match orders.json.
function pyStr(v, isFloat) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") {
    if (isFloat && Number.isInteger(v)) return v.toFixed(1);
    return String(v);
  }
  if (typeof v === "boolean") return v ? "True" : "False";
  return String(v);
}
async function stableId(row, stallIsFloat) {
  const key = ["dateTaken", "takenBy", "requestedBy", "originTrainer", "origin", "destination", "track", "stallSpace"]
    .map((k) => pyStr(row[k], k === "stallSpace" && stallIsFloat))
    .join("|");
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 12);
}

export async function fetchSheetOrdersAll() {
  const { driveId, itemId } = await findWorkbook();
  const values = await readUsedRange(driveId, itemId);
  if (!values.length) return [];
  const fields = values[0].map((h) => (typeof h === "string" ? NORMALIZED_MAP[h.trim()] || null : null));
  const out = [];
  for (let r = 1; r < values.length; r++) {
    const row = {};
    values[r].forEach((val, i) => {
      if (fields[i]) row[fields[i]] = val;
    });
    if (!row.origin && !row.destination) continue;
    if (row.dateTaken) row.dateTaken = excelSerialToDate(row.dateTaken);
    if (row.tripDate) row.tripDate = excelSerialToDate(row.tripDate);
    if (typeof row.requestedDates === "number") row.requestedDates = excelSerialToDate(row.requestedDates);
    const completed = !!row.completed;
    const canceled = !!row.cancel;
    let horses = parseHorses(row.horseNamesRaw, row.stallSpaceRaw);
    delete row.horseNamesRaw;
    delete row.stallSpaceRaw;
    if (!horses.length) horses = [{ name: null, stallSpace: null }];
    const stallValues = horses.map((h) => h.stallSpace).filter((s) => s !== null);
    row.horses = horses;
    row.stallSpace = stallValues.reduce((a, b) => a + b, 0);
    row.id = await stableId(row, stallValues.length > 0);
    delete row.completed;
    delete row.cancel;
    row.status = canceled ? "Canceled" : completed ? "Completed" : "Open";
    row.source = "sheet";
    row.sheetRow = r + 1;
    out.push(row);
  }
  return out;
}

// Both sources together. Returns { orders, sheetError, listError } -- one
// source failing doesn't hide the other.
export async function fetchOrderHistory() {
  const [sheet, list] = await Promise.allSettled([fetchSheetOrdersAll(), fetchAllAppOrders()]);
  const orders = [];
  if (sheet.status === "fulfilled") orders.push(...sheet.value);
  if (list.status === "fulfilled") orders.push(...list.value.map((o) => ({ ...o, source: "app", status: o.status || "Open" })));
  return {
    orders,
    sheetError: sheet.status === "rejected" ? sheet.reason : null,
    listError: list.status === "rejected" && !(list.reason && list.reason.code === "LIST_NOT_FOUND") ? list.reason : null,
  };
}

export function forgetWorkbookLocation() {
  try {
    sessionStorage.removeItem(FILE_CACHE_KEY);
  } catch {
    // ignore
  }
}
