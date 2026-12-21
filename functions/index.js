/* Enfora Studio · admin backend
   One callable function. The admin page (admin.enforastudio.com) signs in with an email link,
   and this function reads and writes the website files in sunsiesstudio/enfora-studio
   with a GitHub token that never leaves the server. Only allowed emails can use it. */
const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {defineSecret, defineString} = require("firebase-functions/params");

const GITHUB_TOKEN = defineSecret("GITHUB_TOKEN");
const ALLOWED = defineString("ALLOWED_EMAILS", {default: "hola@enforastudio.com"});
const REPO = "sunsiesstudio/enfora-studio";
const BRANCH = "main";

// Only these files can be touched from the admin
const EDITABLE = [
  /^content\/pages\/[a-z0-9-]+\.json$/,
  /^content\/theme\.json$/,
  /^blog\/posts\/[a-z0-9-]+\.json$/,
];
const UPLOAD = /^img\/uploads\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/;
const LISTABLE = ["content/pages", "blog/posts"];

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

exports.admin = onCall({region: "europe-west1", secrets: [GITHUB_TOKEN], cors: ["https://admin.enforastudio.com", /localhost/], maxInstances: 2}, async (req) => {
  const email = (req.auth && req.auth.token && req.auth.token.email || "").toLowerCase();
  const allowed = ALLOWED.value().toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!email || !req.auth.token.email_verified || !allowed.includes(email)) {
    throw new HttpsError("permission-denied", "Este email no tiene acceso al admin.");
  }
  const {action, path, content, sha, data, message} = req.data || {};

  if (action === "whoami") return {email};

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

  throw new HttpsError("invalid-argument", "Acción desconocida.");
});
