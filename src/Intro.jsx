import React, { useEffect, useRef, useState } from "react";
import MAP from "./introMap.js";

// Opening screen: a glowing globe view of the eastern US/Canada with gold
// routes drawing out from Lexington. Plays once per browser tab session;
// tap anywhere or "Skip →" to jump straight in.
const SESSION_KEY = "sallee-load-board:intro-played";
const TOTAL_MS = 5600;

export function shouldPlayIntro() {
  try {
    return !sessionStorage.getItem(SESSION_KEY);
  } catch {
    return true;
  }
}

function markIntroPlayed() {
  try {
    sessionStorage.setItem(SESSION_KEY, "1");
  } catch {
    // private browsing etc -- worst case the intro replays, harmless
  }
}

const H = MAP.hubs;
// Label placement (map units) for each destination.
const HUBS = [
  { id: "TOR", name: "TORONTO · CAN", coord: "43.65°N 79.38°W", lx: 0, ly: -26, anchor: "middle" },
  { id: "EC", name: "EAST COAST", coord: "ATLANTIC SEABOARD", lx: 0, ly: -26, anchor: "middle" },
  { id: "HS", name: "HOT SPRINGS", coord: "34.50°N 93.06°W", lx: 0, ly: 36, anchor: "middle" },
  { id: "NOLA", name: "NEW ORLEANS", coord: "29.95°N 90.07°W", lx: 0, ly: 38, anchor: "middle" },
  { id: "OCA", name: "OCALA", coord: "29.19°N 82.14°W", lx: -20, ly: -4, anchor: "end", phone: { lx: 22, ly: -4, anchor: "start" } },
  { id: "SFL", name: "SOUTH FLORIDA", coord: "25.76°N 80.19°W", lx: -20, ly: -4, anchor: "end" },
];
const LEX = H.LEX;

// Gold arc from Lexington, bowed upward like a flight path.
function arc(to) {
  const [x1, y1] = LEX, [x2, y2] = to;
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  let nx = dy / len, ny = -dx / len;
  if (ny > 0) { nx = -nx; ny = -ny; }
  const k = 0.22 * len;
  return `M${x1} ${y1} Q${(mx + nx * k).toFixed(1)} ${(my + ny * k).toFixed(1)} ${x2} ${y2}`;
}

// The planet's limb: a big circle whose top edge curves across the frame.
const GLOBE = { cx: 640, cy: 1560, r: 1490 };

