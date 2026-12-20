import React, { useState, useEffect, useMemo, useRef } from "react";
import Departures from "./src/Departures.jsx";
import OrderForm from "./src/OrderForm.jsx";
import { fetchAppOrders, createAppOrder, updateAppOrder, markCompleted, markCanceled } from "./src/sharepoint.js";
import { fetchBuiltLoads, createBuiltLoad, updateBuiltLoad, deleteBuiltLoad, setBuiltLoadJobRef, hasLayoutColumn, setBuiltLoadLayout } from "./src/builtLoads.js";
import LoadDiagramModal from "./src/LoadDiagram.jsx";
import { parseLayout, horsesFromOrders, layoutLines } from "./src/trailerLayout.js";
import { fetchDispatchDrivers, dispatchDriverLabel, fetchJobsFor, linkJobToLoad, createJobForLoad } from "./src/dispatchLink.js";
import { toIsoDate } from "./src/voiceParse.js";
import { canListen, listenOnce, say, isYes, isNo, stopListening } from "./src/speech.js";
import LoadVoicePanel from "./src/LoadVoice.jsx";
import LinkPrompt from "./src/LinkPrompt.jsx";
import FindOrderPanel from "./src/FindOrder.jsx";

const ORDERS_JSON_URL = "data/orders.json";
const POLL_INTERVAL_MS = 30000;
const CREATED_LOADS_STORAGE_KEY = "sallee-load-board:created-loads:v1";

function loadCreatedLoads() {
  try {
    const raw = localStorage.getItem(CREATED_LOADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCreatedLoads(loads) {
  try {
    localStorage.setItem(CREATED_LOADS_STORAGE_KEY, JSON.stringify(loads));
  } catch {
  }
}

function generateId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const SNAPSHOT_ORDERS = [];

const DEFAULT_CAPACITY = 21;

// Phone fixes for the page header (the rest of the page is styled inline).
const LB_PHONE_CSS = `
@media (max-width:760px){
  .lb-head{padding:16px 14px 0!important}
  .lb-head>div:first-child{flex-wrap:wrap;gap:14px}
  .lb-actions{flex-wrap:wrap;width:100%;gap:8px!important;align-items:center!important}
  .lb-actions>button{flex:1 1 auto;padding:11px 12px!important}
  .lb-clock{display:none}
  .lb-stats{flex-wrap:wrap;gap:6px 16px!important;font-size:12px!important}
  .lb-pad{padding:14px 14px 0!important}
}`;
const STALL_UNIT = 1.5;

const TRACK_ADDRESSES = {
  "CHURCHILL": "700 Central Ave, Louisville, KY 40208",
  "BELMONT": "2150 Hempstead Turnpike, Elmont, NY 11003",
  "SARATOGA": "267 Union Ave, Saratoga Springs, NY 12866",
  "KEENELAND": "4201 Versailles Rd, Lexington, KY 40510",
  "TURFWAY": "7500 Turfway Rd, Florence, KY 41042",
  "LAUREL": "198 Laurel Race Track Rd, Laurel, MD 20725",
  "MONMOUTH": "175 Oceanport Ave, Oceanport, NJ 07757",
  "PARX": "2999 Street Rd, Bensalem, PA 19020",
  "DELAWARE": "777 Delaware Park Blvd, Wilmington, DE 19804",
  "FAIR HILL": "3400 Training Center Dr, Fair Hill, MD 21921",
  "COLONIAL DOWNS": "10515 Colonial Downs Pkwy, New Kent, VA 23124",
  "GULF": "901 S Federal Hwy, Hallandale Beach, FL 33009",
  "FAIRGROUNDS": "1751 Gentilly Blvd, New Orleans, LA 70119",
  "PAYSON": "3103 SE Fox Brown Rd, Indiantown, FL 34956",
  "WOODBINE": "555 Rexdale Blvd, Toronto, ON M9W 5L2, Canada",
  "OAKLAWN": "2705 Central Ave, Hot Springs, AR 71901",
  "CHARLESTOWN": "750 Hollywood Dr, Charles Town, WV 25414",
  "ELLIS": "3300 US Hwy 41 N, Henderson, KY 42420",
  "HORSESHOE INDIANA": "4200 N Michigan Rd, Shelbyville, IN 46176",
  "FINGER LAKES": "5857 NY-96, Farmington, NY 14425",
  "PENN NATIONAL": "777 Hollywood Blvd, Grantville, PA 17028",
  "PRESQUE ISLE": "8199 Perry Hwy, Erie, PA 16509",
  "TAMPA BAY": "11225 Racetrack Rd, Oldsmar, FL 34677",
  "FORT ERIE": "230 Catherine St, Fort Erie, ON L2A 2M9, Canada",
  "KENTUCKY DOWNS": "5629 Nashville Rd, Franklin, KY 42134",
  "PMTC": "12295 Sabal Trace Pkwy, Boynton Beach, FL 33472",
};

function resolveTrackAddress(trackName) {
  if (!trackName) return null;
  const key = trackName.trim().toUpperCase();
  return TRACK_ADDRESSES[key] || trackName;
}

function bestDirectionsLocation(trackName, farmName, region) {
  if (trackName) return resolveTrackAddress(trackName);
  if (farmName) return `${farmName}, ${region}`;
  return region;
}

function loadKey(o) {
  return String(o.id);
}

// Builds a link to the standalone print view (print.html) for a set of
// orders, carrying just enough context (label/driver/trip date) to prefill
// that page's printout. print.html re-fetches data/orders.json itself, so
// this only ever needs to pass order ids, not the order data.
function buildPrintHref(orders, { label, driver, tripDate } = {}) {
  const params = new URLSearchParams();
  params.set("ids", orders.map((o) => o.id).join(","));
  if (label) params.set("label", label);
  if (driver) params.set("driver", driver);
  if (tripDate) params.set("tripDate", tripDate);
  return `print.html?${params.toString()}`;
}

function buildLoads(orders) {
  const map = new Map();
  for (const o of orders) {
    const key = loadKey(o);
    if (!map.has(key)) {
      map.set(key, {
        key,
        origin: o.origin,
        originTrack: o.originTrack,
        destination: o.destination,
        track: o.track,
        orders: [],
      });
    }
    map.get(key).orders.push(o);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.origin !== b.origin) return a.origin.localeCompare(b.origin);
    if (a.destination !== b.destination) return a.destination.localeCompare(b.destination);
    return (a.track || "").localeCompare(b.track || "");
  });
}

function requestedDateSummary(load) {
  const dates = Array.from(
    new Set(load.orders.map((o) => o.requestedDates || "date flexible"))
  );
  if (dates.length === 1) return { text: dates[0], mismatched: false };
  return { text: "MULTIPLE DATES", mismatched: true };
}

function stallsBooked(load) {
  return load.orders.reduce((sum, o) => sum + (Number(o.stallSpace) || 0), 0);
}

function originNameOf(o) {
  return o.originTrainer || o.originFarm || null;
}

function destinationNameOf(o) {
  return o.destinationTrainer || o.destinationFarm || null;
}

function combinedName(o) {
  const a = originNameOf(o);
  const b = destinationNameOf(o);
  return a && b ? `${a} → ${b}` : a || b || "Unassigned trainer/farm";
}

function uniqueList(items, getter) {
  const out = [];
  for (const item of items) {
    const v = getter(item);
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

function joinWithMore(list, max = 2) {
  if (list.length === 0) return null;
  if (list.length <= max) return list.join(", ");
  return `${list.slice(0, max).join(", ")} +${list.length - max} more`;
}

function statusFor(booked, capacity) {
  if (booked >= capacity) return booked > capacity ? "OVERBOOKED" : "FULL";
  if (booked >= capacity * 0.7) return "FILLING";
  return "OPEN";
}

const STATUS_STYLE = {
  OPEN: { color: "#7be0a8", label: "OPEN" },
  FILLING: { color: "#e8c96a", label: "FILLING" },
  FULL: { color: "#ff9d5c", label: "FULLY BOOKED" },
  OVERBOOKED: { color: "#ff6b6b", label: "OVERBOOKED" },
};

function Flap({ ch }) {
  return (
    <span
      style={{
        display: "inline-block",
        minWidth: "0.62em",
        textAlign: "center",
      }}
    >
      {ch}
    </span>
  );
}

function FlapText({ text, size = 15, color = "#f0c95a", weight = 700, spacing = 1 }) {
  return (
    <span
      style={{
        fontFamily:
          "ui-monospace, SFMono-Regular, 'Courier New', Courier, monospace",
        fontSize: size,
        fontWeight: weight,
        letterSpacing: spacing,
        color,
        whiteSpace: "pre",
      }}
    >
      {text.split("").map((c, i) => (
        <Flap key={i} ch={c} />
      ))}
    </span>
  );
}

function formatStalls(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

// Human label for a single horse's stall space -- "1 box" for a full
// 3-stall space, "1.5 stall" for a half/single unit, otherwise a plain
// fallback so unusual values still render sensibly.
function stallLabel(n) {
  if (n === 3) return "1 box";
  if (n === 1.5) return "1.5 stall";
  if (n === null || n === undefined) return "— stall";
  return `${formatStalls(n)} stall${n === 1 ? "" : "s"}`;
}

// Returns this order's horses as a flat list of {name, stallSpace}.
// Orders synced with the new HORSE NAME(S) / STALL SPACE format already
// carry a `horses` array. Older orders synced before that (or ones with
// nothing in HORSE NAME(S)) fall back to a single unnamed horse using
// the order's total stallSpace, so nothing already on the board breaks.
function orderHorses(o) {
  if (Array.isArray(o.horses) && o.horses.length) {
    return o.horses.map((h) => ({
      name: h.name || null,
      stallSpace: Number(h.stallSpace) || 0,
    }));
  }
  return [{ name: null, stallSpace: Number(o.stallSpace) || 0 }];
}

function StallStrip({ load, capacity, onCapacityChange }) {
  const orders = load.orders;
  const totalUnits = Math.round(capacity / STALL_UNIT);
  let cursor = 0;
  const placed = [];
  const overflow = [];
  const palette = [
    "#3fa66b", "#3f8fa6", "#a68f3f", "#8a5fd6", "#d65f9a", "#5fd6c6", "#d68a5f",
  ];

  // Flatten every order into its individual horses -- each horse gets
  // its own block sized to its own stall space, but horses from the
  // same order share a color (by orderIdx) so the grouping still reads
  // clearly even though they're now visually separate segments.
  orders.forEach((o, orderIdx) => {
    const horses = orderHorses(o);
    const color = palette[orderIdx % palette.length];
    horses.forEach((h, horseIdx) => {
      const span = Math.max(1, Math.round((Number(h.stallSpace) || 0) / STALL_UNIT));
      if (cursor >= totalUnits) {
        overflow.push({ order: o, horse: h });
        return;
      }
      const start = cursor;
      const end = Math.min(totalUnits, cursor + span);
      placed.push({
        order: o,
        horse: h,
        orderIdx,
        horseIdx,
        color,
        start,
        end,
        span: end - start,
      });
      cursor = end;
    });
  });

  const openUnits = Math.max(0, totalUnits - cursor);
  const bookedStalls = stallsBooked(load);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <div style={{ fontSize: 12, letterSpacing: 1, color: "#9fb8a8", fontFamily: "ui-monospace, monospace" }}>
          TRAILER CAPACITY
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            onClick={() => onCapacityChange(Math.max(STALL_UNIT, capacity - STALL_UNIT))}
            style={btnSmall}
          >
            −
          </button>
          <div style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700, color: "#f0c95a", minWidth: 70, textAlign: "center" }}>
            {formatStalls(capacity)} stalls
          </div>
          <button
            onClick={() => onCapacityChange(capacity + STALL_UNIT)}
            style={btnSmall}
          >
            +
          </button>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: 4,
          padding: 8,
          background: "#07130d",
          borderRadius: 10,
          border: "1px solid #1d3527",
          flexWrap: "wrap",
        }}
      >
        {placed.map((p, idx) => {
          const prev = placed[idx - 1];
          // A visible separator (not just the ordinary 4px flex gap)
          // between horses that share the same order -- so two same-
          // color blocks sitting together still read as two horses,
          // not one.
          const showSeparator = prev && prev.orderIdx === p.orderIdx;
          const name = p.horse.name || originNameOf(p.order) || destinationNameOf(p.order) || "Unassigned";
          const key = `${p.order.id ?? p.orderIdx}-${p.horseIdx}`;
          return (
            <React.Fragment key={key}>
              {showSeparator && (
                <div
                  aria-hidden="true"
                  style={{
                    width: 6,
                    alignSelf: "stretch",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#4a6a58",
                    fontSize: 14,
                    fontWeight: 900,
                  }}
                >
                  ┊
                </div>
              )}
              <div
                title={`${name} — ${stallLabel(p.horse.stallSpace)}`}
                style={{
                  flex: `${p.span} 1 0`,
                  minWidth: p.span * 46,
                  height: 50,
                  borderRadius: 6,
                  background: p.color,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 6px",
                  overflow: "hidden",
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    color: "#06110b",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    maxWidth: "100%",
                  }}
                >
                  {name}
                </span>
                <span style={{ fontSize: 10, color: "#0a2417", fontWeight: 700, marginTop: 1 }}>
                  {stallLabel(p.horse.stallSpace)}
                </span>
              </div>
            </React.Fragment>
          );
        })}
        {Array.from({ length: openUnits }).map((_, i) => (
          <div
            key={`open-${i}`}
            style={{
              flex: "1 1 0",
              minWidth: 46,
              height: 50,
              borderRadius: 6,
              border: "1.5px dashed #2c4a3a",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 10,
              color: "#4a6a58",
              fontWeight: 700,
              letterSpacing: 0.5,
            }}
          >
            OPEN
          </div>
        ))}
      </div>

      <div style={{ marginTop: 6, fontSize: 12, color: "#7f9c8c", fontFamily: "ui-monospace, monospace" }}>
        {formatStalls(bookedStalls)} of {formatStalls(capacity)} stalls booked · {formatStalls(openUnits * STALL_UNIT)} open
      </div>

      {overflow.length > 0 && (
        <div
          style={{
            marginTop: 14,
            padding: "12px 14px",
            background: "rgba(255,107,107,0.1)",
            border: "1px solid #ff6b6b",
            borderRadius: 10,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 800, color: "#ff6b6b", letterSpacing: 1 }}>
            {overflow.length} HORSE{overflow.length === 1 ? "" : "S"} OVER CAPACITY
          </div>
          <div style={{ fontSize: 12, color: "#e0a3a3", marginTop: 4 }}>
            These don't fit on this trailer as sized — raise the capacity above, or plan a second load.
          </div>
        </div>
      )}
    </div>
  );
}

