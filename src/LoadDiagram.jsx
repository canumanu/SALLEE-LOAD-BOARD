// 🗺 Load diagram -- where each horse rides on the trailer.
// Tap a horse, then tap a stall (or drag it). Pairs can be made into box
// stalls; 7B and 11 are always single. Prints a one-page sheet for the driver.
import React, { useMemo, useState } from "react";
import {
  TRAILERS, pairKey, emptyLayout, autoPlace, unplacedHorses, toggleBox, isBox, syncLayout, placeGroupFrom,
  sexConflicts, pairOfSpot,
} from "./trailerLayout.js";

const SEXES = ["", "Colt", "Filly", "Mare", "Gelding", "Stallion", "Ridgling"];
const C = {
  label: { fontSize: 11, letterSpacing: 2, color: "#7f9c8c", fontFamily: "ui-monospace, monospace", fontWeight: 700 },
  btn: { background: "transparent", border: "1px solid #2c4a3a", color: "#9fb8a8", borderRadius: 8, padding: "8px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" },
  gold: { background: "#f0c95a", color: "#0a2417", border: "none", borderRadius: 8, padding: "9px 16px", fontWeight: 800, fontSize: 13, cursor: "pointer" },
};

function fmtStall(x) {
  const n = Number(x) || 0;
  return Number.isInteger(n) ? String(n) : String(n);
}

