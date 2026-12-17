// 🔍 Find an order -- searches every order from the ORDERS_LIST_2026
// spreadsheet and the "+ New Order" list, including completed and canceled
// ones. Click a result for full details; "Re-enter as new order" puts a
// copy back on the board (through + New Order).
import React, { useEffect, useMemo, useRef, useState } from "react";
import { fetchOrderHistory, forgetWorkbookLocation } from "./orderHistory.js";

const C = {
  label: { fontSize: 11, letterSpacing: 2, color: "#7f9c8c", fontFamily: "ui-monospace, monospace", fontWeight: 700 },
  input: { background: "#0f2419", border: "1px solid #2c4a3a", color: "#eaf3ec", borderRadius: 8, padding: "10px 12px", fontSize: 14 },
  btn: { background: "transparent", border: "1px solid #2c4a3a", color: "#9fb8a8", borderRadius: 8, padding: "8px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" },
  gold: { background: "#f0c95a", color: "#0a2417", border: "none", borderRadius: 8, padding: "8px 14px", fontWeight: 800, fontSize: 12, cursor: "pointer" },
};
const STATUS_COLORS = { Open: "#7be0a8", Completed: "#8fb0ff", Canceled: "#ff8a80" };

function fmtDate(v) {
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) {
    const [y, m, d] = String(v).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "numeric", day: "numeric", year: "2-digit" });
  }
  return String(v);
}
function horseText(o) {
  return (o.horses || []).map((h) => h && h.name).filter(Boolean).join(", ");
}
function haystack(o) {
  return [
    horseText(o), o.originTrainer, o.destinationTrainer, o.originFarm, o.destinationFarm, o.originTrack, o.track,
    o.origin, o.destination, o.requestedBy, o.takenBy, o.drivers, o.notes, o.requestedDates, o.dateTaken, o.tripDate,
    fmtDate(o.dateTaken), fmtDate(o.tripDate), o.id,
  ]
    .filter(Boolean)
    .join(" | ")
    .toLowerCase();
}

