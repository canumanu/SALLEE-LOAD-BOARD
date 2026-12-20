import React, { useEffect, useMemo, useRef, useState } from "react";

// Live split-flap "Departures" board across the top of the Load Board.
// Rows = loads being built (Built Loads) first, then open lanes from the
// order pool. Pages rotate every few seconds; each cell flips through
// random characters before settling, like an airport board.

const FLAP_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/.·";
const ROWS_PER_PAGE = 5;
const PAGE_MS = 8000;

const CSS = `
.dep{background:#06120c;border:1px solid #1d3527;border-radius:16px;padding:16px 18px 10px;
  font-family:"JetBrains Mono",ui-monospace,monospace;color:#eef5f0;position:relative;overflow:hidden}
.dep::after{content:"";position:absolute;inset:0;pointer-events:none;
  background:repeating-linear-gradient(0deg,rgba(255,255,255,.015) 0 1px,transparent 1px 3px)}
.dep-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;flex-wrap:wrap}
.dep-ttl{display:flex;align-items:center;gap:10px;font-size:12px;letter-spacing:4px;color:#f0c95a;font-weight:700}
.dep-dot{width:8px;height:8px;border-radius:50%;background:#7be0a8;box-shadow:0 0 8px #7be0a8;animation:dep-blink 1.4s ease infinite}
.dep-meta{font-size:12px;color:#8fae9c;letter-spacing:1px;display:flex;gap:14px;align-items:center}
.dep-meta b{color:#f0c95a}
.dep-grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1.35fr) minmax(0,.9fr) minmax(0,1.2fr) auto;column-gap:16px;align-items:center}
.dep-h{font-size:10px;letter-spacing:2px;color:#5f8270;padding:0 0 6px;border-bottom:1px solid #16301f}
.dep-row{display:contents;cursor:pointer}
.dep-row>div{padding:7px 0;border-bottom:1px solid #102419;min-width:0}
.dep-row:hover>div{background:rgba(240,201,90,.04)}
.dep-cells{display:flex;gap:2px;overflow:hidden}
.dep-c{flex:0 0 auto;width:17px;height:24px;display:flex;align-items:center;justify-content:center;
  background:linear-gradient(#10261b 0 50%,#0c2016 50% 100%);border-radius:3px;font-size:14px;font-weight:700;position:relative}
.dep-c::after{content:"";position:absolute;left:0;right:0;top:50%;height:1px;background:#030b07}
.dep-c.f{animation:dep-flip .09s linear}
.dep-gold{color:#f0c95a}.dep-white{color:#fff}.dep-dim{color:#a9c3b4}
.dep-pill{display:inline-block;font-size:10px;font-weight:800;letter-spacing:1.5px;padding:4px 10px;border-radius:999px;white-space:nowrap;font-family:Inter,system-ui,sans-serif}
.dep-pill.building{background:#7be0a8;color:#06231a}
.dep-pill.full{background:#f0c95a;color:#2a1f00}
.dep-pill.over{background:#f07a5a;color:#2a0a00}
.dep-pill.open{background:#173828;color:#7be0a8;border:1px solid #2c5a44}
.dep-foot{display:flex;justify-content:space-between;align-items:center;margin-top:8px;font-size:11px;color:#5f8270}
.dep-pages{display:flex;gap:5px}
.dep-pg{width:18px;height:3px;border-radius:2px;background:#1d3527;border:none;padding:0;cursor:pointer}
.dep-pg.on{background:#f0c95a}
.dep-empty{padding:14px 0;color:#8fae9c;font-size:13px;grid-column:1/-1}
@keyframes dep-blink{0%,100%{opacity:1}50%{opacity:.3}}
@keyframes dep-flip{0%{transform:scaleY(1)}50%{transform:scaleY(.15)}100%{transform:scaleY(1)}}
@media (max-width:900px){.dep-hide-md{display:none!important}.dep-grid{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr) minmax(0,.8fr) auto}}
.dep-list{display:flex;flex-direction:column}
.dep-prow{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #102419;cursor:pointer}
.dep-pstack{display:flex;flex-direction:column;gap:3px;min-width:0}
.dep-pside{display:flex;flex-direction:column;align-items:flex-end;gap:5px;flex:0 0 auto}
.dep-pstall{font-size:11px;color:#a9c3b4}
@media (max-width:560px){
  .dep{padding:12px 12px 8px;border-radius:12px}
  .dep-c{width:12px;height:18px;font-size:11px;border-radius:2px}
  .dep-cells{gap:1px}
  .dep-hide-sm{display:none!important}
}
@media (prefers-reduced-motion:reduce){.dep-dot,.dep-c.f{animation:none}}
`;

const reduced = typeof window !== "undefined" && window.matchMedia
  ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
  : false;

function pad(text, len) {
  const t = String(text || "").toUpperCase().replace(/\s+/g, " ").trim();
  return t.length > len ? t.slice(0, len - 1) + "." : t.padEnd(len, " ");
}