export function printDiagram(load, layout) {
  const t = TRAILERS[layout.trailer || "standard"];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const cell = (label, h, wide) => `
    <td class="cell${wide ? " wide" : ""}" ${wide ? 'colspan="2"' : ""}>
      <div class="num">${esc(label)}</div>
      <div><b>FROM:</b> ${esc(h && h.from)}</div>
      <div><b>NAME:</b> ${esc(h && h.name)}</div>
      <div class="row2"><span><b>SEX:</b> ${esc(h && h.sex)}</span><span><b>STALL SPACE:</b> ${h ? esc(fmtStall(h.stall)) : ""}</span></div>
      <div><b>TO:</b> ${esc(h && h.to)}</div>
    </td>`;
  const rows = t.rows
    .map((r) => {
      if (r.single) return `<tr>${cell(r.single, layout.slots[r.single], true)}</tr>`;
      if (layout.boxes.includes(pairKey(r.pair))) return `<tr>${cell(`${r.pair[0]} + ${r.pair[1]} · BOX STALL`, layout.slots[r.pair[0]], true)}</tr>`;
      return `<tr>${cell(r.pair[0], layout.slots[r.pair[0]])}${cell(r.pair[1], layout.slots[r.pair[1]])}</tr>`;
    })
    .join("");
  const day = /^\d{4}-\d{2}-\d{2}$/.test(load.tripDate || "")
    ? new Date(load.tripDate + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })
    : load.tripDate || "";
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(load.label)} – load diagram</title>
  <style>
    body{font-family:Arial,Helvetica,sans-serif;margin:18px;color:#111}
    h1{font-size:20px;margin:0 0 2px} .sub{font-size:13px;color:#444;margin-bottom:12px}
    table{width:100%;border-collapse:collapse;table-layout:fixed}
    td.cell{border:2px solid #222;padding:6px 8px;vertical-align:top;font-size:12px;height:92px;position:relative}
    td.cell div{margin:2px 0} .num{position:absolute;top:4px;right:8px;font-size:18px;font-weight:900}
    .row2{display:flex;gap:18px} td.wide{background:#f4f4f4}
    @media print{body{margin:8mm} button{display:none}}
  </style></head><body>
  <h1>${esc(load.label)} — ${esc(load.origin)} → ${esc(load.destination)}</h1>
  <div class="sub">${esc(day)}${load.driver ? " · Driver: " + esc(load.driver) : ""}</div>
  <table>${rows}</table>
  <script>window.onload=function(){setTimeout(function(){window.print()},200)}<\/script>
  </body></html>`;
  const w = window.open("", "_blank");
  if (!w) {
    alert("Your browser blocked the print window — allow pop-ups for this site and try again.");
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

export default function LoadDiagramModal({ load, horses, orders = [], initialLayout, saveNote, onSave, onClose }) {
  // Starts EMPTY: dispatchers drag orders/horses onto the trailer themselves.
  const [layout, setLayout] = useState(() => (initialLayout ? syncLayout(initialLayout, horses) : emptyLayout()));
  const [picked, setPicked] = useState(null); // { key } one horse, or { orderId } a whole order
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const tray = useMemo(() => unplacedHorses(layout, horses), [layout, horses]);
  const trailer = TRAILERS[layout.trailer || "standard"];

  function update(next) {
    setLayout(next);
    setDirty(true);
  }
  function horseByKey(key) {
    return Object.values(layout.slots).find((h) => h && h.key === key) || horses.find((h) => h.key === key);
  }
  function spotOf(key) {
    return Object.keys(layout.slots).find((s) => layout.slots[s] && layout.slots[s].key === key);
  }
  function placeAt(spot, key) {
    const h = horseByKey(key);
    if (!h) return;
    const L = { ...layout, slots: { ...layout.slots }, boxes: [...layout.boxes] };
    const from = spotOf(key);
    const pair = pairOfSpot(spot, L.trailer);
    // A boxed pair is one stall: its horse always sits in the first spot.
    if (pair && L.boxes.includes(pairKey(pair))) spot = pair[0];
    // A horse that needs a box, dropped on a plain pair -> join the pair into a box.
    if (pair && isBox(h) && !L.boxes.includes(pairKey(pair))) {
      const other = pair.find((x) => x !== spot);
      const bumped = L.slots[other];
      if (bumped && bumped.key !== key) {
        delete L.slots[other];
        // the partner goes back where the box horse came from (if that's free), else to the orders list
        if (from && from !== spot && from !== other) L.slots[from] = bumped;
      }
      L.boxes.push(pairKey(pair));
      if (spot !== pair[0]) {
        if (L.slots[pair[0]] && L.slots[pair[0]].key !== key && from && from !== pair[0]) L.slots[from] = L.slots[pair[0]];
        delete L.slots[spot];
        spot = pair[0];
      }
    }
    const there = L.slots[spot];
    if (from && from !== spot) delete L.slots[from];
    if (there && there.key !== key && from && from !== spot && !L.slots[from]) L.slots[from] = there; // swap
    L.slots[spot] = h;
    update(L);
    setPicked(null);
  }
  function placeOrderAt(spot, orderId) {
    const group = tray.filter((h) => h.orderId === orderId);
    if (!group.length) return;
    update(placeGroupFrom(layout, spot, group).layout);
    setPicked(null);
  }
  function clickSpot(spot) {
    if (picked && picked.orderId) placeOrderAt(spot, picked.orderId);
    else if (picked) placeAt(spot, picked.key);
    else if (layout.slots[spot]) setPicked({ key: layout.slots[spot].key });
  }
  function removeFrom(spot) {
    const L = { ...layout, slots: { ...layout.slots } };
    delete L.slots[spot];
    update(L);
  }
  function setSex(spot, sex) {
    const L = { ...layout, slots: { ...layout.slots, [spot]: { ...layout.slots[spot], sex } } };
    update(L);
  }
  async function save() {
    setSaving(true);
    try {
      await onSave(layout);
      setDirty(false);
    } finally {
      setSaving(false);
    }
  }

  const selected = picked && picked.key ? spotOf(picked.key) : null;
  const selHorse = selected ? layout.slots[selected] : null;
  const placedCount = Object.values(layout.slots).filter(Boolean).length;
  const conflicts = sexConflicts(layout);
  const conflictSpots = new Set(conflicts.flatMap((c) => c.pair));
  const usedSpace = Object.values(layout.slots).filter(Boolean).reduce((a, h) => a + (Number(h.stall) || 0), 0);

  function onDropSpot(e, spot) {
    e.preventDefault();
    const key = e.dataTransfer.getData("text/horse");
    const orderId = e.dataTransfer.getData("text/order");
    if (orderId) placeOrderAt(spot, orderId);
    else if (key) placeAt(spot, key);
  }

  const Stall = ({ spot, label, boxed }) => {
    const h = layout.slots[spot];
    const isPicked = h && picked && picked.key === h.key;
    const target = picked && (!h || h.key !== picked.key);
    const wrongSize = h && !boxed && isBox(h);
    const sexClash = h && conflictSpots.has(spot);
    return (
      <div
        className={`ld-stall${h ? " full" : ""}${isPicked ? " picked" : ""}${target ? " target" : ""}${wrongSize || sexClash ? " wrong" : ""}`}
        onClick={() => clickSpot(spot)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => onDropSpot(e, spot)}
        title={h ? `${h.name || "Horse"} — tap to select, drag to move` : `Stall ${label}`}
        data-spot={spot}
      >
        {h ? (
          <div className="ld-horse" draggable onDragStart={(e) => e.dataTransfer.setData("text/horse", h.key)}>
            <span className="ld-tag">{h.name || "(no name)"}</span>
            <span className="ld-sub">{label} · {fmtStall(h.stall)}{h.sex ? ` · ${h.sex}` : ""}</span>
            {wrongSize && <span className="ld-warn">needs a box</span>}
            {sexClash && <span className="ld-warn">⚠ {h.sex} beside {h.sex && /colt|stallion|ridgling/i.test(h.sex) ? "a female" : "a male"}</span>}
          </div>
        ) : (
          <span className="ld-plus">{picked ? "↓" : "+"}</span>
        )}
      </div>
    );
  };

  return (
    <div className="ld-back" onClick={onClose}>
      <style>{LD_CSS}</style>
      <div className="ld-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Load diagram for ${load.label}`}>
        <div className="ld-head">
          <div>
            <div className="ld-kicker">LOAD DIAGRAM · {trailer.name.toUpperCase()}</div>
            <div className="ld-title">{load.label}</div>
            <div className="ld-route">{load.origin} → {load.destination}{load.driver ? ` · ${load.driver}` : ""}{load.tripDate ? ` · ${load.tripDate}` : ""}</div>
          </div>
          <div className="ld-headr">
            <div className="ld-count"><b>{placedCount}</b><span>horse{placedCount === 1 ? "" : "s"} on · {fmtStall(usedSpace)} stalls</span></div>
            <button className="ld-x" onClick={onClose} aria-label="Close">×</button>
          </div>
        </div>

        <div className="ld-body">
          <div className="ld-truckcol">
            {conflicts.length > 0 && (
              <div className="ld-alert" role="alert">
                {conflicts.map((c) => (
                  <div key={pairKey(c.pair)}>
                    ⚠ Stall {c.pair[0]}–{c.pair[1]}: <b>{c.a.name || "horse"}</b> ({c.a.sex}) is beside <b>{c.b.name || "horse"}</b> ({c.b.sex}). Make it a box stall (⇔) or move one.
                  </div>
                ))}
              </div>
            )}
            <div className="ld-truck">
              <div className="ld-cabrow"><div className="ld-lbl" /><div className="ld-cab"><div className="ld-wind" /><div className="ld-stripe" /></div></div>
              <div className="ld-rows">
                {trailer.rows.map((r) => {
                  if (r.single) {
                    return (
                      <div className="ld-row" key={r.single}>
                        <div className="ld-lbl"><span className="ld-num">{r.single}</span><span className="ld-fixed">fixed</span></div>
                        <div className="ld-cells one"><Stall spot={r.single} label={r.single} boxed /></div>
                      </div>
                    );
                  }
                  const boxed = layout.boxes.includes(pairKey(r.pair));
                  return (
                    <div className="ld-row" key={pairKey(r.pair)}>
                      <div className="ld-lbl">
                        <span className="ld-num">{r.pair[0]}–{r.pair[1]}</span>
                        <button className={`ld-box${boxed ? " on" : ""}`} onClick={() => update(toggleBox(layout, r.pair))}
                          title={boxed ? `Split ${r.pair[0]} & ${r.pair[1]} back into two stalls` : `Make ${r.pair[0]}+${r.pair[1]} one box stall`}>
                          {boxed ? "BOX ✓" : "BOX"}
                        </button>
                      </div>
                      {boxed ? (
                        <div className="ld-cells one">
                          <Stall spot={r.pair[0]} label={`${r.pair[0]}+${r.pair[1]} box`} boxed />
                          <button className="ld-join on" onClick={() => update(toggleBox(layout, r.pair))} title={`Split the box back into stalls ${r.pair[0]} and ${r.pair[1]}`}>⇹ split</button>
                        </div>
                      ) : (
                        <div className="ld-cells">
                          <Stall spot={r.pair[0]} label={r.pair[0]} /><Stall spot={r.pair[1]} label={r.pair[1]} />
                          <button className="ld-join" onClick={() => update(toggleBox(layout, r.pair))} title={`Join ${r.pair[0]} and ${r.pair[1]} into one box stall`} aria-label={`Make ${r.pair[0]} and ${r.pair[1]} a box stall`}>⇔</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="ld-panel">
            {selHorse ? (
              <div className="ld-card sel">
                <div className="ld-ph">IN STALL {selected}{layout.boxes.some((b) => b.split("-")[0] === selected) ? " (BOX)" : ""}</div>
                <div className="ld-selname">{selHorse.name || "(no name yet)"}</div>
                <div className="ld-kv"><span>FROM</span><b>{selHorse.from || "—"}</b></div>
                <div className="ld-kv"><span>TO</span><b>{selHorse.to || "—"}</b></div>
                <div className="ld-kv"><span>STALL SPACE</span><b>{fmtStall(selHorse.stall)}</b></div>
                <div className="ld-kv">
                  <span>SEX</span>
                  <select value={selHorse.sex || ""} onChange={(e) => setSex(selected, e.target.value)}>
                    {SEXES.map((x) => <option key={x} value={x}>{x || "—"}</option>)}
                  </select>
                </div>
                <div className="ld-selbtns">
                  <button className="ld-btn" onClick={() => { removeFrom(selected); setPicked(null); }}>Take off trailer</button>
                  <button className="ld-btn" onClick={() => setPicked(null)}>Done</button>
                </div>
                <div className="ld-hint">Tap another stall to move it there (or swap).</div>
              </div>
            ) : null}

            <div className="ld-card">
              <div className="ld-ph">ORDERS ON THIS LOAD <span>{tray.length} horse{tray.length === 1 ? "" : "s"} to place</span></div>
              {tray.length === 0 && <div className="ld-hint">Every horse has a stall.</div>}
              {Array.from(new Set(tray.map((h) => h.orderId))).map((oid) => {
                const group = tray.filter((h) => h.orderId === oid);
                const o = orders.find((x) => x.id === oid) || {};
                const orderPicked = picked && picked.orderId === oid;
                return (
                  <div key={oid} className={`ld-order${orderPicked ? " on" : ""}`}>
                    <div className="ld-ordhead" draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/order", oid)}
                      onClick={() => setPicked(orderPicked ? null : { orderId: oid })}
                      title="Drag (or tap, then tap a stall) to put this whole order on the trailer">
                      <span className="ld-grip">⠿</span>
                      <b>{group[0].from || "?"} → {group[0].to || "?"}</b>
                      <span className="ld-dim">{o.originTrainer ? ` · ${o.originTrainer}` : ""} · {group.length} horse{group.length === 1 ? "" : "s"}</span>
                    </div>
                    <div className="ld-chips">
                      {group.map((h) => {
                        const on = picked && picked.key === h.key;
                        return (
                          <button key={h.key} className={`ld-chip${on ? " on" : ""}`} draggable
                            onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData("text/horse", h.key); }}
                            onClick={() => setPicked(on ? null : { key: h.key })}>
                            {h.name || "(no name)"} · {fmtStall(h.stall)}{isBox(h) ? " box" : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {picked && !selHorse && (
                <div className="ld-hint gold">
                  {picked.orderId ? "Now tap the stall where this order should start." : `Now tap a stall for ${horseByKey(picked.key)?.name || "this horse"}.`}
                </div>
              )}
            </div>

            {saveNote && <div className="ld-note">{saveNote}</div>}
            <div className="ld-actions">
              <button className="ld-btn" onClick={() => update(autoPlace(layout, horses).layout)} title="Put every horse not on the trailer into the next open stall">Auto-place</button>
              <button className="ld-btn" onClick={() => { update(emptyLayout(layout.trailer)); setPicked(null); }} title="Take every horse off the trailer">Clear</button>
              <button className="ld-btn" onClick={() => printDiagram(load, layout)}>🖨 Print</button>
              <button className="ld-save" onClick={save} disabled={saving || !dirty}>{saving ? "Saving…" : dirty ? "Save diagram" : "Saved"}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const LD_CSS = `
.ld-back{position:fixed;inset:0;z-index:80;background:rgba(3,9,6,.78);backdrop-filter:blur(3px);display:flex;align-items:flex-start;justify-content:center;padding:24px 12px;overflow-y:auto}
.ld-sheet{width:100%;max-width:920px;background:#06120c;border:1px solid #1d3527;border-radius:20px;box-shadow:0 24px 70px rgba(0,0,0,.55);padding:20px 22px 22px;color:#eef5f0;font-family:Inter,system-ui,sans-serif}
.ld-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
.ld-kicker{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:11px;letter-spacing:3px;color:#8fae9c}
.ld-title{font-family:"Space Grotesk",Inter,sans-serif;font-size:26px;font-weight:700;margin-top:4px}
.ld-route{font-size:13px;color:#a9c3b4;margin-top:2px}
.ld-headr{display:flex;gap:12px;align-items:flex-start}
.ld-count{text-align:right;display:flex;flex-direction:column}
.ld-count b{font-family:"Space Grotesk",sans-serif;font-size:26px;color:#f0c95a;line-height:1}
.ld-count span{font-size:11px;color:#8fae9c;margin-top:3px}
.ld-x{width:36px;height:36px;border-radius:50%;border:1px solid #2c4a3a;background:transparent;color:#a9c3b4;font-size:20px;cursor:pointer}
.ld-body{display:flex;gap:22px;margin-top:16px;align-items:flex-start}
.ld-truckcol{flex:0 0 360px}
.ld-truck{display:flex;flex-direction:column}
.ld-cabrow{display:flex;gap:10px}
.ld-cab{flex:1;height:60px;margin:0 22px -1px;background:#e8efe9;border-radius:26px 26px 8px 8px;position:relative}
.ld-wind{position:absolute;left:16%;right:16%;top:14px;height:16px;border-radius:9px;background:#183a2a}
.ld-stripe{position:absolute;left:36%;right:36%;bottom:9px;height:5px;border-radius:3px;background:#f0c95a}
.ld-rows{display:flex;flex-direction:column;gap:6px;position:relative}
.ld-rows::before{content:"";position:absolute;left:80px;right:0;top:-6px;bottom:-6px;border:2px solid #d9e4dc;border-radius:12px;pointer-events:none}
.ld-row{display:flex;gap:10px;align-items:stretch}
.ld-row:first-child{margin-top:6px}.ld-row:last-child{margin-bottom:6px}
.ld-lbl{flex:0 0 70px;display:flex;flex-direction:column;justify-content:center;gap:4px;position:relative}
.ld-lbl::after{content:"";position:absolute;left:50px;right:-14px;top:50%;border-top:1px dashed #2f6048}
.ld-num{font-family:"Space Grotesk",sans-serif;font-size:19px;font-weight:700;color:#fff;position:relative;z-index:1;background:#06120c;align-self:flex-start;padding-right:4px}
.ld-fixed{font-size:9px;letter-spacing:1.5px;color:#5f8270;text-transform:uppercase;position:relative;z-index:1;background:#06120c;align-self:flex-start;padding-right:4px}
.ld-box{align-self:flex-start;position:relative;z-index:1;font:700 9px/1 "JetBrains Mono",monospace;letter-spacing:1.5px;padding:4px 6px;border-radius:5px;border:1px solid #2c4a3a;background:#06120c;color:#6f9a85;cursor:pointer}
.ld-box.on{border-color:#f0c95a;color:#f0c95a}
.ld-cells{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:0 8px;position:relative}
.ld-join{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;border:1px solid #2f7a58;background:#06120c;color:#7be0a8;font-size:13px;cursor:pointer;z-index:2;padding:0;display:flex;align-items:center;justify-content:center}
.ld-join:hover{border-color:#f0c95a;color:#f0c95a}
.ld-join.on{left:auto;right:14px;top:6px;transform:none;width:auto;height:auto;border-radius:6px;padding:3px 7px;font:700 9px/1 "JetBrains Mono",monospace;letter-spacing:1px;color:#f0c95a;border-color:#6b5a22}
.ld-alert{background:#3a1410;border:1px solid #f07a5a;color:#ffd9cf;border-radius:12px;padding:10px 12px;font-size:12.5px;line-height:1.45;margin-bottom:10px}
.ld-alert b{color:#fff}
.ld-cells.one{grid-template-columns:1fr}
.ld-stall{min-height:56px;border-radius:9px;border:1px solid #1f4231;background:#0a1d14;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:border-color .15s,background .15s;padding:5px;min-width:0}
.ld-stall:hover{border-color:#3e7a5c}
.ld-stall.full{background:#12301f;border-color:#2c5a44}
.ld-stall.target{border-style:dashed;border-color:#7be0a8}
.ld-stall.picked{border-color:#f0c95a;box-shadow:0 0 0 2px rgba(240,201,90,.35)}
.ld-stall.wrong{border-color:#f07a5a}
.ld-plus{font-size:22px;color:#4f8a6a;font-weight:300}
.ld-horse{display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0;max-width:100%;cursor:grab}
.ld-tag{background:#f0c95a;color:#1d1600;font-weight:800;font-size:11px;letter-spacing:.3px;text-transform:uppercase;padding:3px 7px;border-radius:5px;text-align:center;line-height:1.2;max-width:100%;overflow-wrap:anywhere}
.ld-sub{font-size:10.5px;color:#a9c3b4}
.ld-warn{font-size:10px;font-weight:700;color:#f07a5a}
.ld-panel{flex:1;min-width:0;display:flex;flex-direction:column;gap:12px}
.ld-card{background:#f4f7f4;color:#13241b;border-radius:16px;padding:14px 16px}
.ld-card.sel{background:#fff8e2;border:1px solid #f0c95a}
.ld-ph{font-family:"JetBrains Mono",monospace;font-size:11px;letter-spacing:2px;font-weight:700;color:#3f5f4d;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.ld-ph span{letter-spacing:0;font-family:Inter,sans-serif;font-weight:600;color:#6c8577}
.ld-selname{font-family:"Space Grotesk",sans-serif;font-size:20px;font-weight:700;margin-bottom:6px}
.ld-kv{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px;padding:5px 0;border-top:1px solid #ece4c8}
.ld-kv span{font-size:11px;letter-spacing:1.5px;color:#6c6a55;font-weight:700}
.ld-kv select{font-size:13px;padding:4px 6px;border-radius:6px;border:1px solid #cfc7a8;background:#fff}
.ld-selbtns{display:flex;gap:8px;margin-top:10px}
.ld-order{border:1px solid #dbe5dd;background:#fff;border-radius:12px;padding:9px 10px;margin-top:8px}
.ld-order.on{border-color:#d8a92c;background:#fff8e2}
.ld-ordhead{font-size:13px;cursor:grab;margin-bottom:6px}
.ld-grip{color:#c29a2a;margin-right:6px}
.ld-dim{color:#6c8577}
.ld-chips{display:flex;flex-wrap:wrap;gap:6px}
.ld-chip{font:600 12px Inter,sans-serif;padding:6px 10px;border-radius:999px;border:1px solid #cfdcd3;background:#f4f7f4;color:#13241b;cursor:grab}
.ld-chip.on{border-color:#d8a92c;background:#f0c95a}
.ld-hint{font-size:12px;color:#6c8577;margin-top:8px}
.ld-hint.gold{color:#9a7414;font-weight:700}
.ld-note{font-size:12px;color:#f0a95a}
.ld-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.ld-btn{background:transparent;border:1px solid #2c4a3a;color:#a9c3b4;border-radius:10px;padding:9px 13px;font:700 12px Inter,sans-serif;cursor:pointer}
.ld-card .ld-btn{border-color:#cfc7a8;color:#3f4a2f}
.ld-save{background:#f0c95a;color:#1d1600;border:none;border-radius:10px;padding:10px 18px;font:800 13px Inter,sans-serif;cursor:pointer}
.ld-save:disabled{opacity:.5;cursor:default}
@media (max-width:760px){
  .ld-back{padding:0}
  .ld-sheet{border-radius:0;min-height:100%;padding:16px 14px 24px;border:none}
  .ld-body{flex-direction:column;gap:16px}
  .ld-truckcol{flex:none;width:100%}
  .ld-lbl{flex-basis:58px}
  .ld-rows::before{left:68px}
  .ld-num{font-size:17px}
  .ld-panel{width:100%}
  .ld-title{font-size:22px}
  .ld-card.sel{position:fixed;left:8px;right:8px;bottom:8px;z-index:90;box-shadow:0 -10px 40px rgba(0,0,0,.45);max-height:60vh;overflow-y:auto}
}
`;
