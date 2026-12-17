// Dispatch Board link -- reads the Dispatch Board's Drivers list and reads /
// writes its Jobs list (both on the same Sallee Dispatch Board SharePoint site
// this board already signs in to), so a built load can be linked to a driver's
// job card, or create one.
//
// The Jobs list's column internal names are exactly the names the Dispatch
// Board itself writes (see its jobToFields()): Title, JobDate, DriverId,
// DriverName, JobType, Origin, Destination, LoadType, LoadboardRef, Notes,
// SortOrder, ... so they're used directly here.
//
// A load is referenced from a job card as  "Load <BuiltLoads item id>: <label>"
// (the Dispatch Board's older order links use "Order <id>: <label>").

import { graphFetch, resolveSite, findList } from "./auth.js";

let driversCache = null;
let driversCachedAt = 0;

export async function fetchDispatchDrivers(force) {
  if (!force && driversCache && Date.now() - driversCachedAt < 5 * 60000) return driversCache;
  const listId = await findList("Drivers");
  const sid = await resolveSite();
  const out = [];
  let url = `/sites/${sid}/lists/${listId}/items?expand=fields&$top=200`;
  while (url) {
    const page = await graphFetch(url);
    for (const item of page.value || []) {
      const f = item.fields || {};
      out.push({
        id: String(item.id),
        name1: String(f.Title || "").trim(),
        name2: String(f.Name2 || "").trim(),
        truck: String(f.Truck || "").trim(),
        location: String(f.Location || "").trim(),
      });
    }
    url = page["@odata.nextLink"] || null;
  }
  driversCache = out.filter((d) => d.name1);
  driversCachedAt = Date.now();
  return driversCache;
}

export function dispatchDriverLabel(d) {
  if (!d) return "";
  const names = [d.name1, d.name2].filter(Boolean).join(" / ");
  return d.truck ? `${names} · ${d.truck}` : names;
}

function driverNameForJob(d) {
  if (!d) return "";
  return d.truck ? `${d.name1 || "?"} (Truck ${d.truck})` : d.name1 || "";
}

function itemToJob(item) {
  const f = item.fields || {};
  return {
    spId: String(item.id),
    date: String(f.JobDate || ""),
    driverId: String(f.DriverId || ""),
    type: String(f.JobType || "normal"),
    origin: String(f.Origin || ""),
    destination: String(f.Destination || ""),
    loadType: String(f.LoadType || ""),
    loadBoardRef: String(f.LoadboardRef || ""),
    notes: String(f.Notes || ""),
    sortOrder: Number(f.SortOrder) || 0,
  };
}

// All job cards for one driver on one day (YYYY-MM-DD).
export async function fetchJobsFor(driverId, dateIso) {
  const listId = await findList("Jobs");
  const sid = await resolveSite();
  const base = `/sites/${sid}/lists/${listId}/items?expand=fields&$top=200`;
  let items = [];
  try {
    // Filtering on a non-indexed column needs this Prefer header; fall back
    // to a full read if the tenant refuses it.
    let url = `${base}&$filter=fields/JobDate eq '${dateIso}'`;
    while (url) {
      const page = await graphFetch(url, { headers: { Prefer: "HonorNonIndexedQueriesWarningMayFailRandomly" } });
      items.push(...(page.value || []));
      url = page["@odata.nextLink"] || null;
    }
  } catch (err) {
    items = [];
    let url = base;
    while (url) {
      const page = await graphFetch(url);
      items.push(...(page.value || []));
      url = page["@odata.nextLink"] || null;
    }
  }
  return items
    .map(itemToJob)
    .filter((j) => j.date === dateIso && String(j.driverId) === String(driverId));
}

export function loadRefFor(load) {
  return `Load ${load._spItemId}: ${load.label || "Load"}`.slice(0, 255);
}

// Point an existing job card at this load.
export async function linkJobToLoad(jobSpId, load) {
  const listId = await findList("Jobs");
  const sid = await resolveSite();
  await graphFetch(`/sites/${sid}/lists/${listId}/items/${jobSpId}/fields`, {
    method: "PATCH",
    body: JSON.stringify({ LoadboardRef: loadRefFor(load) }),
  });
  return jobSpId;
}

// Create a new job card for this load's driver + day, already linked.
export async function createJobForLoad(load, driver, existingCount) {
  const listId = await findList("Jobs");
  const sid = await resolveSite();
  const notes = load.horses ? `Horses: ${load.horses}` : "";
  const fields = {
    Title: `${load.origin || "?"} -> ${load.destination || "?"}`.slice(0, 255),
    JobDate: load.tripDate,
    DriverId: String(driver.id),
    DriverName: driverNameForJob(driver),
    SortOrder: (existingCount || 0) + 1,
    JobType: "normal",
    MainTime: "",
    Technician: "",
    Origin: load.origin || "",
    OriginFarm: "",
    Destination: load.destination || "",
    DestinationFarm: "",
    AdditionalStops: "",
    LeaveYardTime: "",
    LoadTime: "",
    LoadType: "",
    LoadboardRef: loadRefFor(load),
    Notes: notes.slice(0, 255),
  };
  const created = await graphFetch(`/sites/${sid}/lists/${listId}/items`, {
    method: "POST",
    body: JSON.stringify({ fields }),
  });
  return String(created.id);
}
