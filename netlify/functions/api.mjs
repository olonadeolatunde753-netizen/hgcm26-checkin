import { getStore } from "@netlify/blobs";

const STORE = "hgcm26";
const store = () => getStore({ name: STORE, consistency: "strong" });
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const gen = (g) => (/^f/i.test(String(g || "")) ? "Female" : "Male");
const slug = (s) => String(s ?? "").trim().replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "");
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });

/* ---------- roster (rooms + people) with optimistic concurrency ---------- */
async function readRoster() {
  const s = store();
  const r = await s.getWithMetadata("roster", { type: "json" });
  if (r === null) return { roster: null, etag: null };
  return { roster: r.data, etag: r.etag };
}
async function updateRoster(fn) {
  const s = store();
  for (let i = 0; i < 8; i++) {
    let { roster, etag } = await readRoster();
    if (!roster) { roster = sampleRoster(); etag = null; }
    const out = await fn(roster);
    const opts = etag ? { onlyIfMatch: etag } : { onlyIfNew: true };
    const res = await s.setJSON("roster", roster, opts);
    if (!res || res.modified !== false) return out; // older Blobs versions return nothing on success
    await new Promise((r) => setTimeout(r, 80 + Math.random() * 200));
  }
  throw new Error("Busy, please try again");
}

/* ---------- check-ins and attendance: one key each, encoded in the key name ---------- */
async function listKeys(prefix) {
  const { blobs } = await store().list({ prefix });
  return blobs.map((b) => b.key);
}
async function checkinsMap() {
  const out = {};
  for (const k of await listKeys("c/")) { const [, pid, ts] = k.split("/"); if (!out[pid] || +ts > out[pid]) out[pid] = +ts; }
  return out;
}

/* ---------- allocation (rooms only) ---------- */
function roomSort(a, b) { return natural(a.room, b.room); }
function allocate(roster, checked) {
  const rooms = roster.rooms;
  const used = new Map(rooms.map((r) => [r.id, 0]));
  const fixed = (p) => p.locked || checked[p.id];
  for (const p of roster.people) if (fixed(p) && p.room && used.has(p.room)) used.set(p.room, used.get(p.room) + 1);
  const free = roster.people.filter((p) => !fixed(p));
  for (const p of free) p.room = "";
  const ids = new Set(free.map((p) => p.id));
  const byId = new Map(roster.people.map((p) => [p.id, p]));
  const ord = (a, b) => (!!b.needs - !!a.needs) || String(a.category || "").localeCompare(String(b.category || "")) || ((+a.age || 0) - (+b.age || 0));
  const pick = (p, need, type) => {
    const list = rooms.filter((r) => r.type === type && used.get(r.id) + need <= r.beds);
    list.sort((a, b) => (p.needs ? (b.priority - a.priority) : (a.priority - b.priority)) || roomSort(a, b));
    return list[0];
  };
  const done = new Set();
  for (const p of free.filter((p) => p.spouse_id && ids.has(p.spouse_id)).sort(ord)) {
    if (done.has(p.id)) continue;
    const s = byId.get(p.spouse_id); if (!s || done.has(s.id)) continue;
    const r = pick(p.needs || s.needs ? { needs: 1 } : {}, 2, "Couple");
    if (r) { used.set(r.id, used.get(r.id) + 2); p.room = r.id; s.room = r.id; done.add(p.id); done.add(s.id); }
  }
  for (const p of free.filter((p) => !done.has(p.id)).sort(ord)) {
    const r = pick(p, 1, gen(p.gender));
    if (r) { used.set(r.id, used.get(r.id) + 1); p.room = r.id; }
  }
  const placed = free.filter((p) => p.room).length;
  return { placed, noBed: free.length - placed };
}
function roomForOne(roster, p) {
  const used = new Map(roster.rooms.map((r) => [r.id, 0]));
  for (const q of roster.people) if (q.room && used.has(q.room)) used.set(q.room, used.get(q.room) + 1);
  const list = roster.rooms.filter((r) => r.type === gen(p.gender) && used.get(r.id) < r.beds);
  list.sort((a, b) => (p.needs ? (b.priority - a.priority) : (a.priority - b.priority)) || roomSort(a, b));
  return list[0] ? list[0].id : "";
}