// One split-flap word. When `text` changes, each cell flips through random
// characters and settles left to right.
function Flap({ text, len, tone = "white" }) {
  const target = pad(text, len);
  // Start blank so the board flips in on first load.
  const [shown, setShown] = useState(() => (reduced ? target : pad("", len)));
  const [flipping, setFlipping] = useState(() => new Set());
  const prev = useRef(reduced ? target : pad("", len));

  useEffect(() => {
    if (prev.current === target) return;
    prev.current = target;
    if (reduced) { setShown(target); return; }
    let tick = 0;
    const settleAt = (i) => 3 + i; // ticks before cell i settles
    const id = setInterval(() => {
      tick += 1;
      let done = true;
      const flips = new Set();
      const next = target.split("").map((ch, i) => {
        if (tick >= settleAt(i)) return ch;
        done = false;
        flips.add(i);
        return ch === " " && tick % 2 ? " " : FLAP_CHARS[(Math.random() * FLAP_CHARS.length) | 0];
      }).join("");
      setShown(next);
      setFlipping(flips);
      if (done) { clearInterval(id); setFlipping(new Set()); }
    }, 55);
    return () => clearInterval(id);
  }, [target]);

  return (
    <div className={`dep-cells dep-${tone}`} aria-label={String(text || "")}>
      {shown.split("").map((ch, i) => (
        <span key={i} className={`dep-c${flipping.has(i) ? " f" : ""}`} aria-hidden="true">{ch === " " ? "\u00a0" : ch}</span>
      ))}
    </div>
  );
}

const STATUS_CLASS = { BUILDING: "building", FULL: "full", OVERBOOKED: "over", OPEN: "open" };

function fmt(n) {
  const v = Number(n) || 0;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function usePhone() {
  const q = "(max-width: 560px)";
  const get = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(q).matches : false);
  const [m, setM] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => (mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on));
  }, []);
  return m;
}

// rows: [{ id, kind:"built"|"lane", from, to, booked, capacity, who, status, onClick }]
export default function Departures({ rows, now = new Date() }) {
  const pages = useMemo(() => {
    const out = [];
    for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) out.push(rows.slice(i, i + ROWS_PER_PAGE));
    return out.length ? out : [[]];
  }, [rows]);
  const [page, setPage] = useState(0);
  const [hover, setHover] = useState(false);
  const phone = usePhone();

  useEffect(() => { if (page >= pages.length) setPage(0); }, [pages.length, page]);
  useEffect(() => {
    if (pages.length < 2 || hover) return;
    const id = setInterval(() => setPage((p) => (p + 1) % pages.length), PAGE_MS);
    return () => clearInterval(id);
  }, [pages.length, hover]);

  const current = pages[page] || [];
  // Keep the board a steady height: pad the page with blank rows.
  const padded = rows.length ? [...current, ...Array(Math.max(0, Math.min(ROWS_PER_PAGE, rows.length) - current.length)).fill(null)] : [];
  const building = rows.filter((r) => r.kind === "built").length;
  const lanes = rows.filter((r) => r.kind === "lane").length;

  return (
    <section className="dep" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} aria-label="Departures — loads being worked on">
      <style>{CSS}</style>
      <div className="dep-top">
        <div className="dep-ttl"><span className="dep-dot" />DEPARTURES</div>
        <div className="dep-meta">
          <span><b>{building}</b> building</span>
          <span><b>{lanes}</b> lanes open</span>
          <span className="dep-hide-sm">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
      </div>
      {phone ? (
        <div className="dep-list">
          {!rows.length && <div className="dep-empty">No loads building and no open lanes right now.</div>}
          {padded.map((r, i) => (
            <div key={`${page}-${i}`} className="dep-prow" onClick={r ? r.onClick : undefined} title={r ? r.title || "" : undefined} aria-hidden={r ? undefined : "true"}>
              <div className="dep-pstack">
                <Flap text={r ? r.from : ""} len={14} tone="gold" />
                <Flap text={r ? r.to : ""} len={14} />
              </div>
              <div className="dep-pside">
                {r && <span className={`dep-pill ${STATUS_CLASS[r.status] || "open"}`}>{r.status}</span>}
                {r && <span className="dep-pstall">{r.capacity ? `${fmt(r.booked)} / ${fmt(r.capacity)}` : fmt(r.booked)}</span>}
              </div>
            </div>
          ))}
        </div>
      ) : (
      <div className="dep-grid">
        <div className="dep-h">FROM</div>
        <div className="dep-h">TO</div>
        <div className="dep-h dep-hide-sm">STALLS</div>
        <div className="dep-h dep-hide-md">DRIVER / DATE</div>
        <div className="dep-h">STATUS</div>
        {!rows.length && <div className="dep-empty">No loads building and no open lanes right now.</div>}
        {padded.map((r, i) =>
          r ? (
            <div key={`${page}-${i}`} className="dep-row" onClick={r.onClick} title={r.title || ""}>
              <div><Flap text={r.from} len={11} tone="gold" /></div>
              <div><Flap text={r.to} len={13} /></div>
              <div className="dep-hide-sm"><Flap text={r.capacity ? `${fmt(r.booked)}/${fmt(r.capacity)}` : fmt(r.booked)} len={7} tone="dim" /></div>
              <div className="dep-hide-md"><Flap text={r.who || "—"} len={12} tone="dim" /></div>
              <div><span className={`dep-pill ${STATUS_CLASS[r.status] || "open"}`}>{r.status}</span></div>
            </div>
          ) : (
            <div key={`${page}-blank-${i}`} className="dep-row" aria-hidden="true">
              <div><Flap text="" len={11} /></div>
              <div><Flap text="" len={13} /></div>
              <div className="dep-hide-sm"><Flap text="" len={7} /></div>
              <div className="dep-hide-md"><Flap text="" len={12} /></div>
              <div />
            </div>
          )
        )}
      </div>
      )}
      <div className="dep-foot">
        <span>Tap a row to open it</span>
        {pages.length > 1 && (
          <div className="dep-pages">
            {pages.map((_, i) => (
              <button key={i} className={`dep-pg${i === page ? " on" : ""}`} onClick={() => setPage(i)} aria-label={`Page ${i + 1}`} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