export default function FindOrderPanel({ boardOrderIds, onReenter, onClose }) {
  const [state, setState] = useState({ loading: true, orders: [], sheetError: null, listError: null });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("All");
  const [openId, setOpenId] = useState(null);
  const inputRef = useRef(null);

  async function load() {
    setState((s) => ({ ...s, loading: true }));
    const r = await fetchOrderHistory();
    setState({ loading: false, ...r });
  }
  useEffect(() => {
    load();
    inputRef.current && inputRef.current.focus();
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const indexed = useMemo(() => state.orders.map((o) => ({ o, h: haystack(o) })), [state.orders]);
  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return indexed
      .filter(({ o, h }) => (status === "All" || (o.status || "Open") === status) && words.every((w) => h.includes(w)))
      .map(({ o }) => o)
      .sort((a, b) => String(b.dateTaken || "").localeCompare(String(a.dateTaken || "")));
  }, [indexed, q, status]);

  const counts = useMemo(() => {
    const c = { All: state.orders.length, Open: 0, Completed: 0, Canceled: 0 };
    state.orders.forEach((o) => (c[o.status || "Open"] = (c[o.status || "Open"] || 0) + 1));
    return c;
  }, [state.orders]);

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(4,10,7,0.72)", display: "flex", alignItems: "flex-start", justifyContent: "center", zIndex: 70, padding: "40px 20px" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 860, maxHeight: "calc(100vh - 80px)", display: "flex", flexDirection: "column", background: "#0b1c14", border: "1px solid #22402f", borderRadius: 16, boxShadow: "0 20px 60px rgba(0,0,0,0.5)" }}>
        <div style={{ padding: "20px 24px 12px 24px", borderBottom: "1px solid #1c3527" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={C.label}>ALL ORDERS · OPEN, COMPLETED & CANCELED</div>
              <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>🔍 Find an order</div>
            </div>
            <button onClick={onClose} style={{ ...C.btn, width: 32, height: 32, padding: 0, fontSize: 18 }}>×</button>
          </div>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Horse, trainer, farm, track, requested by, driver, date…"
            style={{ ...C.input, width: "100%", marginTop: 14, boxSizing: "border-box" }}
          />
          <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
            {["All", "Open", "Completed", "Canceled"].map((s) => (
              <button
                key={s}
                onClick={() => setStatus(s)}
                style={{ ...C.btn, padding: "6px 10px", borderColor: status === s ? "#f0c95a" : "#2c4a3a", color: status === s ? "#f0c95a" : "#9fb8a8" }}
              >
                {s} {state.loading ? "" : `(${counts[s] || 0})`}
              </button>
            ))}
            <div style={{ flex: 1 }} />
            <button onClick={() => { forgetWorkbookLocation(); load(); }} style={{ ...C.btn, padding: "6px 10px" }} title="Re-read both sources">↻ Refresh</button>
          </div>
          {state.sheetError && (
            <div style={{ fontSize: 12, color: "#f0a95a", marginTop: 8 }}>
              Couldn't read ORDERS_LIST_2026.xlsx ({String(state.sheetError.message || state.sheetError).slice(0, 160)}). Showing “+ New Order” orders only.
            </div>
          )}
          {state.listError && (
            <div style={{ fontSize: 12, color: "#f0a95a", marginTop: 8 }}>
              Couldn't read the Load Orders list ({String(state.listError.message || state.listError).slice(0, 160)}). Showing spreadsheet orders only.
            </div>
          )}
        </div>

        <div style={{ overflowY: "auto", padding: "10px 24px 20px 24px" }}>
          {state.loading && <div style={{ color: "#8fae9c", fontSize: 13, padding: "16px 0" }}>Reading the spreadsheet and the Load Orders list…</div>}
          {!state.loading && results.length === 0 && (
            <div style={{ color: "#8fae9c", fontSize: 13, padding: "16px 0" }}>No orders match{q ? ` “${q}”` : ""}.</div>
          )}
          {!state.loading &&
            results.slice(0, 200).map((o) => {
              const key = `${o.source}-${o.id}-${o.sheetRow || ""}`;
              const open = openId === key;
              const onBoard = boardOrderIds.has(o.id);
              const st = o.status || "Open";
              return (
                <div key={key} style={{ border: "1px solid #1c3527", borderRadius: 10, marginBottom: 8, background: open ? "#0f2419" : "transparent" }}>
                  <div onClick={() => setOpenId(open ? null : key)} style={{ padding: "10px 14px", cursor: "pointer", display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: STATUS_COLORS[st] || "#9fb8a8", minWidth: 74 }}>{st.toUpperCase()}</span>
                    <span style={{ fontSize: 12, color: "#8fae9c", minWidth: 62 }}>{fmtDate(o.dateTaken)}</span>
                    <span style={{ fontWeight: 800 }}>{o.origin || "?"} → {o.destination || "?"}</span>
                    <span style={{ fontSize: 13, color: "#c9dccf", flex: 1, minWidth: 180 }}>
                      {[o.originTrainer, o.originFarm].filter(Boolean).join(" · ")}
                      {horseText(o) ? ` — ${horseText(o)}` : ""}
                    </span>
                    {onBoard && <span style={{ fontSize: 11, color: "#7be0a8", fontWeight: 700 }}>ON BOARD</span>}
                    <span style={{ fontSize: 10, color: "#5f7d6c" }}>{o.source === "app" ? "+ NEW ORDER" : `SHEET ROW ${o.sheetRow || ""}`}</span>
                  </div>
                  {open && (
                    <div style={{ padding: "0 14px 14px 14px", fontSize: 13, color: "#c9dccf", display: "grid", gridTemplateColumns: "150px 1fr", rowGap: 4 }}>
                      {[
                        ["Date taken", fmtDate(o.dateTaken)],
                        ["Taken by", o.takenBy],
                        ["Requested by", o.requestedBy],
                        ["Requested dates", o.requestedDates],
                        ["From", [o.origin, o.originTrack, o.originFarm, o.originTrainer].filter(Boolean).join(" · ")],
                        ["To", [o.destination, o.track, o.destinationFarm, o.destinationTrainer].filter(Boolean).join(" · ")],
                        ["Horses", (o.horses || []).filter((h) => h && (h.name || h.stallSpace)).map((h) => `${h.name || "?"}${h.stallSpace ? ` (${h.stallSpace})` : ""}`).join(", ")],
                        ["Stall space", o.stallSpace ? String(o.stallSpace) : ""],
                        ["Trip date", fmtDate(o.tripDate)],
                        ["Drivers", o.drivers],
                        ["Notes", o.notes],
                      ]
                        .filter(([, v]) => v)
                        .map(([k, v]) => (
                          <React.Fragment key={k}>
                            <div style={{ color: "#7f9c8c" }}>{k}</div>
                            <div>{v}</div>
                          </React.Fragment>
                        ))}
                      {onReenter && (
                        <div style={{ gridColumn: "1 / -1", marginTop: 10, display: "flex", gap: 8 }}>
                          <button onClick={() => onReenter(o)} style={C.gold}>↺ Re-enter as new order</button>
                          <span style={{ fontSize: 12, color: "#7f9c8c", alignSelf: "center" }}>Opens + New Order with these details filled in — change the dates, then save.</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          {!state.loading && results.length > 200 && (
            <div style={{ fontSize: 12, color: "#8fae9c" }}>Showing the newest 200 of {results.length} — type more to narrow it down.</div>
          )}
        </div>
      </div>
    </div>
  );
}