/* ---------- sample data ---------- */
function sampleRoster() {
  const rooms = [["C1", 2, "Couple"], ["C2", 2, "Couple"], ["C3", 2, "Couple"], ["M101", 4, "Male", 1], ["M102", 4, "Male"], ["M103", 4, "Male"], ["F201", 4, "Female", 1], ["F202", 4, "Female"], ["F203", 4, "Female"]]
    .map(([room, beds, type, pr]) => ({ id: room, room, beds, type, priority: !!pr }));
  const P = [
    ["P001", "Tunde Adeyemi", "M", 27, "SSA"], ["P002", "Chidi Okafor", "M", 31, "SSA"], ["P003", "Emeka Nwosu", "M", 24, "SSA"], ["P004", "Segun Bakare", "M", 29, "Engaged"],
    ["P005", "Ifeanyi Eze", "M", 35, "SSA"], ["P006", "Baba Olumide Ajayi", "M", 71, "Married", "", "elderly"], ["P007", "Kunle Adebayo", "M", 40, "Married", "P008"], ["P008", "Funmi Adebayo", "F", 37, "Married", "P007"],
    ["P009", "David Okon", "M", 45, "Married", "P010"], ["P010", "Grace Okon", "F", 42, "Married", "P009"], ["P011", "Bisi Oladipo", "F", 26, "SSA"], ["P012", "Kemi Afolabi", "F", 23, "SSA"],
    ["P013", "Ngozi Chukwu", "F", 30, "Engaged"], ["P014", "Amaka Obi", "F", 28, "SSA"], ["P015", "Mama Comfort Etim", "F", 68, "Married", "", "elderly"], ["P016", "Ruth Danladi", "F", 33, "SSA"],
    ["P017", "Esther Ibrahim", "F", 25, "SSA"], ["P018", "Tolu Ogunleye", "M", 22, "SSA"], ["P019", "Samuel Audu", "M", 38, "Married", "P020"], ["P020", "Deborah Audu", "F", 36, "Married", "P019"],
    ["P021", "Yemi Lawal", "F", 29, "Engaged"], ["P022", "Femi Oyelaran", "M", 26, "SSA"], ["P023", "Joy Nnadi", "F", 24, "SSA"], ["P024", "Peter Uche", "M", 52, "Married"],
  ].map(([id, name, g, age, category, spouse_id = "", needs = ""], i) => ({ id, name, phone: "0803111" + String(i + 1).padStart(4, "0"), gender: gen(g), age: String(age), category, spouse_id, needs, room: "", locked: false, walkin: false }));
  const roster = { rooms, people: P, sample: true, sampleRooms: true, samplePeople: true };
  allocate(roster, {});
  return roster;
}