const btnSmall = {
  width: 28,
  height: 28,
  borderRadius: 6,
  border: "1px solid #2c4a3a",
  background: "#0f2419",
  color: "#e8c96a",
  fontWeight: 800,
  fontSize: 16,
  cursor: "pointer",
  lineHeight: "1",
};

function LoadModal({ load, capacity, onCapacityChange, onClose, onEditAppOrder }) {
  const booked = stallsBooked(load);
  const status = statusFor(booked, capacity);
  const s = STATUS_STYLE[status];
  const dateGroups = new Set(load.orders.map((o) => o.requestedDates || "date flexible"));
  const datesMismatched = dateGroups.size > 1;

  const firstOrder = load.orders[0] || {};
  const directionsHref = `https://www.google.com/maps/dir/?${new URLSearchParams({
    api: "1",
    origin: bestDirectionsLocation(load.originTrack, firstOrder.originFarm, load.origin),
    destination: bestDirectionsLocation(load.track, firstOrder.destinationFarm, load.destination),
  }).toString()}`;

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(4,10,7,0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 50,
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 640,
          maxHeight: "88vh",
          overflowY: "auto",
          background: "#0b1c14",
          border: "1px solid #22402f",
          borderRadius: 16,
          boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
        }}
      >
        <div style={{ padding: "22px 26px", borderBottom: "1px solid #1d3527" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <div style={{ fontSize: 11, letterSpacing: 3, color: "#7f9c8c", fontFamily: "ui-monospace, monospace" }}>
                LOAD DETAIL
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 4 }}>
                <FlapText text={load.origin} size={26} />
                <span style={{ color: "#4a6a58", fontSize: 22 }}>→</span>
                <FlapText text={load.destination} size={26} />
              </div>
              <div style={{ display: "flex", gap: 16, marginTop: 4, fontSize: 13, color: "#9fb8a8" }}>
                {load.originTrack && <span>via {load.originTrack}</span>}
                {load.track && <span>via {load.track}</span>}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <a
                  href={directionsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 12px",
                    borderRadius: 8,
                    border: "1px solid #2c4a3a",
                    color: "#7be0a8",
                    fontSize: 12,
                    fontWeight: 700,
                    textDecoration: "none",
                    width: "fit-content",
                  }}
                >
                  🧭 Get Directions
                </a>
                <a
                  href={buildPrintHref(load.orders, { label: `${load.origin} → ${load.destination}` })}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 12px",
                    borderRadius: 8,
                    border: "1px solid #2c4a3a",
                    color: "#f0c95a",
                    fontSize: 12,
                    fontWeight: 700,
                    textDecoration: "none",
                    width: "fit-content",
                  }}
                >
                  🖨 Print
                </a>
              </div>
            </div>
            <button onClick={onClose} style={{ ...btnSmall, width: 32, height: 32, fontSize: 18 }}>
              ×
            </button>
          </div>
          <div style={{ marginTop: 12, display: "inline-block", padding: "4px 12px", borderRadius: 999, border: `1px solid ${s.color}`, color: s.color, fontSize: 12, fontWeight: 800, letterSpacing: 1 }}>
            {s.label}
          </div>
        </div>

        <div style={{ padding: "22px 26px" }}>
          <StallStrip load={load} capacity={capacity} onCapacityChange={onCapacityChange} />

          {(() => {
            const totalHorses = load.orders.reduce((sum, o) => sum + orderHorses(o).length, 0);
            return (
              <div style={{ marginTop: 22, fontSize: 11, letterSpacing: 2, color: "#7f9c8c", fontFamily: "ui-monospace, monospace", marginBottom: 10 }}>
                PASSENGER MANIFEST — {totalHorses} {totalHorses === 1 ? "HORSE" : "HORSES"} · {load.orders.length} {load.orders.length === 1 ? "REQUEST" : "REQUESTS"}
              </div>
            );
          })()}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {load.orders.map((o) => {
              const orderDate = o.requestedDates || "date flexible";
              const horses = orderHorses(o);
              return (
                <div
                  key={o.id}
                  style={{
                    padding: "10px 14px",
                    background: "#0f2419",
                    borderRadius: 10,
                    border: datesMismatched ? "1px solid #6b4a1f" : "1px solid #1d3527",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontWeight: 700, color: "#eaf3ec", fontSize: 14 }}>
                        {combinedName(o)}
                      </div>
                      <div style={{ fontSize: 12, color: "#8fae9c", marginTop: 2 }}>
                        Requested by {o.requestedBy || "—"} ·{" "}
                        <span style={{ fontWeight: 800, color: datesMismatched ? "#f0a95a" : "#c9dcd0", fontSize: 13 }}>
                          {orderDate}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontSize: 11, color: "#6f8c7c", textAlign: "right" }}>taken by {o.takenBy || "—"}</div>
                  </div>

                  <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
                    {horses.map((h, i) => (
                      <div
                        key={i}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "6px 10px",
                          background: "#0a1c13",
                          borderRadius: 6,
                        }}
                      >
                        <div style={{ fontSize: 13, color: "#eaf3ec" }}>
                          {h.name || combinedName(o)}
                        </div>
                        <div style={{ fontFamily: "ui-monospace, monospace", color: "#f0c95a", fontWeight: 800, fontSize: 13 }}>
                          {stallLabel(h.stallSpace)}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div style={{ marginTop: 8, display: "flex", justifyContent: "flex-end" }}>
                    {o.source === "app" && onEditAppOrder ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditAppOrder(o);
                        }}
                        style={{
                          background: "transparent",
                          border: "1px solid #2c4a3a",
                          color: "#f0c95a",
                          borderRadius: 6,
                          padding: "4px 10px",
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        ✎ Edit / close out
                      </button>
                    ) : (
                      <span style={{ fontSize: 11, color: "#4a6a58", fontStyle: "italic" }}>from spreadsheet</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

const labelStyle = {
  fontSize: 10,
  letterSpacing: 2,
  color: "#6f8c7c",
  fontWeight: 700,
  fontFamily: "ui-monospace, monospace",
};

const selectStyle = {
  background: "#0f2419",
  border: "1px solid #2c4a3a",
  color: "#eaf3ec",
  borderRadius: 8,
  padding: "8px 10px",
  fontSize: 13,
  fontFamily: "ui-monospace, monospace",
  outline: "none",
};

function BuildLoadModal({ pool, origins, destinations, initial, prefill, drivers = [], storageNote, nextLoadNumber, onSave, onDelete, onClose }) {
  const editing = !!initial;
  const start = initial || prefill || {};
  const [origin, setOrigin] = useState(start.origin || "");
  const [destination, setDestination] = useState(start.destination || "");
  const [selectedIds, setSelectedIds] = useState(() => new Set(initial?.orderIds || []));
  const [label, setLabel] = useState(initial?.label || `Load #${nextLoadNumber}`);
  const [driver, setDriver] = useState(start.driver || "");
  const [driverId, setDriverId] = useState(start.driverId || "");
  // Trip date is stored as YYYY-MM-DD (date picker) so it can be matched to the
  // Dispatch Board; older free-text dates that can't be read stay as text.
  const startIso = toIsoDate(start.tripDate || "");
  const [tripDate, setTripDate] = useState(startIso || start.tripDate || "");
  const tripDateIsText = !!tripDate && !/^\d{4}-\d{2}-\d{2}$/.test(tripDate);
  const [capacity, setCapacity] = useState(start.capacity || DEFAULT_CAPACITY);
  const [voiceStatus, setVoiceStatus] = useState("");

  const selectedOrders = useMemo(
    () => pool.filter((o) => selectedIds.has(o.id)),
    [pool, selectedIds]
  );
  const previewLoad = { orders: selectedOrders };
  const booked = stallsBooked(previewLoad);
  const hasLane = !!origin && !!destination;
  const laneMatches = useMemo(
    () => (hasLane ? pool.filter((o) => o.origin === origin && o.destination === destination) : []),
    [pool, origin, destination, hasLane]
  );

  function toggleOrder(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function autoFillToCapacity() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      let total = selectedOrders.reduce((sum, o) => sum + (Number(o.stallSpace) || 0), 0);
      for (const o of laneMatches) {
        if (next.has(o.id)) continue;
        const stall = Number(o.stallSpace) || 0;
        if (total + stall > capacity) continue;
        next.add(o.id);
        total += stall;
      }
      return next;
    });
  }

  function handleSave() {
    if (selectedIds.size === 0) return;
    stopListening();
    onSave(
      {
        ...(initial || {}),
        id: initial?.id || generateId(),
        label: label.trim() || `Load #${nextLoadNumber}`,
        origin: origin || selectedOrders[0]?.origin || "",
        destination: destination || selectedOrders[0]?.destination || "",
        driver: driver.trim(),
        driverId: driverId || "",
        tripDate: tripDate.trim(),
        capacity,
        orderIds: Array.from(selectedIds),
      },
      { fromVoice: !!(prefill && prefill.fromVoice) }
    );
  }

  // Opened from voice: run Auto-fill once, then read the result back and
  // listen for "yes" to create the load.
  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;
  const bookedRef = useRef(0);
  bookedRef.current = booked;
  const countRef = useRef(0);
  countRef.current = selectedIds.size;
  useEffect(() => {
    if (!prefill || editing) return;
    if (prefill.autoFill && hasLane) autoFillToCapacity();
    if (!prefill.fromVoice) return;
    let live = true;
    const t = setTimeout(async () => {
      const n = countRef.current;
      const msg = n
        ? `${n} request${n === 1 ? "" : "s"}, ${formatStalls(bookedRef.current)} stalls on it. Say yes to create the load.`
        : "No open requests matched this lane. You can still pick some, then click Create load.";
      const spoke = await say(msg);
      if (!n || !spoke || !canListen || !live) return;
      setVoiceStatus("🎤 Listening for “yes” or “cancel”…");
      try {
        const heard = await listenOnce();
        if (!live) return;
        setVoiceStatus("");
        if (isYes(heard)) handleSaveRef.current();
        else if (isNo(heard)) onClose();
        else if (heard) setVoiceStatus(`Heard “${heard}” — click Create load when ready.`);
      } catch {
        setVoiceStatus("");
      }
    }, 350);
    return () => { live = false; clearTimeout(t); stopListening(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onDriverInput(v) {
    setDriver(v);
    const match = drivers.find((d) => dispatchDriverLabel(d).toUpperCase() === v.trim().toUpperCase());
    setDriverId(match ? match.id : "");
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(4,10,7,0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 60,
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 680,
          maxHeight: "90vh",
          overflowY: "auto",
          background: "#0b1c14",
          border: "1px solid #22402f",
          borderRadius: 16,
          boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
        }}
      >
        <div style={{ padding: "22px 26px", borderBottom: "1px solid #1d3527" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <div style={{ fontSize: 11, letterSpacing: 3, color: "#7f9c8c", fontFamily: "ui-monospace, monospace" }}>
                {editing ? "EDIT LOAD" : "BUILD A LOAD"}
              </div>
              <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>
                {label || "Untitled load"}
              </div>
              <div style={{ fontSize: 12, color: "#7f9c8c", marginTop: 4 }}>
                {storageNote || "This never touches the ORDERS sheet — it's just a local grouping in this browser."}
              </div>
            </div>
            <button onClick={onClose} style={{ ...btnSmall, width: 32, height: 32, fontSize: 18 }}>
              ×
            </button>
          </div>
        </div>

        <div style={{ padding: "22px 26px" }}>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label style={labelStyle}>ORIGIN</label>
              <select value={origin} onChange={(e) => setOrigin(e.target.value)} style={selectStyle}>
                <option value="">Choose origin…</option>
                {origins.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
            </div>
            <div style={{ fontSize: 18, color: "#3f5f4d", marginTop: 18 }}>→</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label style={labelStyle}>DESTINATION</label>
              <select value={destination} onChange={(e) => setDestination(e.target.value)} style={selectStyle}>
                <option value="">Choose destination…</option>
                {destinations.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 22 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 140px" }}>
              <label style={labelStyle}>LOAD NAME</label>
              <input value={label} onChange={(e) => setLabel(e.target.value)} style={selectStyle} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 140px" }}>
              <label style={labelStyle}>DRIVER (OPTIONAL)</label>
              <input
                value={driver}
                onChange={(e) => onDriverInput(e.target.value)}
                placeholder={drivers.length ? "Pick or type…" : "—"}
                list="sallee-dispatch-drivers"
                style={selectStyle}
                title={driverId ? "Matched to the Dispatch Board's driver list" : ""}
              />
              <datalist id="sallee-dispatch-drivers">
                {drivers.map((d) => (
                  <option key={d.id} value={dispatchDriverLabel(d)} />
                ))}
              </datalist>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 140px" }}>
              <label style={labelStyle}>TRIP DATE (OPTIONAL)</label>
              {tripDateIsText ? (
                <input value={tripDate} onChange={(e) => setTripDate(e.target.value)} placeholder="—" style={selectStyle} title="Older free-text date — clear it to get the date picker" />
              ) : (
                <input type="date" value={tripDate} onChange={(e) => setTripDate(e.target.value)} style={selectStyle} />
              )}
            </div>
          </div>

          {voiceStatus && (
            <div style={{ fontSize: 13, color: "#ff8a80", fontWeight: 700, marginBottom: 12 }}>{voiceStatus}</div>
          )}
          <StallStrip load={previewLoad} capacity={capacity} onCapacityChange={setCapacity} />

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 22, marginBottom: 10 }}>
            <div style={{ fontSize: 11, letterSpacing: 2, color: "#7f9c8c", fontFamily: "ui-monospace, monospace" }}>
              {hasLane ? `OPEN REQUESTS ON THIS LANE — ${laneMatches.length}` : "OPEN REQUESTS"}
            </div>
            <button
              onClick={autoFillToCapacity}
              disabled={!hasLane}
              title={hasLane ? "" : "Pick an origin and a destination first"}
              style={{
                ...btnSmall,
                width: "auto",
                padding: "0 12px",
                height: 30,
                fontSize: 11,
                opacity: hasLane ? 1 : 0.4,
                cursor: hasLane ? "pointer" : "not-allowed",
              }}
            >
              Auto-fill to capacity
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 280, overflowY: "auto" }}>
            {!hasLane && (
              <div style={{ padding: "18px 4px", color: "#6f8c7c", fontSize: 13 }}>
                Pick both an origin and a destination above — a load only ever pulls requests that match both exactly, so nothing gets mixed onto the wrong truck.
              </div>
            )}
            {hasLane && laneMatches.length === 0 && (
              <div style={{ padding: "18px 4px", color: "#6f8c7c", fontSize: 13 }}>
                No open requests match this exact lane right now.
              </div>
            )}
            {laneMatches.map((o) => {
              const checked = selectedIds.has(o.id);
              return (
                <label
                  key={o.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "10px 14px",
                    background: checked ? "rgba(240,201,90,0.08)" : "#0f2419",
                    border: `1px solid ${checked ? "#f0c95a" : "#1d3527"}`,
                    borderRadius: 10,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleOrder(o.id)} />
                    <div>
                      <div style={{ fontWeight: 700, color: "#eaf3ec", fontSize: 14 }}>
                        {combinedName(o)}
                      </div>
                      <div style={{ fontSize: 12, color: "#8fae9c", marginTop: 2 }}>
                        {o.origin}{o.originTrack ? ` (${o.originTrack})` : ""} → {o.destination}{o.track ? ` (${o.track})` : ""} · Requested by {o.requestedBy || "—"} · {o.requestedDates || "date flexible"}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontFamily: "ui-monospace, monospace", color: "#f0c95a", fontWeight: 800, whiteSpace: "nowrap", marginLeft: 12 }}>
                    {formatStalls(o.stallSpace)} stall{o.stallSpace === 1 ? "" : "s"}
                  </div>
                </label>
              );
            })}
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 24 }}>
            <div>
              {editing && (
                <button
                  onClick={() => {
                    window.confirm("Delete this load? Its orders go back to the open board.") && onDelete();
                  }}
                  style={{
                    background: "transparent",
                    border: "1px solid #ff6b6b",
                    color: "#ff6b6b",
                    borderRadius: 8,
                    padding: "10px 16px",
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  Delete load
                </button>
              )}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button
                onClick={onClose}
                style={{
                  background: "transparent",
                  border: "1px solid #2c4a3a",
                  color: "#9fb8a8",
                  borderRadius: 8,
                  padding: "10px 16px",
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={selectedIds.size === 0}
                style={{
                  background: selectedIds.size === 0 ? "#2c4a3a" : "#f0c95a",
                  color: selectedIds.size === 0 ? "#6f8c7c" : "#0a2417",
                  border: "none",
                  borderRadius: 8,
                  padding: "10px 20px",
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: selectedIds.size === 0 ? "not-allowed" : "pointer",
                }}
              >
                {editing ? "Save changes" : "Create load"} · {formatStalls(booked)} stall{booked === 1 ? "" : "s"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function prettyTripDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || "")) return v || "";
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "numeric", day: "numeric" });
}

function CreatedLoadRow({ load, resolvedOrders, capacity, onClick, onDelete, onLink, onDiagram, localOnly }) {
  const booked = stallsBooked({ orders: resolvedOrders });
  const status = statusFor(booked, capacity);
  const s = STATUS_STYLE[status];

  return (
    <div
      onClick={onClick}
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "14px 18px",
        background: "#0b1c14",
        border: "1px solid #1d3527",
        borderRadius: 12,
        cursor: "pointer",
        gap: 12,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 900, fontSize: 15 }}>{load.label}</span>
          <span style={{ fontSize: 13, color: "#9fb8a8", fontFamily: "ui-monospace, monospace" }}>
            {load.origin || "?"} → {load.destination || "?"}
          </span>
        </div>
        <div style={{ fontSize: 12, color: "#7f9c8c", marginTop: 4 }}>
          {resolvedOrders.length} {resolvedOrders.length === 1 ? "request" : "requests"}
          {load.driver ? ` · driver: ${load.driver}` : ""}
          {load.tripDate ? ` · ${prettyTripDate(load.tripDate)}` : ""}
          {load.jobRef ? <span style={{ color: "#7be0a8", fontWeight: 700 }}> · 🔗 on dispatch board</span> : null}
          {localOnly ? <span style={{ color: "#f0a95a", fontWeight: 700 }}> · only in this browser</span> : null}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
        <div style={{ fontFamily: "ui-monospace, monospace", fontSize: 13, color: "#e8c96a", fontWeight: 700, whiteSpace: "nowrap" }}>
          {formatStalls(booked)} / {formatStalls(capacity)}
        </div>
        <span
          style={{
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: 1,
            padding: "5px 10px",
            borderRadius: 999,
            border: `1px solid ${s.color}`,
            color: s.color,
            whiteSpace: "nowrap",
          }}
        >
          {s.label}
        </span>
        {onDiagram && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDiagram();
            }}
            title={load.layout ? "Load diagram (saved)" : "Load diagram — where each horse rides"}
            style={{ ...btnSmall, width: 28, height: 28, fontSize: 13, color: load.layout ? "#7be0a8" : undefined }}
          >
            🗺
          </button>
        )}
        {onLink && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onLink();
            }}
            title={load.jobRef ? "Change which job card this load is linked to" : "Link this load to the driver's job card on the Dispatch Board"}
            style={{ ...btnSmall, width: 28, height: 28, fontSize: 13, color: load.jobRef ? "#7be0a8" : undefined }}
          >
            🔗
          </button>
        )}
        <a
          href={buildPrintHref(resolvedOrders, { label: load.label, driver: load.driver, tripDate: load.tripDate })}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          title="Print this load"
          style={{ ...btnSmall, width: 28, height: 28, fontSize: 13, display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}
        >
          🖨
        </a>
        <button
          onClick={(e) => {
            e.stopPropagation();
            window.confirm(`Delete "${load.label}"? Its orders go back to the open board.`) && onDelete();
          }}
          style={{ ...btnSmall, width: 28, height: 28, fontSize: 14, color: "#ff9d9d", borderColor: "#4a2c2c" }}
        >
          ×
        </button>
      </div>
    </div>
  );
}

