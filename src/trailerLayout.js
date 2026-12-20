// Trailer stall layout + automatic placement for the load diagram.
//
// The trailer (from Manu's template, top to bottom):
//   1 | 2      pairs can be made into one BOX STALL (partition out)
//   3 | 4
//   5 | 6
//   7 | 8
//    7B        always a single stall -- never combined
//   9 | 10
//    11        always a single stall -- never combined
//
// Stall space on orders: 1.5 = one stall, 3 (or more) = a box stall (a whole pair).
//
// A saved layout is plain JSON so the Dispatch Board and the print sheet can
// show it without re-reading orders:
//   { v: 1, trailer: "standard", boxes: ["1-2"], slots: { "1": horse, "7B": horse, ... } }
//   horse = { key, name, sex, from, to, stall, orderId }
// For a box stall the horse sits in the pair's FIRST stall ("1", "3", ...).

export const TRAILERS = {
  standard: {
    name: "Standard trailer",
    rows: [
      { pair: ["1", "2"] },
      { pair: ["3", "4"] },
      { pair: ["5", "6"] },
      { pair: ["7", "8"] },
      { single: "7B" },
      { pair: ["9", "10"] },
      { single: "11" },
    ],
  },
};

export function pairsOf(trailer = "standard") {
  return TRAILERS[trailer].rows.filter((r) => r.pair).map((r) => r.pair);
}
export function pairKey(pair) {
  return `${pair[0]}-${pair[1]}`;
}
// Spots a single (1.5) horse can use, in fill order.
export function singleSpots(trailer = "standard") {
  return TRAILERS[trailer].rows.flatMap((r) => (r.pair ? r.pair : [r.single]));
}

export function emptyLayout(trailer = "standard") {
  return { v: 1, trailer, boxes: [], slots: {} };
}

export function parseLayout(text) {
  if (!text) return null;
  try {
    const j = typeof text === "string" ? JSON.parse(text) : text;
    if (j && j.v === 1 && j.slots) return { trailer: "standard", boxes: [], ...j };
  } catch {
    // ignore
  }
  return null;
}

// Horses on a load, from its orders.
export function horsesFromOrders(orders) {
  const out = [];
  orders.forEach((o) => {
    const from = o.originFarm || o.originTrack || o.origin || "";
    const to = o.destinationFarm || o.track || o.destination || "";
    const hs = o.horses && o.horses.length ? o.horses : [{ name: "", stallSpace: o.stallSpace }];
    hs.forEach((h, i) => {
      out.push({
        key: `${o.id}#${i}`,
        orderId: o.id,
        name: (h && h.name) || "",
        sex: "",
        from,
        to,
        stall: Number(h && h.stallSpace) || 1.5,
      });
    });
  });
  return out;
}

export function isBox(h) {
  return (Number(h && h.stall) || 0) >= 3;
}

// Which spots are open: a box pair occupies its first stall and blocks the second.
export function freeSpots(layout) {
  const blocked = new Set(layout.boxes.map((k) => k.split("-")[1]));
  return singleSpots(layout.trailer).filter((s) => !blocked.has(s) && !layout.slots[s]);
}

// Places horses into the layout: box-stall horses first into free pairs, then
// singles in stall order. Keeps anything already placed. Returns
// { layout, unplaced }.
export function autoPlace(layout, horses) {
  const L = { ...layout, boxes: [...layout.boxes], slots: { ...layout.slots } };
  const placedKeys = new Set(Object.values(L.slots).map((h) => h && h.key));
  const todo = horses.filter((h) => !placedKeys.has(h.key));
  const unplaced = [];
  const boxHorses = todo.filter(isBox);
  const singles = todo.filter((h) => !isBox(h));
  for (const h of boxHorses) {
    const pair = pairsOf(L.trailer).find((p) => !L.slots[p[0]] && !L.slots[p[1]] && !L.boxes.includes(pairKey(p)));
    if (pair) {
      L.boxes.push(pairKey(pair));
      L.slots[pair[0]] = h;
    } else unplaced.push(h);
  }
  for (const h of singles) {
    const spot = freeSpots(L)[0];
    if (spot) L.slots[spot] = h;
    else unplaced.push(h);
  }
  return { layout: L, unplaced };
}

// Horses on the load that aren't in a stall yet.
export function unplacedHorses(layout, horses) {
  const placed = new Set(Object.values(layout.slots).map((h) => h && h.key));
  return horses.filter((h) => !placed.has(h.key));
}