/* ---------- handler ---------- */
export default async (req) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/?/, "");
  const pass = Netlify.env.get("CHECKIN_PASSCODE");
  if (route === "ping") return json({ configured: !!pass });
  if (!pass) return json({ error: "Passcode not configured" }, 503);
  if (req.headers.get("x-passcode") !== pass) return json({ error: "Wrong passcode" }, 401);

  try {
    if (req.method === "GET" && route === "state") {
      let { roster, etag } = await readRoster();
      if (!roster) { await updateRoster(() => null); ({ roster, etag } = await readRoster()); }
      const since = url.searchParams.get("etag");
      const attendance = {};
      for (const k of await listKeys("a/")) { const [, sid, pid] = k.split("/"); (attendance[sid] ||= []).push(pid); }
      return json({ etag, roster: since && since === etag ? undefined : roster, checkins: await checkinsMap(), attendance });
    }
    if (req.method !== "POST") return json({ error: "Not found" }, 404);
    const b = await req.json();
    const s = store();
    switch (b.action) {
      case "checkin": {
        for (const k of await listKeys("c/" + slug(b.pid) + "/")) await s.delete(k);
        await s.set(`c/${slug(b.pid)}/${Date.now()}`, "1");
        return json({ ok: true });
      }
      case "undo": {
        for (const k of await listKeys("c/" + slug(b.pid) + "/")) await s.delete(k);
        return json({ ok: true });
      }
      case "attend": {
        const k = `a/${slug(b.sid)}/${slug(b.pid)}`;
        if (b.on) await s.set(k, String(Date.now())); else await s.delete(k);
        return json({ ok: true });
      }
      case "move": {
        await updateRoster((r) => { const p = r.people.find((x) => x.id === b.pid); if (p) { p.room = String(b.room || ""); p.locked = true; } });
        return json({ ok: true });
      }
      case "allocate": {
        const checked = await checkinsMap();
        const res = await updateRoster((r) => allocate(r, checked));
        return json({ ok: true, ...res });
      }
      case "walkin": {
        const p = b.person || {};
        if (!String(p.name || "").trim()) return json({ error: "Name is required" }, 400);
        const id = "W" + Date.now().toString(36);
        const person = { id, name: String(p.name).trim(), phone: String(p.phone || ""), gender: gen(p.gender), age: String(p.age || ""), category: String(p.category || ""), spouse_id: "", needs: String(p.needs || ""), room: "", locked: false, walkin: true };
        await updateRoster((r) => { person.room = roomForOne(r, person); r.people.push(person); });
        await s.set(`c/${id}/${Date.now()}`, "1");
        return json({ ok: true, person });
      }
      case "import": {
        const rows = Array.isArray(b.rows) ? b.rows : [];
        const n = await updateRoster((r) => {
          if (b.kind === "rooms" && r.sampleRooms) { r.rooms = []; r.sampleRooms = false; }
          if (b.kind !== "rooms" && r.samplePeople) { r.people = []; r.samplePeople = false; }
          r.sample = !!(r.sampleRooms || r.samplePeople);
          if (b.kind === "rooms") {
            for (const x of rows) {
              const id = slug(x.room); if (!id) continue;
              const room = { id, room: String(x.room).trim(), beds: Math.max(1, parseInt(x.beds) || 1), type: /^c/i.test(x.type || "") ? "Couple" : gen(x.type), priority: /^y/i.test(String(x.priority || "")) };
              const i = r.rooms.findIndex((q) => q.id === id); if (i >= 0) r.rooms[i] = room; else r.rooms.push(room);
            }
          } else {
            for (const x of rows) {
              const id = slug(x.id || x.phone || x.name); if (!id) continue;
              const old = r.people.find((q) => q.id === id);
              const p = { id, name: String(x.name || "").trim(), phone: String(x.phone || ""), gender: gen(x.gender), age: String(x.age || ""), category: String(x.category || "").trim(), spouse_id: slug(x.spouse_id || ""), needs: String(x.needs || "").trim(), room: old?.room || "", locked: old?.locked || false, walkin: false };
              if (old) Object.assign(old, p); else r.people.push(p);
            }
          }
          return rows.length;
        });
        return json({ ok: true, imported: n });
      }
      case "wipe": {
        if (b.confirm !== "DELETE") return json({ error: "Type DELETE to confirm" }, 400);
        for (const k of [...(await listKeys("c/")), ...(await listKeys("a/"))]) await s.delete(k);
        await updateRoster((r) => { r.people = []; r.samplePeople = false; r.sample = !!r.sampleRooms; });
        return json({ ok: true });
      }
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: e.message || "Server error" }, 500);
  }
};

export const config = { path: ["/api", "/api/*"] };
