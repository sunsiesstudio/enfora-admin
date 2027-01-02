/* Access rules for hotels: what each one may read and change. No Firebase here, so it can be tested alone (npm test). */
const HOTELS = ["undone", "sol-de-mar", "endins"];

const cleanEmail = (e) => {
  const x = String(e || "").trim().toLowerCase();
  return x.length <= 200 && /^[^\s@/]+@[^\s@/]+\.[^\s@/]{2,}$/.test(x) ? x : null;
};

function hotelAllows(hotel, action, path) {
  const p = String(path || "");
  if (!HOTELS.includes(hotel)) return false;
  if (action === "read" || action === "write") return p.startsWith("content/demos/" + hotel + "/") && /^[a-z0-9-]+\.json$/.test(p.slice(("content/demos/" + hotel + "/").length));
  if (action === "upload") return /^img\/uploads\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/.test(p);
  return false;
}

// tags a text may carry; an attribute is only kept when the published text already had that exact tag
const SAFE = /^<\/?(b|strong|i|em|br|span|p|ul|ol|li)\s*\/?>$/i;
const LINK = /^<a href="(https:\/\/|mailto:|tel:|#|\/(?!\/))[^"<>]*"( target="_blank")?( rel="[a-z ]*")?>$/i;
function safeText(next, old) {
  if (typeof next !== "string" || next.length > 5000) return false;
  const rest = next.replace(/<[^<>]*>/g, (t) => SAFE.test(t) || LINK.test(t) || t.toLowerCase() === "</a>" || String(old || "").includes(t) ? "" : "<");
  return !rest.includes("<");
}

/* starts from what is published and takes only the words and photos from the edit; file names and keys never change */
function mergeHotelEdit(hotel, now, edit) {
  const out = structuredClone(now);
  const T = new Map((edit.texts || []).map((t) => [t.key, t])), I = new Map((edit.images || []).map((i) => [i.id, i]));
  for (const t of out.texts || []) {
    const e = T.get(t.key); if (!e) continue;
    for (const l of ["en", "es", "ca"]) if (e[l] !== undefined && e[l] !== t[l]) { if (!safeText(e[l], t[l])) throw new Error("text"); t[l] = e[l]; }
  }
  for (const i of out.images || []) {
    const e = I.get(i.id); if (!e) continue;
    if (e.src !== undefined && e.src !== i.src) { if (!/^img\/uploads\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/.test(e.src) && !new RegExp("^" + hotel + "/img/[a-z0-9-]+\\.(jpg|jpeg|png|webp)$").test(e.src)) throw new Error("photo"); i.src = e.src; }
    if (typeof e.alt === "string") i.alt = e.alt.slice(0, 500);
    if (typeof e.pos === "string" && /^\d{1,3}% \d{1,3}%$/.test(e.pos)) i.pos = e.pos;
  }
  if (Array.isArray(edit.hidden)) out.hidden = edit.hidden.filter((h) => typeof h === "string" && /^[\w-]{1,60}$/.test(h));
  return out;
}

module.exports = {HOTELS, cleanEmail, hotelAllows, mergeHotelEdit};