// Built loads: when signed in and the "Built Loads" SharePoint list exists,
// loads live there (shared by everyone, polled like the Load Orders list).
// mode: "local" (signed out) | "missing" (list not created yet) |
// "error" (couldn't read it) | "sharepoint".
function useBuiltLoads(enabled) {
  const [spLoads, setSpLoads] = useState([]);
  const [mode, setMode] = useState("local");
  const [error, setError] = useState(null);
  const pollRef = useRef(null);
  useEffect(() => {
    if (!enabled) {
      setMode("local");
      return;
    }
    let cancelled = false;
    async function poll() {
      try {
        const list = await fetchBuiltLoads();
        if (cancelled) return;
        setSpLoads(list);
        setMode("sharepoint");
        setError(null);
      } catch (err) {
        if (cancelled) return;
        if (err && err.code === "LIST_NOT_FOUND") {
          setMode((m) => (m === "sharepoint" ? m : "missing"));
        } else {
          console.error("Built Loads list read failed", err);
          setError(err);
          setMode((m) => (m === "sharepoint" ? m : "error"));
        }
      }
    }
    pollRef.current = poll;
    poll();
    const id = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [enabled]);
  return { spLoads, setSpLoads, mode, error, refresh: () => pollRef.current && pollRef.current() };
}

function useDispatchDrivers(enabled) {
  const [drivers, setDrivers] = useState([]);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchDispatchDrivers()
      .then((d) => !cancelled && setDrivers(d))
      .catch((err) => {
        console.warn("Couldn't read the Dispatch Board's Drivers list", err);
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return { drivers, error };
}

// Polls the "+ New Order" Load Orders SharePoint list (live, via the
// signed-in user's own Graph token) whenever sign-in is available. Kept
// completely separate from useLiveOrders()/data-orders.json below -- these
// are two independent data sources that only get combined by
// mergeAppOrders(), right before the board renders them.
function useAppOrders(enabled) {
  const [appOrders, setAppOrders] = useState([]);
  const [appOrdersError, setAppOrdersError] = useState(null);
  const [appOrdersLoaded, setAppOrdersLoaded] = useState(false);
  const pollMs =
    (typeof window !== "undefined" && window.SALLEE_LOAD_BOARD_CONFIG && window.SALLEE_LOAD_BOARD_CONFIG.pollIntervalMs) ||
    30000;

  useEffect(() => {
    if (!enabled) {
      setAppOrders([]);
      setAppOrdersError(null);
      setAppOrdersLoaded(false);
      return;
    }
    let cancelled = false;
    async function load() {
      try {
        const result = await fetchAppOrders();
        if (cancelled) return;
        setAppOrders(result);
        setAppOrdersError(null);
      } catch (err) {
        if (cancelled) return;
        console.error("Load Orders list fetch failed", err);
        setAppOrdersError(err);
      } finally {
        if (!cancelled) setAppOrdersLoaded(true);
      }
    }
    load();
    const interval = setInterval(load, pollMs);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [enabled, pollMs]);

  return { appOrders, setAppOrders, appOrdersError, appOrdersLoaded };
}

// App orders (the "+ New Order" SharePoint list) always win over a
// spreadsheet order sharing the same id -- in practice ids never collide
// (app orders are "sp-<itemId>"), this just keeps the merge safe either way.
// Lane text cleanup: the ORDERS sheet has "KENTUCKY" and "KENTUCKY " (trailing
// space) etc., which split one real lane into two and made Auto-fill miss orders.
// Every lane/track value is trimmed, inner spaces collapsed and upper-cased.
function cleanLane(v) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim().toUpperCase();
}
// A sheet row with nothing filled in (no lane, farm, trainer, requester, stalls
// or horse names) is a blank spreadsheet line, not an order -- keep it off the board.
function isBlankOrder(o) {
  const has = (v) => String(v == null ? "" : v).trim() !== "";
  if (has(o.origin) || has(o.destination) || has(o.originFarm) || has(o.destinationFarm)) return false;
  if (has(o.originTrainer) || has(o.destinationTrainer) || has(o.requestedBy) || has(o.originTrack) || has(o.track)) return false;
  if ((Number(o.stallSpace) || 0) > 0) return false;
  if ((o.horses || []).some((h) => has(h && h.name))) return false;
  return true;
}
function cleanOrders(list) {
  return list
    .filter((o) => !isBlankOrder(o))
    .map((o) => ({
      ...o,
      origin: cleanLane(o.origin),
      destination: cleanLane(o.destination),
      originTrack: cleanLane(o.originTrack),
      track: cleanLane(o.track),
    }));
}

function mergeAppOrders(spreadsheetOrders, appOrders) {
  if (!appOrders.length) return spreadsheetOrders;
  const appIds = new Set(appOrders.map((o) => o.id));
  return [...spreadsheetOrders.filter((o) => !appIds.has(o.id)), ...appOrders];
}

// Turns a thrown Graph API error (see auth.js's graphFetch -- it throws
// `Graph API <status>: <raw response body>`) into a short, specific reason
// instead of a generic "connection issue" -- so when something like a
// permissions problem happens, the alert actually says so. Falls back to
// the generic fallback text for anything that doesn't look like a Graph
// response (a real dropped connection, CORS, etc).
// Pulls SharePoint's own message out of a Graph error ("Field 'X' is read-only", ...).
function sharePointReason(err) {
  const m = String((err && err.message) || "");
  const i = m.indexOf("{");
  if (i < 0) return "";
  try {
    const j = JSON.parse(m.slice(i));
    return (j && j.error && j.error.message) || "";
  } catch {
    return "";
  }
}

function describeGraphError(err, fallback) {
  if (!err) return `${fallback}.`;
  if (err.status === 403 && /read-only|readonly/i.test(sharePointReason(err))) {
    return `${fallback}. SharePoint said: ${sharePointReason(err)}`;
  }
  if (err.status === 403) {
    return (
      "You don't have permission to make this change on the Load Orders list — ask your dispatch admin for " +
      "Contribute access (or Edit access to items other people created)."
    );
  }
  if (err.status === 404) {
    return "That order couldn't be found on the Load Orders list anymore — someone may have already changed or removed it. Try refreshing the board.";
  }
  if (err.status === 401) {
    return "Your sign-in expired. Please sign out and back in, then try again.";
  }
  if (typeof err.status === "number") {
    const match = /Graph API \d+: ([\s\S]*)$/.exec(err.message || "");
    if (match) {
      try {
        const parsed = JSON.parse(match[1]);
        const msg = parsed && parsed.error && parsed.error.message;
        if (msg) return `${fallback} (${err.status}: ${msg}).`;
      } catch {
        // Response body wasn't JSON -- fall through to the status-only message.
      }
    }
    return `${fallback} (error ${err.status}).`;
  }
  return `${fallback} (connection issue — ${err.message || "no further detail"}).`;
}

function useLiveOrders() {
  const [orders, setOrders] = useState(SNAPSHOT_ORDERS);
  const [source, setSource] = useState("snapshot");
  const [syncedAt, setSyncedAt] = useState(null);
  const [newlyAdded, setNewlyAdded] = useState([]);
  const seenIds = useRef(new Set(SNAPSHOT_ORDERS.map((o) => o.id)));
  const firstLiveFetch = useRef(true);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const res = await fetch(`${ORDERS_JSON_URL}?t=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const payload = await res.json();
        const liveOrders = Array.isArray(payload) ? payload : payload.orders;
        if (!Array.isArray(liveOrders)) throw new Error("unexpected payload shape");
        if (cancelled) return;

        if (firstLiveFetch.current) {
          seenIds.current = new Set(liveOrders.map((o) => o.id));
          firstLiveFetch.current = false;
        } else {
          const fresh = liveOrders.filter((o) => !seenIds.current.has(o.id) && !isBlankOrder(o));
          if (fresh.length) {
            setNewlyAdded((prev) => [...fresh, ...prev].slice(0, 20));
            seenIds.current = new Set(liveOrders.map((o) => o.id));
          }
        }

        setOrders(liveOrders);
        setSource("live");
        setSyncedAt(payload.syncedAt || new Date().toISOString());
      } catch (err) {
        if (source !== "live") setSource("snapshot");
      }
    }

    poll();
    const id = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return { orders, source, syncedAt, newlyAdded };
}

function Ticker({ items, source }) {
  const text = items.length
    ? items
        .map((o) => `NEW REQUEST · ${o.origin} → ${o.destination}${o.track ? " (" + o.track + ")" : ""} · ${o.stallSpace} stall${o.stallSpace === 1 ? "" : "s"} · ${combinedName(o)}`)
        .join("      ✦      ")
    : source === "live"
    ? "MONITORING SHAREPOINT FOR NEW REQUESTS      ✦      MONITORING SHAREPOINT FOR NEW REQUESTS"
    : "SHOWING SNAPSHOT DATA — CONNECT data/orders.json FOR LIVE UPDATES      ✦      SHOWING SNAPSHOT DATA — CONNECT data/orders.json FOR LIVE UPDATES";

  return (
    <div
      style={{
        background: "#0f2419",
        borderTop: "1px solid #1d3527",
        borderBottom: "1px solid #1d3527",
        overflow: "hidden",
        whiteSpace: "nowrap",
        padding: "8px 0",
      }}
    >
      <div
        style={{
          display: "inline-block",
          paddingLeft: "100%",
          animation: "sallee-ticker 60s linear infinite",
          fontFamily: "ui-monospace, monospace",
          fontSize: 13,
          color: "#e8c96a",
          letterSpacing: 0.5,
        }}
      >
        {text}
      </div>
      <style>{`
        @keyframes sallee-ticker {
          0% { transform: translateX(0); }
          100% { transform: translateX(-100%); }
        }
      `}</style>
    </div>
  );
}

function BoardRow({ load, capacity, booked, justAnnounced, onClick }) {
  const status = statusFor(booked, capacity);
  const s = STATUS_STYLE[status];
  const originNames = joinWithMore(uniqueList(load.orders, originNameOf));
  const destNames = joinWithMore(uniqueList(load.orders, destinationNameOf));
  const dateSummary = requestedDateSummary(load);

  const originSubtext = [load.originTrack ? `via ${load.originTrack}` : null, originNames]
    .filter(Boolean)
    .join(" · ") || "—";
  const destSubtext = [load.track ? `via ${load.track}` : null, destNames]
    .filter(Boolean)
    .join(" · ") || "—";

  return (
    <div
      onClick={onClick}
      style={{
        display: "grid",
        gridTemplateColumns: "1.3fr 1.3fr 0.9fr 1fr 1fr",
        alignItems: "center",
        padding: "14px 18px",
        borderBottom: "1px solid #16281f",
        cursor: "pointer",
        background: justAnnounced ? "rgba(240,201,90,0.08)" : "transparent",
        transition: "background 0.6s ease",
        gap: 10,
      }}
    >
      <div>
        <FlapText text={load.origin} size={16} />
        <div
          style={{ fontSize: 11, color: "#7f9c8c", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
          title={originSubtext}
        >
          {originSubtext}
        </div>
      </div>
      <div>
        <FlapText text={load.destination} size={16} color="#eaf3ec" />
        <div
          style={{ fontSize: 11, color: "#7f9c8c", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
          title={destSubtext}
        >
          {destSubtext}
        </div>
      </div>
      <div style={{ fontFamily: "ui-monospace, monospace", fontSize: 13, color: "#e8c96a", fontWeight: 700 }}>
        {formatStalls(booked)} / {formatStalls(capacity)} stalls
      </div>
      <div
        style={{
          fontFamily: "ui-monospace, monospace",
          fontSize: 12,
          fontWeight: dateSummary.mismatched ? 800 : 500,
          color: dateSummary.mismatched ? "#f0a95a" : "#c9dcd0",
        }}
        title={dateSummary.mismatched ? "Orders in this load have different requested dates — open the load to check" : undefined}
      >
        {dateSummary.mismatched && "⚠ "}
        {dateSummary.text}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <span
          style={{
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: 1,
            padding: "5px 10px",
            borderRadius: 999,
            border: `1px solid ${s.color}`,
            color: s.color,
          }}
        >
          {s.label}
        </span>
      </div>
    </div>
  );
}

export default function SalleeLoadBoard({ demoMode = true, account = null, onSignOut = null }) {
  const { orders: liveOrders, source, syncedAt, newlyAdded } = useLiveOrders();

  // "+ New Order" is only available once someone's actually signed in --
  // demo mode and a signed-out board both fall back to spreadsheet-only.
  const appOrdersEnabled = !demoMode && !!account;
  const { appOrders, setAppOrders, appOrdersError, appOrdersLoaded } = useAppOrders(appOrdersEnabled);
  const orders = useMemo(() => cleanOrders(mergeAppOrders(liveOrders, appOrders)), [liveOrders, appOrders]);

  // Loads made in this browser before the Built Loads list existed (or while
  // signed out / the list is missing) -- same localStorage as before.
  const [localLoads, setLocalLoads] = useState(() => loadCreatedLoads());
  useEffect(() => {
    saveCreatedLoads(localLoads);
  }, [localLoads]);
  const { spLoads, setSpLoads, mode: loadsMode, error: loadsError } = useBuiltLoads(appOrdersEnabled);
  const spActive = loadsMode === "sharepoint";
  const createdLoads = spActive ? spLoads : localLoads;
  const browserOnlyLoads = spActive ? localLoads : [];
  const { drivers: dispatchDrivers, error: driversError } = useDispatchDrivers(appOrdersEnabled);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [diagramFor, setDiagramFor] = useState(null); // { load, layoutColumn }
  const [linkOffer, setLinkOffer] = useState(null);
  const [uploading, setUploading] = useState(false);

  const ordersById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const usedOrderIds = useMemo(
    () => new Set([...createdLoads, ...browserOnlyLoads].flatMap((cl) => cl.orderIds)),
    [createdLoads, browserOnlyLoads]
  );
  const openPool = useMemo(() => orders.filter((o) => !usedOrderIds.has(o.id)), [orders, usedOrderIds]);

  const [editingLoad, setEditingLoad] = useState(null);

  // "+ New Order" / per-order edit, mark-completed, and cancel -- all three
  // write straight to the Load Orders SharePoint list via the signed-in
  // user's own Graph token (see src/sharepoint.js), independent of the
  // read-only spreadsheet sync.
  const [editingOrder, setEditingOrder] = useState(null); // null | {} (new) | { editing: order }
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderSaveError, setOrderSaveError] = useState(null);

  async function handleSaveOrder(draft) {
    setSavingOrder(true);
    setOrderSaveError(null);
    try {
      if (editingOrder && editingOrder.editing) {
        const current = editingOrder.editing;
        await updateAppOrder(current._spItemId, draft);
        setAppOrders((prev) => prev.map((o) => (o.id === current.id ? { ...o, ...draft } : o)));
      } else {
        const created = await createAppOrder(draft);
        setAppOrders((prev) => [...prev, created]);
      }
      setEditingOrder(null);
    } catch (err) {
      console.error("Save order failed", err);
      setOrderSaveError(`${describeGraphError(err, "Couldn't save that order")} It hasn't been added to the board.`);
    } finally {
      setSavingOrder(false);
    }
  }

  async function handleMarkCompleted(order) {
    try {
      await markCompleted(order._spItemId);
      setAppOrders((prev) => prev.filter((o) => o.id !== order.id));
      setSelectedKey(null);
      setEditingOrder(null);
    } catch (err) {
      console.error("Mark completed failed", err);
      alert(describeGraphError(err, "Couldn't mark that order completed"));
    }
  }

  async function handleMarkCanceled(order) {
    if (!window.confirm("Cancel this order? It will drop off the board.")) return;
    try {
      await markCanceled(order._spItemId);
      setAppOrders((prev) => prev.filter((o) => o.id !== order.id));
      setSelectedKey(null);
      setEditingOrder(null);
    } catch (err) {
      console.error("Cancel order failed", err);
      alert(describeGraphError(err, "Couldn't cancel that order"));
    }
  }

  // Horse list + stall total are saved with the load so the Dispatch Board
  // (job card popup, trip sheet) can show them without re-reading orders.
  function withLoadSummary(load) {
    const os = (load.orderIds || []).map((id) => ordersById.get(id)).filter(Boolean);
    const horses = os
      .flatMap((o) => (o.horses && o.horses.length ? o.horses : [{ name: combinedName(o), stallSpace: o.stallSpace }]))
      .map((h) => `${h.name || "?"}${h.stallSpace ? ` (${formatStalls(h.stallSpace)})` : ""}`)
      .join(", ");
    return { ...load, stalls: stallsBooked({ orders: os }), horses };
  }

  function describeLoadsError(err, fallback) {
    const sp = sharePointReason(err);
    if (err && err.status === 403 && !/read-only|readonly/i.test(sp)) return `${fallback}: you don't have edit access to the Built Loads list — ask your dispatch admin.${sp ? ` (SharePoint said: ${sp})` : ""}`;
    if (sp) return `${fallback}. SharePoint said: ${sp}`;
    return `${fallback}${err && err.message ? ` (${String(err.message).slice(0, 160)})` : ""}.`;
  }

  async function handleSaveCreatedLoad(saved, opts = {}) {
    const isLocal = !spActive || (saved.id && !saved._spItemId && localLoads.some((l) => l.id === saved.id));
    if (isLocal) {
      setLocalLoads((prev) =>
        prev.some((cl) => cl.id === saved.id) ? prev.map((cl) => (cl.id === saved.id ? saved : cl)) : [...prev, saved]
      );
      setEditingLoad(null);
      if (opts.fromVoice) say(`${saved.label} created.`);
      return;
    }
    const full = withLoadSummary(saved);
    try {
      let result;
      if (saved._spItemId) {
        await updateBuiltLoad(saved._spItemId, full);
        result = { ...full, id: `sp-${saved._spItemId}` };
        setSpLoads((prev) => prev.map((l) => (l._spItemId === saved._spItemId ? result : l)));
      } else {
        result = await createBuiltLoad(full);
        setSpLoads((prev) => [...prev, result]);
      }
      setEditingLoad(null);
      if (opts.fromVoice) await say(`${result.label} created.`);
      if (result.driverId && /^\d{4}-\d{2}-\d{2}$/.test(result.tripDate || "") && !result.jobRef) {
        offerLink(result, { voice: !!opts.fromVoice });
      }
    } catch (err) {
      console.error("Save built load failed", err);
      alert(describeLoadsError(err, "Couldn't save that load"));
    }
  }

  async function handleDeleteCreatedLoad(id) {
    const l = createdLoads.find((x) => x.id === id) || localLoads.find((x) => x.id === id);
    if (l && l._spItemId) {
      try {
        await deleteBuiltLoad(l._spItemId);
        setSpLoads((prev) => prev.filter((x) => x.id !== id));
      } catch (err) {
        alert(describeLoadsError(err, "Couldn't delete that load"));
        return;
      }
    } else {
      setLocalLoads((prev) => prev.filter((cl) => cl.id !== id));
    }
    setEditingLoad(null);
  }

  // One-time move of loads saved only in this browser up to the shared list.
  async function uploadBrowserLoads() {
    if (!browserOnlyLoads.length || uploading) return;
    setUploading(true);
    let ok = 0;
    const failed = [];
    for (const l of browserOnlyLoads) {
      try {
        const { id, ...rest } = l;
        const created = await createBuiltLoad(withLoadSummary({ ...rest, tripDate: toIsoDate(l.tripDate) || l.tripDate || "" }));
        setSpLoads((prev) => [...prev, created]);
        setLocalLoads((prev) => prev.filter((x) => x.id !== l.id));
        ok++;
      } catch (err) {
        failed.push(`${l.label}: ${describeLoadsError(err, "failed")}`);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    setUploading(false);
    alert(`${ok} load${ok === 1 ? "" : "s"} moved to the shared Built Loads list.${failed.length ? "\n\nNot moved:\n" + failed.join("\n") : ""}`);
  }

  // ---- Link a saved load to the Dispatch Board ----
  async function offerLink(load, { voice = false } = {}) {
    let driver = null;
    try {
      const list = dispatchDrivers.length ? dispatchDrivers : await fetchDispatchDrivers();
      driver = list.find((d) => String(d.id) === String(load.driverId)) || null;
    } catch {
      // handled below
    }
    if (!driver) {
      setLinkOffer({ load, driver: null, loading: false, error: "This load's driver isn't on the Dispatch Board's driver list — pick the driver from the list in Build a Load, then try 🔗 again.", voice });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(load.tripDate || "")) {
      setLinkOffer({ load, driver, loading: false, error: "Set a trip date on this load first (Build a Load → Trip date).", voice });
      return;
    }
    setLinkOffer({ load, driver, jobs: [], loading: true, voice });
    try {
      const jobs = await fetchJobsFor(driver.id, load.tripDate);
      setLinkOffer((o) => o && o.load.id === load.id ? { ...o, jobs, loading: false } : o);
    } catch (err) {
      setLinkOffer((o) => o && o.load.id === load.id ? { ...o, loading: false, error: describeDispatchError(err, "Couldn't read the Dispatch Board's job cards") } : o);
    }
  }

  function describeDispatchError(err, fallback) {
    if (err && err.status === 403) return `${fallback}: you don't have edit access to the Dispatch Board's job cards.`;
    return `${fallback}${err && err.message ? ` (${String(err.message).slice(0, 140)})` : ""}.`;
  }

  async function finishLink(kind, job) {
    const offer = linkOffer;
    if (!offer) return;
    setLinkOffer({ ...offer, busy: true });
    try {
      const jobId = kind === "link" ? await linkJobToLoad(job.spId, offer.load) : await createJobForLoad(offer.load, offer.driver, (offer.jobs || []).length);
      const jobRef = `Job ${jobId}`;
      await setBuiltLoadJobRef(offer.load._spItemId, jobRef);
      setSpLoads((prev) => prev.map((l) => (l._spItemId === offer.load._spItemId ? { ...l, jobRef } : l)));
      const doneText = kind === "link" ? "Linked to the job card on the Dispatch Board." : "Job card created on the Dispatch Board, linked to this load.";
      setLinkOffer({ ...offer, busy: false, done: doneText });
      if (offer.voice) say(kind === "link" ? "Linked." : "Job card created.");
    } catch (err) {
      setLinkOffer({ ...offer, busy: false, error: describeDispatchError(err, kind === "link" ? "Couldn't link the job card" : "Couldn't create the job card") });
    }
  }

  // ---- Load diagram ----
  const LOCAL_LAYOUTS_KEY = "sallee-load-board:layouts:v1";
  function localLayouts() {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_LAYOUTS_KEY) || "{}") || {};
    } catch {
      return {};
    }
  }
  function layoutFor(load) {
    return parseLayout(load.layout) || parseLayout(localLayouts()[load.id]) || null;
  }
  async function openDiagram(load) {
    const layoutColumn = load._spItemId ? await hasLayoutColumn() : false;
    setDiagramFor({ load, layoutColumn });
  }
  async function saveDiagram(load, layout, layoutColumn) {
    const json = JSON.stringify(layout);
    if (load._spItemId && layoutColumn) {
      try {
        await setBuiltLoadLayout(load._spItemId, json);
        setSpLoads((prev) => prev.map((l) => (l._spItemId === load._spItemId ? { ...l, layout: json } : l)));
        return;
      } catch (err) {
        alert(describeLoadsError(err, "Couldn't save the diagram"));
        throw err;
      }
    }
    if (!load._spItemId) {
      setLocalLoads((prev) => prev.map((l) => (l.id === load.id ? { ...l, layout: json } : l)));
      return;
    }
    // shared load but no Layout column yet: keep it on this computer
    const all = localLayouts();
    all[load.id] = json;
    try {
      localStorage.setItem(LOCAL_LAYOUTS_KEY, JSON.stringify(all));
    } catch {
      // ignore
    }
    setSpLoads((prev) => prev.slice());
  }

  const loadsStorageNote = spActive
    ? "Saved to the shared Built Loads list — everyone signed in sees it, and it can be linked to a Dispatch Board job card."
    : loadsMode === "missing"
    ? "Saved in this browser only — the shared \"Built Loads\" SharePoint list hasn't been created yet."
    : undefined;

  const allLoads = useMemo(() => buildLoads(openPool), [openPool]);

  const [capacities, setCapacities] = useState({});
  const getCapacity = (key) => capacities[key] ?? DEFAULT_CAPACITY;
  const setCapacity = (key, val) =>
    setCapacities((prev) => ({ ...prev, [key]: val }));

  const [fromFilter, setFromFilter] = useState("ALL");
  const [toFilter, setToFilter] = useState("ALL");
  const [query, setQuery] = useState("");

  const origins = useMemo(
    () => Array.from(new Set(orders.map((o) => o.origin))).sort(),
    [orders]
  );
  const destinations = useMemo(
    () => Array.from(new Set(orders.map((o) => o.destination))).sort(),
    [orders]
  );

  const isSearching = fromFilter !== "ALL" || toFilter !== "ALL" || query.trim() !== "";

  const filteredLoads = useMemo(() => {
    return allLoads.filter((l) => {
      if (fromFilter !== "ALL" && l.origin !== fromFilter) return false;
      if (toFilter !== "ALL" && l.destination !== toFilter) return false;
      if (query.trim()) {
        const q = query.trim().toUpperCase();
        const hay = l.orders
          .map((o) => `${o.originTrainer || ""} ${o.originFarm || ""} ${o.destinationTrainer || ""} ${o.destinationFarm || ""} ${o.requestedBy || ""}`)
          .join(" ")
          .toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allLoads, fromFilter, toFilter, query]);

  const PAGE_SIZE = 8;
  const pages = useMemo(() => {
    const byOrigin = new Map();
    for (const l of filteredLoads) {
      if (!byOrigin.has(l.origin)) byOrigin.set(l.origin, []);
      byOrigin.get(l.origin).push(l);
    }
    const out = [];
    for (const [origin, rows] of byOrigin) {
      for (let i = 0; i < rows.length; i += PAGE_SIZE) {
        out.push({ origin, rows: rows.slice(i, i + PAGE_SIZE) });
      }
    }
    return out;
  }, [filteredLoads]);
  const pageCount = Math.max(1, pages.length);

  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    setPage(0);
  }, [fromFilter, toFilter, query]);
  useEffect(() => {
    if (page >= pageCount) setPage(0);
  }, [pageCount, page]);
  useEffect(() => {
    if (isSearching || paused) return;
    const id = setInterval(() => {
      setPage((p) => (p + 1) % pageCount);
    }, 7000);
    return () => clearInterval(id);
  }, [pageCount, isSearching, paused]);

  const currentPage = pages[page] || { origin: null, rows: [] };
  const visibleLoads = isSearching ? filteredLoads : currentPage.rows;

  const [announcedKeys, setAnnouncedKeys] = useState(new Set());
  useEffect(() => {
    if (!newlyAdded.length) return;
    const keys = newlyAdded.map(loadKey);
    setAnnouncedKeys((prev) => new Set([...prev, ...keys]));
    const timers = keys.map((k) =>
      setTimeout(() => {
        setAnnouncedKeys((prev) => {
          const next = new Set(prev);
          next.delete(k);
          return next;
        });
      }, 120000)
    );
    return () => timers.forEach(clearTimeout);
  }, [newlyAdded]);

  const [selectedKey, setSelectedKey] = useState(null);
  const selectedLoad = allLoads.find((l) => l.key === selectedKey) || null;

  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const departureRows = useMemo(() => {
    const shortDate = (d) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
      return m ? `${m[2]}/${m[3]}` : (d || "");
    };
    const built = [...createdLoads, ...browserOnlyLoads].map((cl) => {
      const os = (cl.orderIds || []).map((id) => ordersById.get(id)).filter(Boolean);
      const booked = os.reduce((sum, o) => sum + (Number(o.stallSpace) || 0), 0);
      const capacity = Number(cl.capacity) || DEFAULT_CAPACITY;
      const status = booked > capacity ? "OVERBOOKED" : booked >= capacity ? "FULL" : "BUILDING";
      const who = [cl.driver, shortDate(cl.tripDate)].filter(Boolean).join(" ");
      return {
        id: `b-${cl.id}`, kind: "built", label: cl.label, from: cl.origin || "?", to: cl.destination || "?",
        booked, capacity, who: who || "No driver yet", status,
        title: `${cl.label || "Load"} — open the load diagram`,
        onClick: () => openDiagram(cl),
      };
    });
    const lanes = allLoads.map((l) => ({
      id: `l-${l.key}`, kind: "lane", from: l.origin, to: l.destination,
      booked: stallsBooked(l), capacity: getCapacity(l.key),
      who: `${l.orders.length} request${l.orders.length === 1 ? "" : "s"}`, status: "OPEN",
      title: "Open this lane",
      onClick: () => setSelectedKey(l.key),
    }));
    return [...built, ...lanes];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createdLoads, browserOnlyLoads, ordersById, allLoads, capacities]);

  const totalActive = openPool.length;
  const totalStalls = openPool.reduce((s, o) => s + (Number(o.stallSpace) || 0), 0);

  return (
    <div
      style={{
        minHeight: "100%",
        background: "radial-gradient(ellipse at top, #0f2a1c 0%, #081611 60%, #05100b 100%)",
        color: "#eaf3ec",
        fontFamily: "Arial, Helvetica, sans-serif",
      }}
    >
      <style>{LB_PHONE_CSS}</style>
      <div className="lb-head" style={{ padding: "26px 26px 0 26px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ fontSize: 12, letterSpacing: 6, color: "#e8c96a", fontWeight: 800 }}>
                SALLEE HORSE VANS
              </div>
              <span
                title={source === "live" ? `Last synced ${syncedAt ? new Date(syncedAt).toLocaleTimeString() : ""}` : "Live feed not connected yet — showing snapshot data"}
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  letterSpacing: 1,
                  padding: "2px 8px",
                  borderRadius: 999,
                  border: `1px solid ${source === "live" ? "#7be0a8" : "#6f8c7c"}`,
                  color: source === "live" ? "#7be0a8" : "#8fae9c",
                }}
              >
                {source === "live" ? "● LIVE" : "○ SNAPSHOT"}
              </span>
            </div>
            <div style={{ fontSize: 34, fontWeight: 900, letterSpacing: 1, marginTop: 2 }}>
              LOAD BOARD
            </div>
          </div>
          <div className="lb-actions" style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
            <div className="lb-clock" style={{ textAlign: "right", fontFamily: "ui-monospace, monospace" }}>
              <div style={{ fontSize: 22, fontWeight: 700, color: "#f0c95a" }}>
                {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </div>
              <div style={{ fontSize: 12, color: "#8fae9c" }}>
                {now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
              </div>
            </div>
            {appOrdersEnabled && (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{ fontSize: 11, color: "#9fb8a8", fontFamily: "ui-monospace, monospace", whiteSpace: "nowrap" }}
                  title={account.username || ""}
                >
                  {(account.name || "").split(" ")[0] || "Signed in"}
                </span>
                {onSignOut && (
                  <button
                    onClick={onSignOut}
                    style={{ ...btnSmall, width: "auto", padding: "0 10px", fontSize: 11 }}
                    title="Sign out of this board"
                  >
                    Sign out
                  </button>
                )}
              </div>
            )}
            {appOrdersEnabled && (
              <button
                onClick={() => setEditingOrder({})}
                style={{
                  background: "transparent",
                  border: "1px solid #7be0a8",
                  color: "#7be0a8",
                  borderRadius: 10,
                  padding: "12px 18px",
                  fontWeight: 800,
                  fontSize: 13,
                  letterSpacing: 0.5,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                + New Order
              </button>
            )}
            {appOrdersEnabled && (
              <button
                onClick={() => setFindOpen(true)}
                title="Search every order — open, completed and canceled"
                style={{
                  background: "transparent",
                  color: "#9fb8a8",
                  border: "1px solid #2c4a3a",
                  borderRadius: 10,
                  padding: "12px 16px",
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                🔍 Find
              </button>
            )}
            <button
              onClick={() => setVoiceOpen(true)}
              title="Build a load by voice"
              style={{
                background: "transparent",
                color: "#f0c95a",
                border: "1px solid #f0c95a",
                borderRadius: 10,
                padding: "12px 16px",
                fontWeight: 800,
                fontSize: 13,
                letterSpacing: 0.5,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              🎤 Voice
            </button>
            <button
              onClick={() => setEditingLoad({})}
              style={{
                background: "#f0c95a",
                color: "#0a2417",
                border: "none",
                borderRadius: 10,
                padding: "12px 18px",
                fontWeight: 800,
                fontSize: 13,
                letterSpacing: 0.5,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              + Build a Load
            </button>
          </div>
        </div>

        <div className="lb-stats" style={{ display: "flex", gap: 22, marginTop: 18, fontFamily: "ui-monospace, monospace", fontSize: 13, color: "#8fae9c" }}>
          <div><span style={{ color: "#f0c95a", fontWeight: 800 }}>{totalActive}</span> open requests</div>
          <div><span style={{ color: "#f0c95a", fontWeight: 800 }}>{filteredLoads.length}</span> loads building</div>
          <div><span style={{ color: "#f0c95a", fontWeight: 800 }}>{totalStalls}</span> stalls requested</div>
          {createdLoads.length > 0 && (
            <div><span style={{ color: "#f0c95a", fontWeight: 800 }}>{createdLoads.length}</span> {createdLoads.length === 1 ? "load" : "loads"} created</div>
          )}
          {appOrdersEnabled && (
            <div
              title={appOrdersError ? `Couldn't reach the Load Orders list: ${appOrdersError.message || appOrdersError}` : ""}
              style={{ color: appOrdersError ? "#f0a95a" : undefined }}
            >
              {appOrdersError ? "⚠ " : null}
              <span style={{ color: appOrdersError ? "#f0a95a" : "#f0c95a", fontWeight: 800 }}>{appOrders.length}</span> entered in app
            </div>
          )}
          {source === "live" && syncedAt && (
            <div>synced {new Date(syncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
          )}
        </div>
      </div>

      <div className="lb-pad" style={{ padding: "18px 26px 0 26px" }}>
        <Departures rows={departureRows} />
      </div>

      <div style={{ marginTop: 18 }}>
        <Ticker items={newlyAdded} source={source} />
      </div>

      <div style={{ padding: "20px 26px 0 26px" }}>
        <div
          style={{
            background: "#0b1c14",
            border: "1px solid #1d3527",
            borderRadius: 14,
            padding: "16px 18px",
            display: "flex",
            gap: 14,
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <label style={labelStyle}>FROM</label>
            <select value={fromFilter} onChange={(e) => setFromFilter(e.target.value)} style={selectStyle}>
              <option value="ALL">Any origin</option>
              {origins.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </div>

          <div style={{ fontSize: 20, color: "#3f5f4d", marginTop: 18 }}>→</div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <label style={labelStyle}>TO</label>
            <select value={toFilter} onChange={(e) => setToFilter(e.target.value)} style={selectStyle}>
              <option value="ALL">Any destination</option>
              {destinations.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 180 }}>
            <label style={labelStyle}>SEARCH TRAINER / FARM</label>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. BROWN, KENNEALLY..."
              style={{ ...selectStyle, width: "100%" }}
            />
          </div>

          {(fromFilter !== "ALL" || toFilter !== "ALL" || query) && (
            <button
              onClick={() => { setFromFilter("ALL"); setToFilter("ALL"); setQuery(""); }}
              style={{ ...btnSmall, width: "auto", padding: "0 14px", height: 38, alignSelf: "flex-end" }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div style={{ padding: "20px 26px 40px 26px" }}>
        {!isSearching && currentPage.origin && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, fontFamily: "ui-monospace, monospace", fontSize: 12, color: "#7f9c8c", letterSpacing: 1 }}>
            <span>SHOWING ORIGIN</span>
            <span style={{ color: "#f0c95a", fontWeight: 800, fontSize: 14, letterSpacing: 1.5 }}>{currentPage.origin}</span>
          </div>
        )}
        <div
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          style={{
            background: "#0b1c14",
            border: "1px solid #1d3527",
            borderRadius: 14,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1.3fr 1.3fr 0.9fr 1fr 1fr",
              padding: "10px 18px",
              background: "#0f2419",
              fontFamily: "ui-monospace, monospace",
              fontSize: 11,
              letterSpacing: 2,
              color: "#7f9c8c",
              fontWeight: 700,
              gap: 10,
            }}
          >
            <div>ORIGIN / FROM</div>
            <div>DESTINATION / TO</div>
            <div>STALLS</div>
            <div>REQ. DATE</div>
            <div style={{ textAlign: "right" }}>STATUS</div>
          </div>

          {visibleLoads.length === 0 && (
            <div style={{ padding: "40px 18px", textAlign: "center", color: "#6f8c7c" }}>
              No loads match that search. Try a different origin, destination, or name.
            </div>
          )}

          {visibleLoads.map((l) => (
            <BoardRow
              key={l.key}
              load={l}
              capacity={getCapacity(l.key)}
              booked={stallsBooked(l)}
              justAnnounced={announcedKeys.has(l.key)}
              onClick={() => setSelectedKey(l.key)}
            />
          ))}
        </div>

        {!isSearching && pageCount > 1 && (
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 10, marginTop: 16 }}>
            <button onClick={() => setPage((p) => (p - 1 + pageCount) % pageCount)} style={btnSmall}>‹</button>
            {Array.from({ length: pageCount }).map((_, i) => (
              <div
                key={i}
                onClick={() => setPage(i)}
                style={{
                  width: 8, height: 8, borderRadius: 999,
                  background: i === page ? "#f0c95a" : "#2c4a3a",
                  cursor: "pointer",
                }}
              />
            ))}
            <button onClick={() => setPage((p) => (p + 1) % pageCount)} style={btnSmall}>›</button>
            <span style={{ fontFamily: "ui-monospace, monospace", fontSize: 11, color: "#6f8c7c", marginLeft: 8 }}>
              {paused ? "PAUSED" : "AUTO-ADVANCING · hover to pause"}
            </span>
          </div>
        )}
      </div>

      {(createdLoads.length > 0 || browserOnlyLoads.length > 0) && (
        <div style={{ padding: "0 26px 40px 26px" }}>
          <div style={{ fontSize: 11, letterSpacing: 2, color: "#7f9c8c", fontFamily: "ui-monospace, monospace", marginBottom: 10 }}>
            LOADS BUILT — {createdLoads.length + browserOnlyLoads.length}
            {spActive ? " · SHARED" : loadsMode === "missing" ? " · THIS BROWSER ONLY (Built Loads list not set up yet)" : ""}
            {loadsMode === "error" && loadsError ? " · ⚠ couldn't reach the Built Loads list" : ""}
          </div>
          {browserOnlyLoads.length > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", background: "rgba(240,169,90,0.08)", border: "1px solid #6b4a1f", borderRadius: 12, padding: "12px 16px", marginBottom: 10, fontSize: 13, color: "#f0c99a" }}>
              <div>
                {browserOnlyLoads.length} load{browserOnlyLoads.length === 1 ? " is" : "s are"} saved only in this browser — nobody else can see {browserOnlyLoads.length === 1 ? "it" : "them"} and {browserOnlyLoads.length === 1 ? "it" : "they"} can't be linked to the Dispatch Board.
              </div>
              <button onClick={uploadBrowserLoads} disabled={uploading} style={{ background: "#f0c95a", color: "#0a2417", border: "none", borderRadius: 8, padding: "8px 14px", fontWeight: 800, fontSize: 12, cursor: uploading ? "wait" : "pointer" }}>
                {uploading ? "Moving…" : "Move to shared list"}
              </button>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[...createdLoads, ...browserOnlyLoads].map((cl) => {
              const resolvedOrders = cl.orderIds.map((id) => ordersById.get(id)).filter(Boolean);
              const isShared = !!cl._spItemId;
              return (
                <CreatedLoadRow
                  key={cl.id}
                  load={cl}
                  resolvedOrders={resolvedOrders}
                  capacity={cl.capacity || DEFAULT_CAPACITY}
                  onClick={() => setEditingLoad({ load: cl })}
                  onDelete={() => handleDeleteCreatedLoad(cl.id)}
                  onLink={isShared ? () => offerLink(cl) : null}
                  onDiagram={() => openDiagram({ ...cl, layout: cl.layout || (localLayouts()[cl.id] || "") })}
                  localOnly={spActive && !isShared}
                />
              );
            })}
          </div>
        </div>
      )}

      {selectedLoad && (
        <LoadModal
          load={selectedLoad}
          capacity={getCapacity(selectedLoad.key)}
          onCapacityChange={(v) => setCapacity(selectedLoad.key, v)}
          onClose={() => setSelectedKey(null)}
          onEditAppOrder={appOrdersEnabled ? (o) => setEditingOrder({ editing: o }) : null}
        />
      )}

      {editingLoad && (
        <BuildLoadModal
          pool={
            editingLoad.load
              ? orders.filter((o) => {
                  const owner = [...createdLoads, ...browserOnlyLoads].find((cl) => cl.orderIds.includes(o.id));
                  return !owner || owner.id === editingLoad.load.id;
                })
              : openPool
          }
          origins={origins}
          destinations={destinations}
          initial={editingLoad.load || null}
          prefill={editingLoad.prefill || null}
          drivers={dispatchDrivers}
          storageNote={editingLoad.load && !editingLoad.load._spItemId && spActive ? "Saved only in this browser — use “Move to shared list” to share it." : loadsStorageNote}
          nextLoadNumber={createdLoads.length + browserOnlyLoads.length + 1}
          onSave={handleSaveCreatedLoad}
          onDelete={() => editingLoad.load && handleDeleteCreatedLoad(editingLoad.load.id)}
          onClose={() => setEditingLoad(null)}
        />
      )}

      {diagramFor && (
        <LoadDiagramModal
          load={diagramFor.load}
          horses={horsesFromOrders(diagramFor.load.orderIds.map((id) => ordersById.get(id)).filter(Boolean))}
          orders={diagramFor.load.orderIds.map((id) => ordersById.get(id)).filter(Boolean)}
          initialLayout={layoutFor(diagramFor.load)}
          saveNote={
            diagramFor.load._spItemId && !diagramFor.layoutColumn
              ? "This diagram saves on this computer only — add a “Layout” column (Multiple lines of text) to the Built Loads list to share diagrams with everyone and the Dispatch Board."
              : !diagramFor.load._spItemId
              ? "This load is only in this browser, so its diagram is too."
              : ""
          }
          onSave={(layout) => saveDiagram(diagramFor.load, layout, diagramFor.layoutColumn)}
          onClose={() => setDiagramFor(null)}
        />
      )}

      {findOpen && (
        <FindOrderPanel
          boardOrderIds={new Set(orders.map((o) => o.id))}
          onClose={() => setFindOpen(false)}
          onReenter={
            appOrdersEnabled
              ? (o) => {
                  setFindOpen(false);
                  setOrderSaveError(null);
                  setEditingOrder({
                    copyOf: {
                      __copy: true,
                      requestedBy: o.requestedBy || "",
                      origin: cleanLane(o.origin),
                      originTrack: cleanLane(o.originTrack),
                      originTrainer: o.originTrainer || "",
                      originFarm: o.originFarm || "",
                      destination: cleanLane(o.destination),
                      track: cleanLane(o.track),
                      destinationTrainer: o.destinationTrainer || "",
                      destinationFarm: o.destinationFarm || "",
                      horses: (o.horses || []).filter((h) => h && (h.name || h.stallSpace)),
                      notes: o.notes || "",
                    },
                  });
                }
              : null
          }
        />
      )}

      {voiceOpen && (
        <LoadVoicePanel
          origins={origins.filter(Boolean)}
          destinations={destinations.filter(Boolean)}
          drivers={dispatchDrivers}
          driversError={appOrdersEnabled ? driversError : null}
          onClose={() => setVoiceOpen(false)}
          onBuild={(prefill) => {
            setVoiceOpen(false);
            setEditingLoad({ prefill });
          }}
        />
      )}

      {linkOffer && (
        <LinkPrompt
          offer={linkOffer}
          onLink={(job) => finishLink("link", job)}
          onCreate={() => finishLink("create")}
          onClose={() => {
            stopListening();
            setLinkOffer(null);
          }}
        />
      )}

      {editingOrder && (
        <OrderForm
          initial={editingOrder.editing || editingOrder.copyOf || null}
          defaultTakenBy={(account && (account.name || "").split(" ")[0]) || ""}
          origins={origins}
          destinations={destinations}
          saving={savingOrder}
          errorText={orderSaveError}
          onSave={handleSaveOrder}
          onClose={() => {
            setEditingOrder(null);
            setOrderSaveError(null);
          }}
          extraActions={
            editingOrder.editing ? (
              <>
                <button
                  onClick={() => handleMarkCompleted(editingOrder.editing)}
                  style={{
                    background: "transparent",
                    border: "1px solid #7be0a8",
                    color: "#7be0a8",
                    borderRadius: 8,
                    padding: "10px 14px",
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  Mark completed
                </button>
                <button
                  onClick={() => handleMarkCanceled(editingOrder.editing)}
                  style={{
                    background: "transparent",
                    border: "1px solid #ff6b6b",
                    color: "#ff9d9d",
                    borderRadius: 8,
                    padding: "10px 14px",
                    fontWeight: 700,
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  Cancel order
                </button>
              </>
            ) : null
          }
        />
      )}
    </div>
  );
}
