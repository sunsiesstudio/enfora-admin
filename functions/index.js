/* Enfora Studio · admin backend
   One callable function. The admin page (admin.enforastudio.com) signs in with an email link,
   and this function reads and writes the website files in sunsiesstudio/enfora-studio
   with a GitHub token that never leaves the server. Only allowed emails can use it.
   Hotels can have their own access (Firestore, collection hotelUsers): they only reach their own pages. */
const {onCall, onRequest, HttpsError} = require("firebase-functions/v2/https");
const {initializeApp} = require("firebase-admin/app");
const {getFirestore, FieldValue} = require("firebase-admin/firestore");
const {getAuth} = require("firebase-admin/auth");
const {GoogleAuth} = require("google-auth-library");
const {HOTELS, cleanEmail, hotelAllows, mergeHotelEdit} = require("./hotels");
initializeApp();
const {defineSecret, defineString} = require("firebase-functions/params");

const GITHUB_TOKEN = defineSecret("GITHUB_TOKEN");
const SMTP_PASSWORD = defineSecret("SMTP_PASSWORD"); // password of hola@enforastudio.com (Namecheap Private Email); "none" = no email
const ALLOWED = defineString("ALLOWED_EMAILS", {default: "hola@enforastudio.com"});
const GA_PROPERTY = defineString("GA_PROPERTY", {default: ""});
const REPO = "sunsiesstudio/enfora-studio";
const BRANCH = "main";

// Only these files can be touched from the admin
const EDITABLE = [
  /^content\/pages\/[a-z0-9-]+\.json$/,
  /^content\/demos\/(undone|sol-de-mar|endins)\/[a-z0-9-]+\.json$/,
  /^content\/theme\.json$/,
  /^blog\/posts\/[a-z0-9-]+\.json$/,
  /^content\/livingbook\/book\.json$/,
  /^content\/livingbook\/drafts\/[a-z0-9-]+\.json$/,
  /^content\/livingbook\/inbox\.json$/,
  /^content\/livingbook\/sources\.json$/,
];
const UPLOAD = /^img\/uploads\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/;
const LISTABLE = ["content/pages", "blog/posts", "content/livingbook/drafts"];

