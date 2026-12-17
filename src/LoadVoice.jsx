// 🎤 Voice panel for the Load Board. Speak (or type) a load, check the preview,
// then it opens "Build a Load" already filled in -- with Auto-fill to capacity
// already run -- for a final look before saving.
import React, { useEffect, useRef, useState } from "react";
import { canListen, listenOnce, say, isYes, isNo, stopListening } from "./speech.js";
import { parseLoadCommand } from "./voiceParse.js";
import { dispatchDriverLabel } from "./dispatchLink.js";

const C = {
  label: { fontSize: 11, letterSpacing: 2, color: "#7f9c8c", fontFamily: "ui-monospace, monospace", fontWeight: 700 },
  input: { background: "#0f2419", border: "1px solid #2c4a3a", color: "#eaf3ec", borderRadius: 8, padding: "9px 10px", fontSize: 13 },
  missing: { borderColor: "#ff6b6b", boxShadow: "0 0 0 1px #ff6b6b" },
  btn: { background: "transparent", border: "1px solid #2c4a3a", color: "#9fb8a8", borderRadius: 8, padding: "10px 14px", fontWeight: 700, fontSize: 13, cursor: "pointer" },
  gold: { background: "#f0c95a", color: "#0a2417", border: "none", borderRadius: 8, padding: "10px 18px", fontWeight: 800, fontSize: 13, cursor: "pointer" },
};

function dayLabel(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", month: "numeric", day: "numeric" });
}