const CSS = `
.sri{position:fixed;inset:0;z-index:999;overflow:hidden;background:radial-gradient(ellipse at 70% 10%,#0a2a1c 0%,#020a06 55%);color:#eef5f0;
  font-family:"Space Grotesk",Inter,system-ui,sans-serif;cursor:pointer;transition:opacity .3s ease}
.sri-map{position:absolute;inset:0;width:100%;height:100%}
.sri-cam{transform-origin:58% 40%;animation:sri-cam ${TOTAL_MS}ms cubic-bezier(.2,.6,.2,1) forwards}
.sri-route{stroke-dasharray:900;stroke-dashoffset:900;animation:sri-draw 1.7s cubic-bezier(.6,0,.2,1) forwards}
.sri-node{transform-box:fill-box;transform-origin:center;transform:scale(0);animation:sri-pop .45s ease forwards}
.sri-ring{transform-box:fill-box;transform-origin:center;animation:sri-ring 2.4s ease-out infinite}
.sri-lbl{opacity:0;animation:sri-fade .5s ease forwards}
.sri-lights{animation:sri-twinkle 3.2s ease-in-out infinite alternate}
.sri-limb{animation:sri-limb 4s ease-in-out infinite alternate}
.sri-hud{position:absolute;width:46px;height:46px;border-color:#4fe0a0;border-style:solid;opacity:.75;pointer-events:none}
.sri-hud.tl{left:18px;top:18px;border-width:2px 0 0 2px;border-top-left-radius:8px}
.sri-hud.tr{right:18px;top:18px;border-width:2px 2px 0 0;border-top-right-radius:8px}
.sri-hud.bl{left:18px;bottom:18px;border-width:0 0 2px 2px;border-bottom-left-radius:8px}
.sri-hud.br{right:18px;bottom:18px;border-width:0 2px 2px 0;border-bottom-right-radius:8px}
.sri-copy{position:absolute;left:4.5vw;top:50%;transform:translateY(-58%);display:flex;flex-direction:column;gap:22px;max-width:min(560px,44vw)}
.sri-live{display:flex;align-items:center;gap:14px;font-family:"JetBrains Mono",ui-monospace,monospace;font-size:clamp(13px,1.35vw,20px);letter-spacing:3px;color:#7be0a8}
.sri-dot{width:12px;height:12px;border-radius:50%;background:#4fe0a0;box-shadow:0 0 12px #4fe0a0;animation:sri-blink 1.2s ease infinite}
.sri-glass{position:relative;background:linear-gradient(135deg,rgba(40,90,66,.28),rgba(6,24,16,.55));backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
  clip-path:polygon(0 0,calc(100% - 26px) 0,100% 26px,100% 100%,26px 100%,0 calc(100% - 26px))}
.sri-glass::before{content:"";position:absolute;inset:0;padding:1px;background:linear-gradient(135deg,rgba(123,224,168,.55),rgba(123,224,168,.08) 40%,rgba(240,201,90,.35));
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;
  clip-path:inherit;pointer-events:none}
.sri-hello{font-family:"Space Grotesk",Inter,sans-serif;font-weight:500;font-size:clamp(20px,2.2vw,32px);color:#eef5f0;margin-top:-6px}
.sri-titlewrap{display:flex;gap:18px;align-items:stretch}
.sri-bar{width:4px;border-radius:2px;background:linear-gradient(#f0c95a,#f0c95a33);box-shadow:0 0 12px rgba(240,201,90,.6)}
.sri-titlebox{padding:14px 26px 18px}
.sri-title{position:relative;font-weight:700;font-size:clamp(64px,9vw,140px);line-height:.92;letter-spacing:-3px;
  background:linear-gradient(100deg,#f6d77c 0%,#fff5d6 38%,#f0c95a 55%,#ffffff 85%);-webkit-background-clip:text;background-clip:text;color:transparent;
  filter:drop-shadow(0 0 18px rgba(240,201,90,.28));background-size:220% 100%;animation:sri-shine 3.2s ease 1s forwards}
.sri-sub{padding:16px 24px;font-family:Inter,system-ui,sans-serif;font-size:clamp(15px,1.6vw,22px);line-height:1.45;color:#c4d8cc}
.sri-in{opacity:0;animation:sri-in .7s ease forwards}
.sri-load{position:absolute;left:3vw;bottom:5vh;width:min(560px,40vw);padding:16px 22px 18px;display:flex;flex-direction:column;gap:12px}
.sri-loadtxt{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:13px;letter-spacing:2.5px;color:#a9c3b4}
.sri-track{height:6px;border-radius:3px;background:#0f2a1d;overflow:visible}
.sri-fill{height:6px;border-radius:3px;background:linear-gradient(90deg,#b88a1d,#f0c95a);box-shadow:0 0 14px rgba(240,201,90,.7);transform-origin:left;transform:scaleX(0);animation:sri-grow ${TOTAL_MS - 400}ms ease-in-out forwards}
.sri-skip{position:absolute;right:48px;top:34px;font:500 17px Inter,system-ui,sans-serif;color:#d6e6dc;background:rgba(6,24,16,.5);
  border:1px solid #2f7a58;border-radius:999px;padding:11px 24px;cursor:pointer;z-index:3}
@keyframes sri-cam{from{transform:scale(1.07) translateY(10px)}to{transform:scale(1) translateY(0)}}
@keyframes sri-draw{to{stroke-dashoffset:0}}
@keyframes sri-pop{to{transform:scale(1)}}
@keyframes sri-ring{0%{transform:scale(.5);opacity:.9}100%{transform:scale(3);opacity:0}}
@keyframes sri-fade{to{opacity:1}}
@keyframes sri-twinkle{from{opacity:.75}to{opacity:1}}
@keyframes sri-limb{from{opacity:.75}to{opacity:1}}
@keyframes sri-blink{0%,100%{opacity:1}50%{opacity:.35}}
@keyframes sri-in{from{opacity:0;transform:translateX(-16px)}to{opacity:1;transform:none}}
@keyframes sri-grow{to{transform:scaleX(1)}}
@keyframes sri-shine{from{background-position:100% 0}to{background-position:0 0}}
@media (max-width:760px){
  .sri-map{top:58px;height:calc(56% - 58px);-webkit-mask-image:linear-gradient(#000 85%,transparent);mask-image:linear-gradient(#000 85%,transparent)}
  .sri-copy{left:18px;right:18px;top:auto;bottom:108px;transform:none;max-width:none;gap:14px}
  .sri-title{font-size:64px;letter-spacing:-2px}
  .sri-titlebox{padding:10px 18px 14px}
  .sri-sub{padding:12px 16px;font-size:15px}
  .sri-load{left:18px;right:18px;width:auto;bottom:24px;padding:12px 16px 14px}
  .sri-skip{right:22px;top:22px;font-size:14px;padding:9px 18px}
  .sri-hud{width:30px;height:30px}
  .sri-hud.tl,.sri-hud.tr{top:10px}.sri-hud.bl,.sri-hud.br{bottom:10px}
  .sri-hud.tl,.sri-hud.bl{left:10px}.sri-hud.tr,.sri-hud.br{right:10px}
}
@media (prefers-reduced-motion:reduce){
  .sri-cam,.sri-lights,.sri-limb,.sri-dot,.sri-ring{animation:none}
  .sri-route,.sri-node,.sri-lbl,.sri-in,.sri-fill,.sri-title{animation-duration:1ms!important;animation-delay:0s!important}
  .sri-comet{display:none}
}
`;

