const test = require("node:test"), assert = require("node:assert");
const {cleanEmail, hotelAllows, mergeHotelEdit} = require("./hotels");
const now = {demo: "undone", file: "undone/index.html", texts: [{key: "u1", en: "Rooms", es: "Habitaciones <span class=\"x\">9</span>", ca: "Habitacions"}], images: [{id: "u1", src: "undone/img/house.webp", alt: "House"}]};
const edit = (f) => { const e = structuredClone(now); f(e); return e; };

test("a hotel reaches only its own pages", () => {
  assert.ok(hotelAllows("undone", "read", "content/demos/undone/index.json"));
  assert.ok(hotelAllows("undone", "write", "content/demos/undone/in-room.json"));
  for (const p of ["content/demos/endins/index.json", "content/pages/index.json", "content/theme.json", "content/demos/undone/../endins/index.json", "content/demos/undone-x/index.json", ""]) assert.ok(!hotelAllows("undone", "read", p), p);
  for (const a of ["list", "delete", "messages", "messageDelete", "stats", "translate", "hotelUsers", "hotelAdd", "hotelRemove", undefined]) assert.ok(!hotelAllows("undone", a, "content/demos/undone/index.json"), String(a));
  assert.ok(!hotelAllows("nope", "read", "content/demos/nope/index.json"));
});
test("words and photos change, the file name does not", () => {
  const r = mergeHotelEdit("undone", now, edit((e) => { e.texts[0].en = "Our <em>rooms</em>"; e.images[0].src = "img/uploads/a-1.jpg"; e.file = "index.html"; e.texts.push({key: "zz", en: "no"}); }));
  assert.equal(r.texts[0].en, "Our <em>rooms</em>"); assert.equal(r.images[0].src, "img/uploads/a-1.jpg"); assert.equal(r.file, "undone/index.html"); assert.equal(r.texts.length, 1);
});
test("code in a text is refused", () => {
  for (const x of ["<script>1</script>", "<img src=x onerror=1>", "<b onclick=1>a</b>", "<a href=\"javascript:1\">a</a>", "<a href=\"//evil.example\">a</a>", "a <svg/onload=1", "<<b>script>"]) assert.throws(() => mergeHotelEdit("undone", now, edit((e) => { e.texts[0].es = x; })), x);
  mergeHotelEdit("undone", now, edit((e) => { e.texts[0].es = "Cuartos <span class=\"x\">9</span> <a href=\"https://a.example\">ver</a>"; }));
});
test("photos only from the hotel or the uploads folder", () => {
  for (const x of ["https://evil.example/a.jpg", "endins/img/a.webp", "undone/img/../../a.jpg"]) assert.throws(() => mergeHotelEdit("undone", now, edit((e) => { e.images[0].src = x; })), x);
});
test("emails", () => { assert.equal(cleanEmail(" Ana@Hotel.com "), "ana@hotel.com"); for (const x of ["a/b@c.com", "a", "", null]) assert.equal(cleanEmail(x), null); });