export default function LoadVoicePanel({ origins, destinations, drivers, driversError, onBuild, onClose }) {
  const [text, setText] = useState("");
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState(
    canListen
      ? "Listening… say something like “Build a load Kentucky to South Florida Thursday, Sebastian, auto-fill.”"
      : "Voice isn't supported in this browser — type the load below (Edge or Chrome support voice)."
  );
  const [listening, setListening] = useState(false);
  const draftRef = useRef(null);
  draftRef.current = draft;
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    if (canListen) listen(false);
    const onKey = (e) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      mounted.current = false;
      stopListening();
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function close() {
    stopListening();
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch { /* ignore */ }
    onClose();
  }

  async function listen(yesMode) {
    setListening(true);
    setStatus(yesMode ? "Listening for “yes” or “cancel”…" : "Listening…");
    let heard = "";
    try {
      heard = await listenOnce((t) => { if (!yesMode && mounted.current) setText(t); });
    } catch (err) {
      if (mounted.current) {
        setListening(false);
        setStatus("Microphone is blocked for this page — click the lock icon in the address bar and allow the microphone, or type below.");
      }
      return;
    }
    if (!mounted.current) return;
    setListening(false);
    if (!heard) { setStatus(yesMode ? "Didn't hear a yes — click Build it, or Speak to try again." : "Didn't catch anything — click Speak and try again, or type it."); return; }
    if (draftRef.current && isYes(heard)) { build(draftRef.current); return; }
    if (isNo(heard)) { if (yesMode) { setStatus("OK — fix anything below, then click Build it."); return; } close(); return; }
    setText(heard);
    read(heard, true);
  }

  function problemsOf(d) {
    const p = [];
    if (!d) return ["Say or type a load first"];
    if (!d.origin) p.push(d.heardOrigin ? `“${d.heardOrigin}” isn't a lane on the board — pick the origin` : "Pick the origin");
    if (!d.destination) p.push(d.heardDestination ? `“${d.heardDestination}” isn't a lane on the board — pick the destination` : "Pick the destination");
    if (d.ambiguous) p.push(`Pick which “${d.ambiguous.heard}”`);
    return p;
  }

  async function read(t, speak) {
    const d = parseLoadCommand(t, { origins, destinations, drivers });
    setDraft(d);
    const probs = problemsOf(d);
    if (!speak) return;
    if (probs.length) {
      setStatus("Fix the red items below, then click Build it.");
      say(`Almost. ${probs[0]}.`);
      return;
    }
    const drv = drivers.find((x) => x.id === d.driverId);
    const parts = [`${d.origin} to ${d.destination}`];
    if (d.tripDate) parts.push(dayLabel(d.tripDate).split(",")[0]);
    if (drv) parts.push(drv.name1.replace(/\./g, ""));
    if (d.autoFill) parts.push("filled to capacity");
    setStatus("Ready. Say “yes” or click Build it.");
    const spoke = await say(`${parts.join(", ")}. Say yes to build it.`);
    if (spoke && canListen && mounted.current && draftRef.current) listen(true);
  }

  function build(d) {
    if (problemsOf(d).length) { setStatus("Fix the red items below first."); return; }
    const drv = drivers.find((x) => x.id === d.driverId);
    stopListening();
    onBuild({
      origin: d.origin,
      destination: d.destination,
      tripDate: d.tripDate || "",
      driverId: drv ? drv.id : "",
      driver: drv ? dispatchDriverLabel(drv) : "",
      capacity: d.capacity || undefined,
      autoFill: !!d.autoFill,
      fromVoice: true,
    });
  }

  const set = (patch) => setDraft((prev) => ({ ...(prev || { autoFill: true }), ...patch }));
  const probs = draft ? problemsOf(draft) : [];

  return (
    <div onClick={close} style={{ position: "fixed", inset: 0, background: "rgba(4,10,7,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 70, padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, background: "#0b1c14", border: "1px solid #22402f", borderRadius: 16, boxShadow: "0 20px 60px rgba(0,0,0,0.5)", padding: "22px 26px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={C.label}>VOICE</div>
            <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>🎤 Build a load by voice</div>
          </div>
          <button onClick={close} style={{ ...C.btn, width: 32, height: 32, padding: 0, fontSize: 18 }}>×</button>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); stopListening(); setListening(false); read(text, false); } }}
            placeholder="Build a load Kentucky to South Florida Thursday, Sebastian, auto-fill"
            style={{ ...C.input, flex: 1, minHeight: 60, fontSize: 14, resize: "vertical" }}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <button
              onClick={() => (listening ? (stopListening(), setListening(false)) : listen(false))}
              disabled={!canListen}
              style={{ ...C.gold, minWidth: 96, background: listening ? "#b3261e" : "#f0c95a", color: listening ? "#fff" : "#0a2417", opacity: canListen ? 1 : 0.4 }}
            >
              {listening ? "■ Stop" : "🎤 Speak"}
            </button>
            <button onClick={() => { stopListening(); setListening(false); read(text, false); }} style={C.btn}>Read it</button>
          </div>
        </div>
        <div style={{ fontSize: 12, color: listening ? "#ff8a80" : "#8fae9c", marginTop: 8, minHeight: 16, fontWeight: listening ? 700 : 400 }}>{status}</div>
        {driversError && (
          <div style={{ fontSize: 12, color: "#f0a95a", marginTop: 4 }}>Couldn't load the Dispatch Board's driver list — you can still build the load and type the driver in.</div>
        )}

        {draft && (
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 150px" }}>
                <label style={C.label}>ORIGIN</label>
                <select value={draft.origin} onChange={(e) => set({ origin: e.target.value })} style={{ ...C.input, ...(draft.origin ? {} : C.missing) }}>
                  <option value="">Choose…</option>
                  {origins.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
              <div style={{ color: "#3f5f4d", fontSize: 18, paddingBottom: 8 }}>→</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 150px" }}>
                <label style={C.label}>DESTINATION</label>
                <select value={draft.destination} onChange={(e) => set({ destination: e.target.value })} style={{ ...C.input, ...(draft.destination ? {} : C.missing) }}>
                  <option value="">Choose…</option>
                  {destinations.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 180px" }}>
                <label style={C.label}>DRIVER</label>
                {draft.ambiguous ? (
                  <select value="" onChange={(e) => set({ driverId: e.target.value, ambiguous: null })} style={{ ...C.input, ...C.missing }}>
                    <option value="">Which “{draft.ambiguous.heard}”?</option>
                    {draft.ambiguous.candidates.map((id) => {
                      const d = drivers.find((x) => x.id === id);
                      return <option key={id} value={id}>{dispatchDriverLabel(d)}</option>;
                    })}
                  </select>
                ) : (
                  <select value={draft.driverId || ""} onChange={(e) => set({ driverId: e.target.value })} style={C.input}>
                    <option value="">— none yet —</option>
                    {drivers.map((d) => <option key={d.id} value={d.id}>{dispatchDriverLabel(d)}{d.location ? ` [${d.location}]` : ""}</option>)}
                  </select>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 140px" }}>
                <label style={C.label}>TRIP DATE</label>
                <input type="date" value={draft.tripDate || ""} onChange={(e) => set({ tripDate: e.target.value })} style={C.input} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "0 1 100px" }}>
                <label style={C.label}>CAPACITY</label>
                <input type="number" step="1.5" min="1.5" value={draft.capacity || ""} placeholder="21" onChange={(e) => set({ capacity: e.target.value ? Number(e.target.value) : null })} style={C.input} />
              </div>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#eaf3ec", cursor: "pointer" }}>
              <input type="checkbox" checked={!!draft.autoFill} onChange={(e) => set({ autoFill: e.target.checked })} />
              Auto-fill to capacity with open requests on this lane
            </label>
            {probs.length > 0 && <div style={{ fontSize: 12, color: "#ff8a80", fontWeight: 700 }}>{probs.join(" · ")}</div>}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
          <button onClick={close} style={C.btn}>Cancel</button>
          <button
            onClick={() => draft && build(draft)}
            disabled={!draft || probs.length > 0}
            style={{ ...C.gold, opacity: !draft || probs.length > 0 ? 0.4 : 1, cursor: !draft || probs.length > 0 ? "not-allowed" : "pointer" }}
          >
            Build it →
          </button>
        </div>
      </div>
    </div>
  );
}