async function gh(path, opts = {}) {
  const r = await fetch("https://api.github.com/repos/" + REPO + path, {
    ...opts,
    headers: {
      "Authorization": "Bearer " + GITHUB_TOKEN.value(),
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "enfora-admin",
      ...(opts.headers || {}),
    },
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) {
    if (r.status === 409 || r.status === 422) throw new HttpsError("aborted", "El archivo ha cambiado mientras editabas. Recarga y vuelve a guardar.");
    throw new HttpsError("internal", "GitHub " + r.status + ": " + (data && data.message || ""));
  }
  return data;
}
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const unb64 = (s) => Buffer.from(s, "base64").toString("utf8");

// runs as the Firebase service account: Google Analytics only accepts *.iam.gserviceaccount.com accounts as readers
exports.admin = onCall({region: "europe-west1", serviceAccount: "firebase-adminsdk-fbsvc@enfora-admin-ce4f3.iam.gserviceaccount.com", secrets: [GITHUB_TOKEN], cors: ["https://admin.enforastudio.com", /localhost/], maxInstances: 2}, async (req) => {
  const email = (req.auth && req.auth.token && req.auth.token.email || "").toLowerCase();
  const allowed = ALLOWED.value().toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  const denied = () => new HttpsError("permission-denied", "Este email no tiene acceso al admin.");
  if (!email || !req.auth.token.email_verified) throw denied();
  const {action, path, content, sha, data, message} = req.data || {};
  const users = () => getFirestore().collection("hotelUsers");

  /* ---- a hotel: reads and edits its own pages, and nothing else ---- */
  if (!allowed.includes(email)) {
    const key = cleanEmail(email), snap = key ? await users().doc(key).get() : null;
    const hotel = snap && snap.exists ? snap.data().hotel : null;
    if (!HOTELS.includes(hotel)) throw denied();
    if (action === "whoami") return {email, hotel};
    if (!hotelAllows(hotel, action, path)) throw denied();
    if (action === "write") {
      const now = await gh("/contents/" + enc(path) + "?ref=" + BRANCH);
      if (!sha || sha !== now.sha) throw new HttpsError("aborted", "El archivo ha cambiado mientras editabas. Recarga y vuelve a guardar.");
      let next; try { next = mergeHotelEdit(hotel, JSON.parse(unb64(now.content)), JSON.parse(content)); } catch (e) { throw new HttpsError("invalid-argument", "El contenido no es válido."); }
      const r = await gh("/contents/" + enc(path), {method: "PUT", body: JSON.stringify({message: "Hotel " + hotel + ": edita " + path, content: b64(JSON.stringify(next, null, 2) + "\n"), sha, branch: BRANCH,
        committer: {name: "Enfora Admin", email: "hola@enforastudio.com"}})});
      return {path, sha: r.content.sha};
    }
  } else if (action === "whoami") return {email};

  /* ---- which hotels can come in (only Enfora reaches this point with these actions) ---- */
  if (action === "hotelUsers") {
    const snap = await users().get();
    return {items: snap.docs.map((d) => ({email: d.id, hotel: d.data().hotel}))};
  }
  if (action === "hotelAdd" || action === "hotelRemove") {
    const key = cleanEmail((req.data || {}).email), hotel = (req.data || {}).hotel;
    if (!key || allowed.includes(key)) throw new HttpsError("invalid-argument", "Ese email no vale para un hotel.");
    if (action === "hotelRemove") { await users().doc(key).delete(); return {ok: true}; }
    if (!HOTELS.includes(hotel)) throw new HttpsError("invalid-argument", "Elige un hotel.");
    // the account has to exist so the hotel can set its password from the sign-in screen
    try { await getAuth().createUser({email: key}); } catch (e) { if (e.code !== "auth/email-already-exists") throw new HttpsError("internal", "No se ha podido crear el acceso."); }
    await users().doc(key).set({hotel, createdAt: FieldValue.serverTimestamp()});
    return {ok: true};
  }

  if (action === "list") {
    if (!LISTABLE.includes(path)) throw new HttpsError("invalid-argument", "Carpeta no permitida.");
    const items = await gh("/contents/" + enc(path) + "?ref=" + BRANCH);
    const files = items.filter((i) => i.type === "file" && i.name.endsWith(".json"));
    // read them all so the list can show titles and dates
    const out = await Promise.all(files.map(async (f) => {
      const d = await gh("/contents/" + enc(f.path) + "?ref=" + BRANCH);
      let json = null; try { json = JSON.parse(unb64(d.content)); } catch (e) { /* keep null */ }
      return {path: f.path, sha: d.sha, json};
    }));
    return {files: out};
  }

  if (action === "read") {
    if (!EDITABLE.some((rx) => rx.test(path || ""))) throw new HttpsError("invalid-argument", "Archivo no permitido.");
    const d = await gh("/contents/" + enc(path) + "?ref=" + BRANCH);
    return {path, sha: d.sha, text: unb64(d.content)};
  }

  if (action === "write") {
    if (!EDITABLE.some((rx) => rx.test(path || ""))) throw new HttpsError("invalid-argument", "Archivo no permitido.");
    let json; try { json = JSON.parse(content); } catch (e) { throw new HttpsError("invalid-argument", "El contenido no es válido."); }
    const body = {message: message || ("Admin: edita " + path), content: b64(JSON.stringify(json, null, 2) + "\n"), branch: BRANCH,
      committer: {name: "Enfora Admin", email: "hola@enforastudio.com"}};
    if (sha) body.sha = sha;
    const r = await gh("/contents/" + enc(path), {method: "PUT", body: JSON.stringify(body)});
    return {path, sha: r.content.sha};
  }

  if (action === "delete") {
    if (!/^blog\/posts\/[a-z0-9-]+\.json$/.test(path || "")) throw new HttpsError("invalid-argument", "Solo se pueden borrar artículos.");
    await gh("/contents/" + enc(path), {method: "DELETE", body: JSON.stringify({message: "Admin: borra " + path, sha, branch: BRANCH,
      committer: {name: "Enfora Admin", email: "hola@enforastudio.com"}})});
    return {ok: true};
  }

  if (action === "upload") {
    if (!UPLOAD.test(path || "")) throw new HttpsError("invalid-argument", "Nombre de foto no válido.");
    if (!data || data.length > 9_000_000) throw new HttpsError("invalid-argument", "La foto es demasiado grande.");
    await gh("/contents/" + enc(path), {method: "PUT", body: JSON.stringify({message: "Admin: sube " + path, content: data, branch: BRANCH,
      committer: {name: "Enfora Admin", email: "hola@enforastudio.com"}})});
    return {path};
  }

  /* ---- messages from the website forms (stored in Firestore by the contact function) ---- */
  if (action === "messages") {
    const snap = await getFirestore().collection("messages").orderBy("createdAt", "desc").limit(200).get();
    return {items: snap.docs.map((d) => { const x = d.data(); return {id: d.id, ...x, createdAt: x.createdAt ? x.createdAt.toDate().toISOString() : null}; })};
  }
  if (action === "messageRead" || action === "messageDelete") {
    const id = String((req.data || {}).id || ""); if (!/^[A-Za-z0-9]{10,40}$/.test(id)) throw new HttpsError("invalid-argument", "Mensaje no válido.");
    const ref = getFirestore().collection("messages").doc(id);
    if (action === "messageDelete") await ref.delete(); else await ref.update({read: (req.data || {}).read !== false});
    return {ok: true};
  }

  /* ---- automatic translation (Google Cloud Translation) for articles ---- */
  if (action === "translate") {
    const d = req.data || {}; const to = String(d.to || ""), from = String(d.from || "es");
    const q = Array.isArray(d.texts) ? d.texts.map((t) => String(t || "")) : [];
    if (!["en", "es", "ca"].includes(to) || !["en", "es", "ca"].includes(from) || !q.length || q.join("").length > 60000) throw new HttpsError("invalid-argument", "Nada que traducir.");
    const auth = new GoogleAuth({scopes: ["https://www.googleapis.com/auth/cloud-translation"]});
    const token = await auth.getAccessToken();
    const r = await fetch("https://translation.googleapis.com/language/translate/v2", {method: "POST",
      headers: {"Authorization": "Bearer " + token, "Content-Type": "application/json", "x-goog-user-project": "enfora-admin-ce4f3"},
      body: JSON.stringify({q: q.map((t) => t || " "), source: from, target: to, format: "html"})});
    const j = await r.json();
    if (!r.ok) throw new HttpsError("failed-precondition", "Traducción: " + (j.error && j.error.message || r.status));
    return {texts: j.data.translations.map((t, i) => q[i] ? t.translatedText : "")};
  }

  /* ---- statistics from Google Analytics 4 ---- */
  if (action === "stats") {
    const prop = GA_PROPERTY.value().trim().replace(/^none$/, "");
    if (!/^\d+$/.test(prop)) throw new HttpsError("failed-precondition", "Falta conectar Google Analytics.");
    const days = Math.min(365, Math.max(1, +((req.data || {}).days) || 28));
    const auth = new GoogleAuth({scopes: ["https://www.googleapis.com/auth/analytics.readonly"]});
    const token = await auth.getAccessToken();
    const run = async (body) => {
      const r = await fetch("https://analyticsdata.googleapis.com/v1beta/properties/" + prop + ":runReport", {method: "POST",
        headers: {"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        body: JSON.stringify({dateRanges: [{startDate: days + "daysAgo", endDate: "today"}], ...body})});
      const j = await r.json();
      if (!r.ok) throw new HttpsError("failed-precondition", "Google Analytics: " + (j.error && j.error.message || r.status));
      return (j.rows || []).map((row) => [...(row.dimensionValues || []).map((v) => v.value), ...(row.metricValues || []).map((v) => +v.value)]);
    };
    const [tot, byDay, pages, sources, countries, devices] = await Promise.all([
      run({metrics: [{name: "activeUsers"}, {name: "sessions"}, {name: "screenPageViews"}, {name: "averageSessionDuration"}]}),
      run({dimensions: [{name: "date"}], metrics: [{name: "activeUsers"}], orderBys: [{dimension: {dimensionName: "date"}}]}),
      run({dimensions: [{name: "pagePath"}], metrics: [{name: "screenPageViews"}], limit: 10, orderBys: [{metric: {metricName: "screenPageViews"}, desc: true}]}),
      run({dimensions: [{name: "sessionDefaultChannelGroup"}], metrics: [{name: "sessions"}], limit: 8, orderBys: [{metric: {metricName: "sessions"}, desc: true}]}),
      run({dimensions: [{name: "country"}], metrics: [{name: "activeUsers"}], limit: 8, orderBys: [{metric: {metricName: "activeUsers"}, desc: true}]}),
      run({dimensions: [{name: "deviceCategory"}], metrics: [{name: "activeUsers"}], orderBys: [{metric: {metricName: "activeUsers"}, desc: true}]}),
    ]);
    const t = tot[0] || [0, 0, 0, 0];
    return {days, users: t[0], sessions: t[1], views: t[2], avgSeconds: Math.round(t[3]), byDay, pages, sources, countries, devices};
  }

  throw new HttpsError("invalid-argument", "Acción desconocida.");
});

/* Public endpoint for the website forms: enforastudio.com POSTs here, the message is kept in Firestore
   and shows up in the admin under Mensajes. */
const clip = (v, n) => String(v == null ? "" : v).replace(/\u0000/g, "").trim().slice(0, n);
exports.contact = onRequest({region: "europe-west1", secrets: [SMTP_PASSWORD], cors: ["https://enforastudio.com", "https://www.enforastudio.com", "https://sunsiesstudio.github.io", /localhost/], maxInstances: 3}, async (req, res) => {
  if (req.method !== "POST") { res.status(405).json({ok: false}); return; }
  const b = req.body || {};
  if (b._gotcha) { res.json({ok: true}); return; } // bots fill the hidden field
  const email = clip(b.email, 200).toLowerCase(), name = clip(b.name, 200);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { res.status(400).json({ok: false, error: "Faltan el nombre o el email."}); return; }
  const doc = {name, email, place: clip(b.place, 300), website: clip(b.website, 300), help: clip(b.help, 500), message: clip(b.message, 5000),
    language: clip(b.language, 10), page: clip(b.page, 300), read: false, createdAt: FieldValue.serverTimestamp()};
  await getFirestore().collection("messages").add(doc);
  // also send it to hola@enforastudio.com; if email fails the message is still safe in the admin
  const pass = (SMTP_PASSWORD.value() || "").trim();
  if (pass && pass !== "none") {
    try {
      const nodemailer = require("nodemailer");
      const tx = nodemailer.createTransport({host: "mail.privateemail.com", port: 465, secure: true, auth: {user: "hola@enforastudio.com", pass}});
      const line = (k, v) => v ? `${k}: ${v}\n` : "";
      await tx.sendMail({from: '"Web de Enfora" <hola@enforastudio.com>', to: "hola@enforastudio.com", replyTo: `"${name.replace(/"/g, "")}" <${email}>`,
        subject: "Nuevo mensaje de " + name + (doc.place ? " · " + doc.place : ""),
        text: (doc.message || "(sin mensaje)") + "\n\n— \n" + line("Nombre", name) + line("Email", email) + line("Alojamiento", doc.place) + line("Web", doc.website) +
          line("Le interesa", doc.help) + line("Idioma", doc.language) + line("Página", doc.page) + "\nResponde a este correo para contestarle directamente. También lo tienes en admin.enforastudio.com → Mensajes."});
    } catch (e) { console.error("email failed", e && e.message); }
  }
  res.json({ok: true});
});
