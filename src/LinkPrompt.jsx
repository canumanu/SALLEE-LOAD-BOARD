// After a load is saved with a driver + day: offer to link it to that driver's
// job card on the Dispatch Board that day, or create a new job card for it.
import React, { useEffect, useRef, useState } from "react";
import { canListen, listenOnce, say, isYes, isNo, stopListening } from "./speech.js";
import { dispatchDriverLabel } from "./dispatchLink.js";

const C = {
  label: { fontSize: 11, letterSpacing: 2, color: "#7f9c8c", fontFamily: "ui-monospace, monospace", fontWeight: 700 },
  btn: { background: "transparent", border: "1px solid #2c4a3a", color: "#9fb8a8", borderRadius: 8, padding: "10px 14px", fontWeight: 700, fontSize: 13, cursor: "pointer" },
  option: { textAlign: "left", background: "#0f2419", border: "1px solid #2c4a3a", color: "#eaf3ec", borderRadius: 10, padding: "12px 14px", fontSize: 13, cursor: "pointer" },
};

function dayLabel(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y) return iso || "";
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", month: "numeric", day: "numeric" });
}

// offer = { load, driver, jobs, loading, error, busy, done, voice }
export default function LinkPrompt({ offer, onLink, onCreate, onClose }) {
  const { load, driver, jobs = [], loading, error, busy, done } = offer;
  const [status, setStatus] = useState("");
  const asked = useRef(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; stopListening(); }, []);

  const unlinked = jobs.filter((j) => !/^Load\s/.test(j.loadBoardRef || ""));
  const primary = unlinked.length === 1 ? { kind: "link", job: unlinked[0] } : jobs.length === 0 ? { kind: "create" } : null;

  useEffect(() => {
    if (!offer.voice || loading || error || done || asked.current || !primary) return;
    asked.current = true;
    (async () => {
      const who = (driver && driver.name1.replace(/\./g, "")) || "the driver";
      const q = primary.kind === "link"
        ? `Link it to ${who}'s job card, ${primary.job.origin || ""} to ${primary.job.destination || ""}? Say yes.`
        : `${who} has no job card on ${dayLabel(load.tripDate).split(",")[0]}. Create one? Say yes.`;
      const spoke = await say(q);
      if (!spoke || !canListen || !live.current) return;
      setStatus("Listening for “yes” or “no”…");
      try {
        const heard = await listenOnce();
        if (!live.current) return;
        setStatus("");
        if (isYes(heard)) primary.kind === "link" ? onLink(primary.job) : onCreate();
        else if (isNo(heard)) onClose();
        else setStatus(heard ? `Heard “${heard}” — click an option below.` : "");
      } catch { setStatus(""); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, error, done]);

  return (
    <div onClick={busy ? undefined : onClose} style={{ position: "fixed", inset: 0, background: "rgba(4,10,7,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 75, padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, background: "#0b1c14", border: "1px solid #22402f", borderRadius: 16, padding: "22px 26px", boxShadow: "0 20px 60px rgba(0,0,0,0.5)" }}>
        <div style={C.label}>DISPATCH BOARD</div>
        <div style={{ fontSize: 20, fontWeight: 900, marginTop: 4 }}>Link “{load.label}” to a job card?</div>
        <div style={{ fontSize: 13, color: "#8fae9c", marginTop: 6 }}>
          {dispatchDriverLabel(driver) || load.driver} · {dayLabel(load.tripDate)} · {load.origin} → {load.destination}
        </div>

        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
          {loading && <div style={{ color: "#8fae9c", fontSize: 13 }}>Checking the Dispatch Board…</div>}
          {error && <div style={{ color: "#ff8a80", fontSize: 13, fontWeight: 700 }}>{error}</div>}
          {done && <div style={{ color: "#7be0a8", fontSize: 14, fontWeight: 800 }}>✓ {done}</div>}
          {!loading && !error && !done && (
            <>
              {jobs.map((j) => {
                const linkedElsewhere = /^Load\s/.test(j.loadBoardRef || "") ;
                return (
                  <button key={j.spId} disabled={busy} onClick={() => onLink(j)} style={{ ...C.option, opacity: busy ? 0.5 : 1 }}>
                    <b>Link to this job card:</b> {j.origin || "?"} → {j.destination || "?"}
                    {j.loadType ? ` · ${j.loadType.replace(/_/g, " ")}` : ""}
                    {linkedElsewhere && <div style={{ fontSize: 11, color: "#f0a95a", marginTop: 4 }}>Already linked to {j.loadBoardRef} — linking replaces that.</div>}
                  </button>
                );
              })}
              <button disabled={busy} onClick={onCreate} style={{ ...C.option, opacity: busy ? 0.5 : 1 }}>
                <b>+ Create a new job card</b> for this load on {dayLabel(load.tripDate).split(",")[0]}
              </button>
            </>
          )}
        </div>
        {status && <div style={{ fontSize: 12, color: "#ff8a80", marginTop: 10, fontWeight: 700 }}>{status}</div>}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
          <button onClick={onClose} disabled={busy} style={C.btn}>{done ? "Close" : "Not now"}</button>
        </div>
      </div>
    </div>
  );
}
