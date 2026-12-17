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
async function resolveColumnMap() {
  if (columnMapPromise) return columnMapPromise;
  columnMapPromise = (async () => {
    const listId = await getListId();
    const sid = await resolveSite();
    const resp = await graphFetch(`/sites/${sid}/lists/${listId}/columns`);
    const byDisplayName = {};
    for (const col of resp.value || []) byDisplayName[col.displayName] = col.name;
    const map = {};
    const missing = [];
    for (const [ourKey, displayName] of Object.entries(FIELD_DISPLAY_NAMES)) {
      if (byDisplayName[displayName]) map[ourKey] = byDisplayName[displayName];
      else missing.push(displayName);
    }
    if (missing.length) {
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
  };
  const fields = { Title: (load.label || "Load").slice(0, 255) };
  for (const [ourKey, val] of Object.entries(values)) {
    const internal = colMap[ourKey];
    if (internal) fields[internal] = NUMBER_FIELDS.has(ourKey) ? Number(val) || 0 : String(val);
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
    tripDate: String(get("tripDate") || ""),
    capacity: Number(get("capacity")) || 21,
    stalls: Number(get("stalls")) || 0,
    horses: String(get("horses") || ""),
    orderIds: ids,
    jobRef: String(get("jobRef") || ""),
    status: String(get("status") || "Active"),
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
