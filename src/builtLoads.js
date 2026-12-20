// Built Loads list access -- loads made with "Build a Load" are saved to a
// SharePoint list ("Built Loads", on the same Sallee Dispatch Board site as the
// Load Orders list) so every signed-in user sees the same loads, and the
// Dispatch Board can link job cards to them.
//
// Same column-name handling as src/sharepoint.js: lists created via
// "New list > From Excel" can end up with internal names like field_1, so
// columns are looked up by DISPLAY name (setup/Built_Loads_list_template.xlsx)
// once and cached.
//
// If the list doesn't exist yet, every call throws err.code = "LIST_NOT_FOUND"
// and the board keeps using this-browser-only loads exactly as before.

import { graphFetch, resolveSite, findList } from "./auth.js";
import { isUnwritableColumn } from "./sharepoint.js";

const cfg = (typeof window !== "undefined" && window.SALLEE_LOAD_BOARD_CONFIG) || {};
export const BUILT_LOADS_LIST_NAME = cfg.builtLoadsListName || "Built Loads";

// our key -> column display name in setup/Built_Loads_list_template.xlsx
const FIELD_DISPLAY_NAMES = {
  label: "LoadName",
  origin: "Origin",
  destination: "Destination",
  driver: "Driver",
  driverId: "DriverId",
  tripDate: "TripDate",
  capacity: "Capacity",
  stalls: "Stalls",
  horses: "Horses",
  orderIds: "OrderIds",
  jobRef: "JobRef",
  status: "Status",
  layout: "Layout", // load diagram (JSON) -- optional column; see LoadDiagram.jsx
};
const NUMBER_FIELDS = new Set(["capacity", "stalls"]);

let listIdPromise = null;
let lastMissingAt = 0;
const MISSING_RETRY_MS = 120000; // re-check for a newly created list every 2 min, not every poll

function getListId() {
  if (listIdPromise) return listIdPromise;
  if (lastMissingAt && Date.now() - lastMissingAt < MISSING_RETRY_MS) {
    const err = new Error(`SharePoint list "${BUILT_LOADS_LIST_NAME}" wasn't found on this site yet`);
    err.code = "LIST_NOT_FOUND";
    return Promise.reject(err);
  }
  listIdPromise = findList(BUILT_LOADS_LIST_NAME).catch((err) => {
    listIdPromise = null;
    if (err && err.code === "LIST_NOT_FOUND") lastMissingAt = Date.now();
    throw err;
  });
  return listIdPromise;
}

let columnMapPromise = null;
let dateColumns = new Set(); // columns SharePoint made Date columns (e.g. TripDate from the Excel import)
async function resolveColumnMap() {
  if (columnMapPromise) return columnMapPromise;
  columnMapPromise = (async () => {
    const listId = await getListId();
    const sid = await resolveSite();
    const resp = await graphFetch(`/sites/${sid}/lists/${listId}/columns`);
    const byDisplayName = {};
    dateColumns = new Set();
    for (const col of resp.value || []) {
      if (isUnwritableColumn(col)) continue; // see src/sharepoint.js -- LinkTitle twin of a renamed Title
      byDisplayName[col.displayName] = col.name;
      if (col.dateTime) dateColumns.add(col.name);
    }
    const map = {};
    const missing = [];
    for (const [ourKey, displayName] of Object.entries(FIELD_DISPLAY_NAMES)) {
      if (byDisplayName[displayName]) map[ourKey] = byDisplayName[displayName];
      else missing.push(displayName);
    }
    const optional = new Set(["Layout"]);
    if (missing.some((m) => !optional.has(m))) {
      console.warn(
        `Built Loads list is missing expected column(s): ${missing.join(", ")}. ` +
          `Check setup/Built_Loads_list_template.xlsx was imported with every column intact.`
      );
    }
    return map;
  })().catch((err) => {
    columnMapPromise = null;
    throw err;
  });
  return columnMapPromise;
}

function loadToFields(load, colMap) {
  const values = {
    label: load.label || "",
    origin: load.origin || "",
    destination: load.destination || "",
    driver: load.driver || "",
    driverId: load.driverId || "",
    tripDate: load.tripDate || "",
    capacity: Number(load.capacity) || 21,
    stalls: Number(load.stalls) || 0,
    horses: load.horses || "",
    orderIds: (load.orderIds || []).join(","),
    jobRef: load.jobRef || "",
    status: load.status || "Active",
    layout: load.layout ? (typeof load.layout === "string" ? load.layout : JSON.stringify(load.layout)) : "",
  };
  const fields = { Title: (load.label || "Load").slice(0, 255) };
  for (const [ourKey, val] of Object.entries(values)) {
    const internal = colMap[ourKey];
    if (!internal || internal === "Title") continue; // Title is set above
    if (NUMBER_FIELDS.has(ourKey)) fields[internal] = Number(val) || 0;
    else if (dateColumns.has(internal)) fields[internal] = /^\d{4}-\d{2}-\d{2}$/.test(String(val)) ? `${val}T12:00:00Z` : null;
    else fields[internal] = String(val);
  }
  return fields;
}

