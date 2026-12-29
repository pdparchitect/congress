"use strict";
// Everything that comes from outside: which Congress it is, its programme, its live halls and its recordings.
// Nothing here is tied to one year. The feeds say which Congress is on; the year is in their addresses.
const $ = (s, r = document) => r.querySelector(s), N = window.noodle && noodle.storage ? noodle : null;
const el = (t, p = {}, ...c) => { const e = Object.assign(document.createElement(t), p); e.append(...c.flat().filter((x) => x != null && x !== false)); return e; };
const store = {
  async get(k, d) { try { const v = N ? await N.storage.get(k) : JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { return N ? N.storage.set(k, v) : localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const MIN = 6e4, HOUR = 36e5, DAY = 864e5, API = "https://api.media.ccc.de/public/", now = () => Date.now();
async function json(u, cache = "no-cache", ms = 30000) { const r = await fetch(u, { cache, signal: AbortSignal.timeout(ms) }); if (!r.ok) { const e = Error("HTTP " + r.status); e.status = r.status; throw e; } return r.json(); }
// what is already here at once, and the fresh copy when it comes
async function kept(u) { try { const r = await fetch(u, { cache: "only-if-cached", mode: "same-origin" }); return r.ok ? await r.json() : null; } catch { return null; } }

const F = {                                   // the Congress in hand
  year: 0, title: "", acr: "", start: 0, end: 0, tz: "Europe/Berlin", items: [], by: new Map(), days: [], tracks: {}, rooms: [],   // halls: everything sent out live
  recs: [], rec: new Map(), halls: [], liveName: "", streaming: false, plan: 0, confs: [], error: ""
};
const LANG = { deu: "German", eng: "English", fra: "French", spa: "Spanish", ukr: "Ukrainian", rus: "Russian", pol: "Polish", ita: "Italian", nld: "Dutch", por: "Portuguese", gsw: "Swiss German", de: "German", en: "English", fr: "French", es: "Spanish", uk: "Ukrainian", ru: "Russian", it: "Italian", nl: "Dutch", pl: "Polish", pt: "Portuguese", ja: "Japanese", ko: "Korean", eo: "Esperanto", sl: "Slovenian" };
const langs = (l) => String(l || "").split(/,\s*/).filter(Boolean).map((x) => LANG[x] || LANG[x.split("-")[0]] || x).filter((x, i, a) => a.indexOf(x) === i);
const plainText = (s) => String(s || "").replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1").replace(/<[^>]+>/g, "").replace(/\r/g, "").trim();

// ---------- live ----------
function readStreams(list) {
  const on = (Array.isArray(list) ? list : []).filter((c) => (c.groups || []).length), c = on.find((x) => /^\d+c3$/i.test(x.slug)) || on.find((x) => x.isCurrentlyStreaming) || null;
  F.congressLive = !!c && /^\d+c3$/i.test(c.slug); F.streaming = !!c; F.liveName = c ? c.conference : "";
  if (F.congressLive) { F.liveYear = new Date(c.startsAt).getFullYear(); F.liveStart = Date.parse(c.startsAt); F.liveEnd = Date.parse(c.endsAt); }
  F.halls = c ? c.groups.flatMap((g) => g.rooms.map((r) => {
    const hls = (t) => (r.streams || []).filter((s) => s.type === t && s.urls && s.urls.hls).sort((a, b) => (a.isTranslated - b.isTranslated) || ((b.videoSize || [0])[0] - (a.videoSize || [0])[0])), v = hls("video")[0] || hls("hls")[0] || hls("audio")[0];
    const talk = (t) => t && { g: t.guid || "", t: t.title || "", p: t.speaker ? t.speaker.split(/,\s*/) : [], s: t.start * 1000, e: t.end * 1000, gap: t.special === "gap" || !t.title, out: !!t.optout, track: t.track || "", url: t.url || "" };
    return { id: r.slug, guid: r.guid, name: r.display || r.schedulename || r.slug, plan: r.schedulename, stream: r.stream, group: g.group, url: v && v.urls.hls.url, audio: !!v && v.type === "audio", poster: r.poster, thumb: r.thumb, link: r.link, cur: talk(r.talks && r.talks.current), next: talk(r.talks && r.talks.next) };
  })).filter((h) => h.url) : [];
}
async function loadStreams() { readStreams(await json("https://streaming.media.ccc.de/streams/v2.json", "no-store", 15000)); F.seen = now(); }

// ---------- which Congress ----------
const planURL = (y) => `https://api.events.ccc.de/congress/${y}/schedule.json`;
function readConfs(j) {
  F.confs = j.conferences.map((c) => ({ acr: c.acronym, title: c.title, y: +(/^congress\/(\d{4})$/.exec(c.slug) || [])[1], last: Date.parse(c.event_last_released_at) || 0 })).filter((c) => c.y).sort((a, b) => b.y - a.y);
}
async function loadConfs() { const u = API + "conferences"; const had = await kept(u); if (had) readConfs(had); const fresh = json(u).then(readConfs); if (had) fresh.catch(() => {}); else await fresh; return fresh; }

function readPlan(j, y) {
  const c = j.schedule.conference; F.year = y; F.acr = c.acronym; F.title = c.title; F.start = Date.parse(c.start); F.end = Date.parse(c.end); F.tz = c.time_zone_name || "Europe/Berlin";
  F.tracks = Object.fromEntries((c.tracks || []).map((t) => [t.name, t.color])); F.rooms = c.rooms || []; F.days = c.days.map((d) => ({ i: d.index, s: Date.parse(d.day_start), e: Date.parse(d.day_end), date: d.date }));
  F.items = c.days.flatMap((d, k) => Object.entries(d.rooms).flatMap(([room, l]) => l.map((x) => { const s = Date.parse(x.date), [h, m] = String(x.duration || "0:30").split(":").map(Number);
    return { g: x.guid, t: x.title || "", sub: x.subtitle || "", s, e: s + (h * 60 + m) * MIN, day: k, room, lang: x.language || "", track: x.track || "", type: x.type || "", p: (x.persons || []).map((q) => q.public_name || q.name).filter(Boolean), bio: x.persons || [], d: [x.abstract, x.description].map(plainText).filter(Boolean).join("\n\n"), url: x.url, links: (x.links || []).filter((q) => /^https?:/.test(q.url)), voices: x.interpretations || [], norec: x.do_not_record === true, nolive: x.do_not_stream === true }; }))).sort((a, b) => a.s - b.s || a.room.localeCompare(b.room));
  F.by = new Map(F.items.map((x) => [x.g, x])); F.plan = now(); tieHalls();
}
// a programme room and a live hall are the same thing under one guid; then by name, then by a talk both of them list
const low = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
function tieHalls() {
  F.recRooms = new Set(F.recs.map((r) => F.by.get(r.g)?.room).filter(Boolean));
  const byG = new Map(F.halls.map((h) => [h.guid, h])), roomG = new Map(F.rooms.map((r) => [r.name, r]));
  F.hallOf = (room) => { const r = roomG.get(room); if (r && byG.has(r.guid)) return byG.get(r.guid); const n = low(room); return F.halls.find((h) => (r && r.stream_id && r.stream_id === h.stream) || low(h.name) === n || low(h.plan) === n) || F.halls.find((h) => [h.cur, h.next].some((t) => t && t.g && F.by.get(t.g)?.room === room)); };
  const names = [...new Set(F.items.map((x) => x.room))], main = names.filter((n) => { const r = roomG.get(n); return (r && r.stream_id) || F.hallOf(n) || F.recRooms.has(n); }); F.main = new Set(main);
  F.order = Object.fromEntries(names.map((n) => { const h = F.hallOf(n), i = h ? F.halls.indexOf(h) : F.rooms.findIndex((r) => r.name === n); return [n, h ? i : 100 + (i < 0 ? 900 : i)]; }));
}
const readRecs = (j) => { F.recs = j.events.map((e) => rec(e, j)); F.rec = new Map(F.recs.map((r) => [r.g, r])); F.recConf = j.acronym; F.recTitle = j.title; if (F.items.length) tieHalls(); };
const rec = (e, c) => ({ g: e.guid, t: e.title, sub: e.subtitle || "", p: e.persons || [], d: plainText(e.description), len: e.length || 0, date: Date.parse(e.date) || 0, out: Date.parse(e.updated_at) || 0, rel: Date.parse(e.release_date) || 0, views: e.view_count || 0, lang: e.original_language || "", thumb: e.thumb_url, poster: e.poster_url, vtt: e.thumbnails_url, page: e.frontend_link, link: e.link, tags: e.tags || [], conf: (c && c.title) || e.conference_title || "" });

// Congress is in the last days of December. From autumn on, look for this year's programme; before that, the last one is the one.
async function pickYear() {
  const d = new Date(now()), y = d.getFullYear(), newest = F.confs[0]?.y || 0; if (F.congressLive) return F.liveYear;
  if (d.getMonth() >= 8) { try { const r = await kept(planURL(y)); if (r) return y; const q = await fetch(planURL(y), { cache: "no-cache", signal: AbortSignal.timeout(40000) }); if (q.ok) return y; } catch {} }
  return newest || y;
}
async function loadPlan(y) {
  const u = planURL(y), had = await kept(u); if (had) try { readPlan(had, y); } catch {}
  const fresh = json(u, "no-cache", 60000).then((j) => readPlan(j, y)).catch((e) => { if (e.status === 404 && !had) { F.items = []; F.days = []; F.by = new Map(); F.noPlan = true; F.year = F.year || y; } else if (!had) F.error = "The programme isn't answering."; });
  if (!had) await fresh; return fresh;
}
const confURL = (acr) => `${API}conferences/${encodeURIComponent(acr)}`;
async function loadRecs() {                       // this Congress if it has recordings yet, otherwise the last one that has
  const c = F.confs.find((x) => x.y === F.year) || F.confs[0]; if (!c) return; const had = await kept(confURL(c.acr)); if (had && had.events.length) readRecs(had);
  const older = F.confs.find((x) => x.y < c.y), fresh = json(confURL(c.acr), "no-cache", 60000).then(async (j) => readRecs(j.events.length || !older ? j : await json(confURL(older.acr), "default", 60000))); if (had) fresh.catch(() => {}); else await fresh; return fresh;
}
const years = new Map();
async function yearTalks(c) { if (c.acr === F.recConf) return F.recs; if (years.has(c.acr)) return years.get(c.acr); const old = now() - (await store.get("got-" + c.acr, 0)) < 14 * DAY, j = await json(confURL(c.acr), old ? "force-cache" : "no-cache", 60000); if (!old) store.set("got-" + c.acr, now()); const l = j.events.map((e) => rec(e, j)); years.set(c.acr, l); return l; }
async function search(q) { const j = await json(`${API}events/search?q=${encodeURIComponent(q)}`, "no-store", 25000); return j.events.map((e) => rec(e)); }

// ---------- one talk's files ----------
async function files(r) {
  const j = await json(`${API}events/${encodeURIComponent(r.g)}`, now() - r.date > 60 * DAY ? "force-cache" : "no-cache", 25000), l = j.recordings || [], can = (m) => !!document.createElement("video").canPlayType(m.split(";")[0] === "video/mp4" ? "video/mp4" : m);
  const vids = l.filter((x) => /^video\//.test(x.mime_type) && can(x.mime_type) && !/slides/i.test(x.folder)).map((x) => ({ url: x.recording_url, l: String(x.language || "").split("-").filter(Boolean), h: x.height || 0, hd: !!x.high_quality, mp4: x.mime_type === "video/mp4", mb: x.size || 0 }));
  const auds = l.filter((x) => x.mime_type === "audio/mpeg").map((x) => ({ url: x.recording_url, l: [x.language], h: 0, audio: true }));
  const subs = l.filter((x) => /vtt|subrip/i.test(x.mime_type) && !/todo|incomplete/i.test(x.state || "")).map((x) => ({ url: x.recording_url, l: x.language, srt: /subrip/i.test(x.mime_type) }));
  const slides = l.filter((x) => /pdf/i.test(x.mime_type)).map((x) => x.recording_url); if (j.persons) r.p = j.persons; return { vids, auds, subs, slides };
}
// pictures: fetched once and kept by Applet's cache, six at a time, only when they are about to be seen
const pics = new Map(), queue = []; let fetching = 0;
function pump() { while (fetching < 6 && queue.length) { const j = queue.shift(); if (!j.im.isConnected) continue; fetching++; (pics.get(j.u) || (() => { const p = fetch(j.u, { cache: "force-cache", signal: AbortSignal.timeout(30000) }).then((r) => { if (!r.ok) throw 0; return r.blob(); }).then((b) => URL.createObjectURL(b)); pics.set(j.u, p); p.catch(() => pics.delete(j.u)); return p; })()).then((s) => { j.im.src = s; j.im.onload = () => j.im.classList.add("in"); }).catch(() => {}).finally(() => { fetching--; pump(); }); } }
const pending = new Set(); let lookT = 0;
function look() { lookT = 0; for (const im of pending) { if (!im.isConnected) { if (im._seen) pending.delete(im); continue; } im._seen = 1; const r = im.parentNode.getBoundingClientRect(); if (r.width && r.bottom > -400 && r.top < innerHeight + 400 && r.right > -300 && r.left < innerWidth + 500) { pending.delete(im); queue.push({ im, u: im._u }); } } pump(); }
const soon = () => { lookT = lookT || setTimeout(look, 90); }; addEventListener("scroll", soon, { capture: true, passive: true }); addEventListener("resize", soon);
const pic = (u, c = "") => { const im = el("img", { alt: "", className: c, draggable: false }); if (u) { im._u = u; pending.add(im); soon(); } return im; };
