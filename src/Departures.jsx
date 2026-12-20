import React, { useEffect, useMemo, useRef, useState } from "react";

// "On the board" strip at the top of the Load Board: one card per load being
// built (Built Loads) followed by the busiest open lanes. Plain, high-contrast
// cards with a fill bar -- easy to read at a glance on a wall screen or phone.

const DESKTOP_LIMIT = 8;

const CSS = `
.otb{background:#06120c;border:1px solid #1d3527;border-radius:16px;padding:16px 18px 14px;color:#eef5f0;font-family:Inter,system-ui,sans-serif}
.otb-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;flex-wrap:wrap}
.otb-ttl{display:flex;align-items:center;gap:10px;font-family:"Space Grotesk",Inter,sans-serif;font-size:15px;font-weight:700;letter-spacing:2px;color:#f0c95a}
.otb-dot{width:9px;height:9px;border-radius:50%;background:#7be0a8;box-shadow:0 0 8px #7be0a8;animation:otb-pulse 1.8s ease infinite}
.otb-meta{display:flex;gap:16px;font-size:14px;color:#a9c3b4}
.otb-meta b{color:#fff;font-size:16px}
.otb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.otb-card{background:#0b1c14;border:1px solid #1f3a2b;border-radius:14px;padding:14px 16px 13px;cursor:pointer;text-align:left;color:inherit;font:inherit;
  display:flex;flex-direction:column;gap:9px;transition:border-color .15s,transform .15s;min-width:0}
.otb-card:hover{border-color:#3e7a5c;transform:translateY(-1px)}
.otb-card.built{border-left:4px solid #f0c95a}
.otb-card.lane{border-left:4px solid #2f7a58;background:#08170f}
.otb-row1{display:flex;justify-content:space-between;align-items:center;gap:8px}
.otb-label{font-size:12px;font-weight:700;color:#a9c3b4;letter-spacing:.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.otb-pill{font-size:11px;font-weight:800;letter-spacing:1px;padding:4px 10px;border-radius:999px;white-space:nowrap}
.otb-pill.BUILDING{background:#7be0a8;color:#06231a}
.otb-pill.FULL{background:#f0c95a;color:#2a1f00}
.otb-pill.OVERBOOKED{background:#f07a5a;color:#2a0a00}
.otb-pill.OPEN{background:transparent;color:#7be0a8;border:1px solid #2f7a58}
.otb-route{font-family:"Space Grotesk",Inter,sans-serif;font-size:19px;font-weight:700;line-height:1.2;color:#fff;overflow-wrap:break-word;hyphens:none}
.otb-route span{color:#f0c95a;margin:0 2px;font-weight:500}
.otb-who{font-size:13px;color:#a9c3b4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.otb-bar{height:8px;border-radius:4px;background:#163024;overflow:hidden}
.otb-fill{height:100%;border-radius:4px;background:#7be0a8;transition:width .6s ease}
.otb-card.built .otb-fill{background:linear-gradient(90deg,#c99a2a,#f0c95a)}
.otb-fill.OVERBOOKED{background:#f07a5a!important}
.otb-stalls{font-size:13px;color:#cfe0d6;white-space:nowrap}
.otb-stalls b{color:#fff;font-size:15px}
.otb-more{margin-top:12px;background:transparent;border:1px solid #2c4a3a;color:#a9c3b4;border-radius:10px;padding:9px 14px;font:700 13px Inter,sans-serif;cursor:pointer}
.otb-empty{color:#a9c3b4;font-size:14px;padding:8px 0}
@keyframes otb-pulse{0%,100%{opacity:1}50%{opacity:.35}}
@media (max-width:760px){
  .otb{padding:14px 0 12px;border-radius:14px}
  .otb-top{padding:0 14px}
  .otb-grid{display:flex;overflow-x:auto;scroll-snap-type:x proximity;scroll-padding-left:14px;gap:10px;padding:2px 14px 6px;-webkit-overflow-scrolling:touch}
  .otb-card{flex:0 0 78%;scroll-snap-align:start}
  .otb-more{display:none}
  .otb-meta{font-size:13px;gap:12px}
}
@media (prefers-reduced-motion:reduce){.otb-dot{animation:none}.otb-card{transition:none}}
`;

function fmt(n) {
  const v = Number(n) || 0;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

// rows: [{ id, kind:"built"|"lane", label, from, to, booked, capacity, who, status, title, onClick }]
export default function Departures({ rows }) {
  const [showAll, setShowAll] = useState(false);
  const gridRef = useRef(null);
  const built = rows.filter((r) => r.kind === "built");
  const lanes = useMemo(
    () => rows.filter((r) => r.kind === "lane").slice().sort((a, b) => (Number(b.booked) || 0) - (Number(a.booked) || 0)),
    [rows]
  );
  const ordered = [...built, ...lanes];
  const isPhone = typeof window !== "undefined" && window.innerWidth <= 760;
  const visible = showAll || isPhone ? ordered : ordered.slice(0, DESKTOP_LIMIT);
  // When loads arrive (or one is added), show the strip from the first card.
  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollLeft = 0;
  }, [built.length]);

  return (
    <section className="otb" aria-label="Loads being worked on">
      <style>{CSS}</style>
      <div className="otb-top">
        <div className="otb-ttl"><span className="otb-dot" />ON THE BOARD</div>
        <div className="otb-meta">
          <span><b>{built.length}</b> building</span>
          <span><b>{lanes.length}</b> lanes open</span>
        </div>
      </div>
      {!ordered.length && <div className="otb-empty" style={{ padding: "0 14px" }}>No loads building and no open lanes right now.</div>}
      <div className="otb-grid" ref={gridRef}>
        {visible.map((r) => {
          const cap = Number(r.capacity) || 0;
          const pct = cap ? Math.min(100, (Number(r.booked) / cap) * 100) : 0;
          return (
            <button key={r.id} className={`otb-card ${r.kind}`} onClick={r.onClick} title={r.title || ""}>
              <div className="otb-row1">
                <span className="otb-label">{r.kind === "built" ? r.label || "Load" : "Open lane"}</span>
                <span className={`otb-pill ${r.status}`}>{r.status === "OVERBOOKED" ? "OVER" : r.status}</span>
              </div>
              <div className="otb-route">{r.from}{" "}<span>→</span>{" "}{r.to}</div>
              <div className="otb-bar"><div className={`otb-fill ${r.status}`} style={{ width: `${pct}%` }} /></div>
              <div className="otb-row1">
                <span className="otb-stalls"><b>{fmt(r.booked)}</b>{cap ? ` of ${fmt(cap)} stalls` : " stalls"}</span>
                <span className="otb-who">{r.who}</span>
              </div>
            </button>
          );
        })}
      </div>
      {!isPhone && ordered.length > DESKTOP_LIMIT && (
        <button className="otb-more" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show less" : `Show all ${ordered.length}`}
        </button>
      )}
    </section>
  );
}