function itemToLoad(item, colMap) {
  const f = item.fields || {};
  const get = (k) => {
    const internal = colMap[k];
    const v = internal ? f[internal] : undefined;
    return v === null || v === undefined ? "" : v;
  };
  const ids = String(get("orderIds") || "")
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    id: `sp-${item.id}`,
    _spItemId: String(item.id),
    label: String(get("label") || f.Title || ""),
    origin: String(get("origin") || ""),
    destination: String(get("destination") || ""),
    driver: String(get("driver") || ""),
    driverId: String(get("driverId") || ""),
    tripDate: String(get("tripDate") || "").replace(/^(\d{4}-\d{2}-\d{2})T.*$/, "$1"),
    capacity: Number(get("capacity")) || 21,
    stalls: Number(get("stalls")) || 0,
    horses: String(get("horses") || ""),
    orderIds: ids,
    jobRef: String(get("jobRef") || ""),
    status: String(get("status") || "Active"),
    layout: String(get("layout") || ""),
    createdBy: (item.createdBy && item.createdBy.user && item.createdBy.user.displayName) || "",
  };
}

// Every active built load on the list.
export async function fetchBuiltLoads() {
  const listId = await getListId();
  const colMap = await resolveColumnMap();
  const sid = await resolveSite();
  const results = [];
  let url = `/sites/${sid}/lists/${listId}/items?expand=fields&$top=200`;
  while (url) {
    const page = await graphFetch(url);
    results.push(...(page.value || []));
    url = page["@odata.nextLink"] || null;
  }
  return results
    .map((item) => itemToLoad(item, colMap))
    // Ignore blank rows (e.g. empty lines brought in by the "From Excel" import):
    // no name, no lane and no orders = not a load.
    .filter((l) => (l.label && l.label !== "Load") || l.origin || l.destination || l.orderIds.length)
    .filter((l) => !/^(completed|canceled|cancelled|deleted)$/i.test(l.status || ""));
}

export async function createBuiltLoad(load) {
  const listId = await getListId();
  const colMap = await resolveColumnMap();
  const sid = await resolveSite();
  const created = await graphFetch(`/sites/${sid}/lists/${listId}/items`, {
    method: "POST",
    body: JSON.stringify({ fields: loadToFields(load, colMap) }),
  });
  return itemToLoad(created, colMap);
}

export async function updateBuiltLoad(spItemId, load) {
  const listId = await getListId();
  const colMap = await resolveColumnMap();
  const sid = await resolveSite();
  await graphFetch(`/sites/${sid}/lists/${listId}/items/${spItemId}/fields`, {
    method: "PATCH",
    body: JSON.stringify(loadToFields(load, colMap)),
  });
}

export async function setBuiltLoadJobRef(spItemId, jobRef) {
  const listId = await getListId();
  const colMap = await resolveColumnMap();
  const sid = await resolveSite();
  if (!colMap.jobRef) return;
  await graphFetch(`/sites/${sid}/lists/${listId}/items/${spItemId}/fields`, {
    method: "PATCH",
    body: JSON.stringify({ [colMap.jobRef]: jobRef || "" }),
  });
}

export async function deleteBuiltLoad(spItemId) {
  const listId = await getListId();
  const sid = await resolveSite();
  await graphFetch(`/sites/${sid}/lists/${listId}/items/${spItemId}`, { method: "DELETE" });
}

// Whether the Built Loads list has the optional "Layout" column (load diagrams).
export async function hasLayoutColumn() {
  try {
    const colMap = await resolveColumnMap();
    return !!colMap.layout;
  } catch {
    return false;
  }
}

export async function setBuiltLoadLayout(spItemId, layout) {
  const listId = await getListId();
  const colMap = await resolveColumnMap();
  const sid = await resolveSite();
  if (!colMap.layout) {
    const err = new Error("The Built Loads list has no Layout column");
    err.code = "NO_LAYOUT_COLUMN";
    throw err;
  }
  await graphFetch(`/sites/${sid}/lists/${listId}/items/${spItemId}/fields`, {
    method: "PATCH",
    body: JSON.stringify({ [colMap.layout]: typeof layout === "string" ? layout : JSON.stringify(layout) }),
  });
}