// Keep layout horses in step with the load's current orders: drop horses whose
// order left the load, refresh name/from/to/stall (keep sex typed on the diagram).
export function syncLayout(layout, horses) {
  const byKey = new Map(horses.map((h) => [h.key, h]));
  const slots = {};
  for (const [spot, h] of Object.entries(layout.slots)) {
    if (!h) continue;
    if (h.key && !byKey.has(h.key) && h.orderId) continue; // order removed from load
    const cur = byKey.get(h.key);
    slots[spot] = cur ? { ...cur, sex: h.sex || "" } : h;
  }
  const boxes = layout.boxes.filter((k) => slots[k.split("-")[0]] || true);
  return { ...layout, slots, boxes };
}

export function toggleBox(layout, pair) {
  const k = pairKey(pair);
  const L = { ...layout, boxes: [...layout.boxes], slots: { ...layout.slots } };
  if (L.boxes.includes(k)) {
    L.boxes = L.boxes.filter((x) => x !== k);
  } else {
    // second stall's horse (if any) moves out to "unplaced" -- caller re-lists it
    delete L.slots[pair[1]];
    L.boxes.push(k);
  }
  return L;
}

// Text lines for Dispatch Board / quick summaries.
export function layoutLines(layout) {
  if (!layout) return [];
  const lines = [];
  for (const r of TRAILERS[layout.trailer || "standard"].rows) {
    if (r.single) {
      const h = layout.slots[r.single];
      if (h) lines.push(`${r.single}: ${describe(h)}`);
    } else if (layout.boxes.includes(pairKey(r.pair))) {
      const h = layout.slots[r.pair[0]];
      if (h) lines.push(`${r.pair[0]}+${r.pair[1]} (box): ${describe(h)}`);
    } else {
      r.pair.forEach((s) => {
        const h = layout.slots[s];
        if (h) lines.push(`${s}: ${describe(h)}`);
      });
    }
  }
  return lines;
}
function describe(h) {
  return [h.name || "(no name)", h.sex ? `(${h.sex})` : "", h.from || h.to ? `${h.from || "?"} \u2192 ${h.to || "?"}` : ""]
    .filter(Boolean)
    .join(" ");
}

// Drop a whole order at a stall: its horses (not yet on the trailer) go into
// that stall and the next free ones after it, in stall order. Box-stall horses
// (3+) take the next free pair. Returns { layout, unplaced }.
export function placeGroupFrom(layout, startSpot, horses) {
  const L = { ...layout, boxes: [...layout.boxes], slots: { ...layout.slots } };
  const order = singleSpots(L.trailer);
  const startIdx = Math.max(0, order.indexOf(startSpot));
  const after = (spots) => spots.filter((s) => order.indexOf(s) >= startIdx).concat(spots.filter((s) => order.indexOf(s) < startIdx));
  const unplaced = [];
  for (const h of horses) {
    if (isBox(h)) {
      const pairs = pairsOf(L.trailer).filter((p) => !L.slots[p[0]] && !L.slots[p[1]] && !L.boxes.includes(pairKey(p)));
      const p = pairs.find((pp) => order.indexOf(pp[0]) >= startIdx) || pairs[0];
      if (p) {
        L.boxes.push(pairKey(p));
        L.slots[p[0]] = h;
      } else unplaced.push(h);
    } else {
      const spot = after(freeSpots(L))[0];
      if (spot) L.slots[spot] = h;
      else unplaced.push(h);
    }
  }
  return { layout: L, unplaced };
}

// Side-by-side sex check: a colt / stallion / ridgling must not ride in the
// stall next to a filly or mare (a box stall has a partition, so it's fine).
const MALE = new Set(["colt", "stallion", "ridgling"]);
const FEMALE = new Set(["filly", "mare"]);
export function sexConflicts(layout) {
  const out = [];
  for (const pair of pairsOf(layout.trailer)) {
    if (layout.boxes.includes(pairKey(pair))) continue;
    const a = layout.slots[pair[0]], b = layout.slots[pair[1]];
    if (!a || !b) continue;
    const sa = String(a.sex || "").toLowerCase(), sb = String(b.sex || "").toLowerCase();
    if ((MALE.has(sa) && FEMALE.has(sb)) || (FEMALE.has(sa) && MALE.has(sb))) {
      out.push({ pair, a, b });
    }
  }
  return out;
}

// The pair a stall belongs to (null for 7B / 11).
export function pairOfSpot(spot, trailer = "standard") {
  return pairsOf(trailer).find((p) => p.includes(spot)) || null;
}