function usePhone() {
  const get = () => typeof window !== "undefined" && window.innerWidth <= 760;
  const [p, setP] = useState(get);
  useEffect(() => {
    const on = () => setP(get());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return p;
}

export default function Intro({ onDone, greeting = "" }) {
  const firedRef = useRef(false);
  const [exiting, setExiting] = useState(false);
  const phone = usePhone();

  useEffect(() => {
    const t = setTimeout(finish, TOTAL_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function finish() {
    if (firedRef.current) return;
    firedRef.current = true;
    markIntroPlayed();
    setExiting(true);
    setTimeout(onDone, 300);
  }

  // Desktop: map fills the screen, routes on the right, text panels on the left.
  // Phone: crop to the routes so they fill the top of the screen.
  const viewBox = phone ? "262 36 680 630" : "-220 -10 1240 740";
  const fs = phone ? 20 : 15;
  const fsc = phone ? 14 : 11;

  return (
    <div className="sri" onClick={finish} style={{ opacity: exiting ? 0 : 1 }} role="presentation">
      <style>{CSS}</style>
      <svg className="sri-map" viewBox={viewBox} preserveAspectRatio={phone ? "xMidYMid meet" : "xMaxYMid slice"} role="img"
        aria-label="Map of routes from Lexington to Toronto, the East Coast, Hot Springs, New Orleans, Ocala and South Florida">
        <defs>
          <clipPath id="sri-globe"><circle cx={GLOBE.cx} cy={GLOBE.cy} r={GLOBE.r} /></clipPath>
          <radialGradient id="sri-sea" cx="45%" cy="8%" r="60%">
            <stop offset="0" stopColor="#082a1c" />
            <stop offset="1" stopColor="#020c07" />
          </radialGradient>
          <radialGradient id="sri-atmo" cx={GLOBE.cx} cy={GLOBE.cy} r={GLOBE.r + 70} gradientUnits="userSpaceOnUse">
            <stop offset={(GLOBE.r - 40) / (GLOBE.r + 70)} stopColor="#4fe0a0" stopOpacity="0" />
            <stop offset={GLOBE.r / (GLOBE.r + 70)} stopColor="#4fe0a0" stopOpacity=".35" />
            <stop offset="1" stopColor="#4fe0a0" stopOpacity="0" />
          </radialGradient>
          <filter id="sri-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <radialGradient id="sri-metro">
            <stop offset="0" stopColor="#fff1bf" stopOpacity=".95" />
            <stop offset=".25" stopColor="#ffcf5a" stopOpacity=".55" />
            <stop offset="1" stopColor="#ffcf5a" stopOpacity="0" />
          </radialGradient>
          <filter id="sri-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.2" /></filter>
          <pattern id="sri-hex" width="42" height="72.7" patternUnits="userSpaceOnUse" patternTransform="scale(1.4)">
            <path d="M21 0 L42 12.1 L42 36.4 L21 48.5 L0 36.4 L0 12.1 Z M21 48.5 L21 72.7" fill="none" stroke="#3fbf86" strokeWidth=".6" />
          </pattern>
          <linearGradient id="sri-hexfade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset=".55" stopColor="#fff" stopOpacity=".5" />
            <stop offset="1" stopColor="#fff" stopOpacity="1" />
          </linearGradient>
          <mask id="sri-hexmask"><rect x="-200" y="0" width="1400" height="720" fill="url(#sri-hexfade)" /></mask>
          {HUBS.map((h) => <path key={h.id} id={`sri-p-${h.id}`} d={arc(H[h.id])} />)}
        </defs>

        <g className="sri-cam">
          <circle cx={GLOBE.cx} cy={GLOBE.cy} r={GLOBE.r + 70} fill="url(#sri-atmo)" className="sri-limb" />
          <circle cx={GLOBE.cx} cy={GLOBE.cy} r={GLOBE.r} fill="url(#sri-sea)" />
          <g clipPath="url(#sri-globe)">
            <path d={MAP.grat} fill="none" stroke="#14402c" strokeWidth=".8" />
            <path d={MAP.land} fill="#0b3322" stroke="#3fbf86" strokeWidth="1.2" />
            <path d={MAP.states} fill="none" stroke="#1c5a3e" strokeWidth=".7" />
            <path d={MAP.borders} fill="none" stroke="#2f8a60" strokeWidth="1" />
            <g className="sri-lights">
              <path d={MAP.lightsDim} fill="#d9b24c" opacity=".18" />
              <path d={MAP.lightsBright} fill="#ffd970" opacity=".45" filter="url(#sri-soft)" />
              <path d={MAP.lightsBright} fill="#fff1bf" opacity=".55" />
              {MAP.metros.map(([x, y, w], i) => (
                <circle key={i} cx={x} cy={y} r={10 + 26 * w} fill="url(#sri-metro)" opacity={0.35 + 0.5 * w} />
              ))}
            </g>
          </g>
          <circle cx={GLOBE.cx} cy={GLOBE.cy} r={GLOBE.r} fill="none" stroke="#6ff0b4" strokeWidth="2.5" filter="url(#sri-glow)" className="sri-limb" />
          <rect x="-200" y="0" width="1400" height="720" fill="url(#sri-hex)" opacity=".16" mask="url(#sri-hexmask)" />

          <g filter="url(#sri-glow)" fill="none" stroke="#f5c84c" strokeWidth="3" strokeLinecap="round">
            {HUBS.map((h, i) => (
              <use key={h.id} href={`#sri-p-${h.id}`} className="sri-route" style={{ animationDelay: `${0.6 + i * 0.16}s` }} />
            ))}
          </g>
          <g className="sri-comet" filter="url(#sri-glow)">
            {HUBS.map((h, i) => (
              <circle key={h.id} r="4.5" fill="#fff6d6" opacity="0">
                <animate attributeName="opacity" to="1" begin={`${2.3 + i * 0.12}s`} dur="0.01s" fill="freeze" />
                <animateMotion dur={`${2.1 + (i % 3) * 0.35}s`} repeatCount="indefinite" begin={`${2.3 + i * 0.12}s`}>
                  <mpath href={`#sri-p-${h.id}`} />
                </animateMotion>
              </circle>
            ))}
          </g>

          {HUBS.map((h, i) => {
            const [x, y] = H[h.id];
            const L = phone && h.phone ? { ...h, ...h.phone } : h;
            const delay = `${1.7 + i * 0.16}s`;
            return (
              <g key={h.id}>
                <circle className="sri-ring" cx={x} cy={y} r="11" fill="none" stroke="#f5c84c" strokeWidth="1.5" style={{ animationDelay: delay }} />
                <circle cx={x} cy={y} r="19" fill="none" stroke="#2f7a58" strokeDasharray="3 4" />
                <circle className="sri-node" cx={x} cy={y} r="8" fill="#1a1402" stroke="#f5c84c" strokeWidth="3.5" filter="url(#sri-glow)" style={{ animationDelay: delay }} />
                <g className="sri-lbl" style={{ animationDelay: delay }}>
                  <text x={x + L.lx} y={y + L.ly} fill="#f2f7f3" fontFamily="JetBrains Mono, monospace" fontWeight="700" fontSize={fs} letterSpacing="1.5" textAnchor={L.anchor}
                    style={{ paintOrder: "stroke", stroke: "#020a06", strokeWidth: 4 }}>{h.name}</text>
                  <text x={x + L.lx} y={y + L.ly + fsc + 4} fill="#9fc3b0" fontFamily="JetBrains Mono, monospace" fontSize={fsc} textAnchor={L.anchor}
                    style={{ paintOrder: "stroke", stroke: "#020a06", strokeWidth: 3 }}>{h.coord}</text>
                </g>
              </g>
            );
          })}
          <circle className="sri-ring" cx={LEX[0]} cy={LEX[1]} r="14" fill="none" stroke="#fff1bf" strokeWidth="1.5" />
          <circle className="sri-node" cx={LEX[0]} cy={LEX[1]} r="9" fill="#fff6d6" stroke="#f5c84c" strokeWidth="3" filter="url(#sri-glow)" style={{ animationDelay: "0.35s" }} />
          <g className="sri-lbl" style={{ animationDelay: "0.45s" }}>
            <text x={LEX[0] - 14} y={LEX[1] - 26} fill="#f2f7f3" fontFamily="JetBrains Mono, monospace" fontWeight="700" fontSize={fs} letterSpacing="1.5" textAnchor="end"
              style={{ paintOrder: "stroke", stroke: "#020a06", strokeWidth: 4 }}>LEXINGTON</text>
            <text x={LEX[0] - 14} y={LEX[1] - 26 + fsc + 4} fill="#9fc3b0" fontFamily="JetBrains Mono, monospace" fontSize={fsc} textAnchor="end"
              style={{ paintOrder: "stroke", stroke: "#020a06", strokeWidth: 3 }}>38.04°N 84.50°W</text>
          </g>
        </g>
      </svg>

      <span className="sri-hud tl" /><span className="sri-hud tr" /><span className="sri-hud bl" /><span className="sri-hud br" />
      <button className="sri-skip" onClick={(e) => { e.stopPropagation(); finish(); }}>Skip →</button>

      <div className="sri-copy">
        <div className="sri-live sri-in" style={{ animationDelay: "0.1s" }}><span className="sri-dot" />SALLEE HORSE VANS · LIVE</div>
        {greeting && <div className="sri-hello sri-in" style={{ animationDelay: "0.2s" }}>{greeting}</div>}
        <div className="sri-titlewrap sri-in" style={{ animationDelay: "0.25s" }}>
          <div className="sri-bar" />
          <div className="sri-glass sri-titlebox"><div className="sri-title">Load<br />Board</div></div>
        </div>
        <div className="sri-glass sri-sub sri-in" style={{ animationDelay: "0.45s" }}>Every request, every lane, every stall — on one board.</div>
      </div>

      <div className="sri-glass sri-load sri-in" style={{ animationDelay: "0.6s" }} aria-hidden="true">
        <div className="sri-loadtxt">LOADING OPEN REQUESTS…</div>
        <div className="sri-track"><div className="sri-fill" /></div>
      </div>
    </div>
  );
}
