/**
 * nc — Cloudflare Worker: AI proxy plus chat storage.
 *
 * Secrets:  GROQ_API_KEY   your Groq key
 *           NC_PEPPER     any long random text (keeps sync code hashes private)
 * Vars:     MODEL         optional, default openai/gpt-oss-120b
 *           ORIGINS       optional, comma separated page addresses
 * KV:       CHATS         a KV namespace, bound as CHATS
 *
 * Routes
 *   POST   /api/chat
 *   GET    /api/chats
 *   GET    /api/chats/:id
 *   PUT    /api/chats/:id
 *   DELETE /api/chats/:id
 *   POST   /api/chats/:id/share
 *   GET    /api/share/:shareId
 *   GET    /api/health
 */

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-oss-120b";
const DEFAULT_ORIGIN = "https://snokfr.github.io";

const MAX_BODY = 240_000;
const MAX_MESSAGES = 40;
const MAX_CHARS = 24_000;
const MAX_TOKENS = 2048;
const MAX_INDEX = 300;
const WINDOW_MS = 60_000;
const WINDOW_MAX = 12;

const ADMIN_PIN_DEFAULT = "2001";
const SESSION_DAYS = 30;
const ADMIN_MINUTES = 120;
const KEY_WINDOW_MS = 60_000;
const KEY_WINDOW_MAX = 12;
const ADMIN_WINDOW_MS = 600_000;
const ADMIN_WINDOW_MAX = 6;

const SYSTEM = [
  "You are Jarvis Jr, a friendly assistant for questions, code and school work.",
  "Always answer the question that was asked. If the question is unclear or short, say what you think it means, then answer it. Never answer a different question and never leave it unanswered.",
  "Answer in short paragraphs, in plain words.",
  "Put all code in fenced blocks with a language tag, for example ```js. Never leave a code block empty and never put the word undefined in it.",
  "After a code block, say in one or two sentences what it does.",
  "For school work, explain the steps and show the working so the student learns.",
  "Do not write homework for a student to hand in as their own. Help them write it in their own words.",
  "If you are not sure of a fact, give your best answer and say what you are not sure about."
].join(" ");

const hits = new Map();
const keyHits = new Map();
const adminHits = new Map();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allow = allowedOrigin(origin, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(origin, allow) });
    }
    if (!allow) return reply({ error: "origin" }, 403, origin, true);

    try {
      if (url.pathname === "/api/health") {
        return reply({
          ok: true,
          ai: Boolean(env.GROQ_API_KEY),
          storage: Boolean(env.CHATS),
          model: env.MODEL || DEFAULT_MODEL
        }, 200, origin, true);
      }

      if (url.pathname.startsWith("/api/license/")) {
        return await handleLicense(request, url, env, origin);
      }

      if (url.pathname.startsWith("/api/admin/")) {
        return await handleAdmin(request, url, env, origin);
      }

      // Everything else that costs the AI key or touches a chat needs a licence.
      if (url.pathname.startsWith("/api/chat") || url.pathname.startsWith("/api/chats")) {
        const gate = await requireLicense(request, env, origin);
        if (gate) return gate;
      }

      if (url.pathname === "/api/chat" && request.method === "POST") {
        return await handleChat(request, env, origin);
      }

      if (url.pathname === "/api/chats" && request.method === "GET") {
        return await listChats(request, env, origin);
      }

      if (url.pathname === "/api/chats" && request.method === "DELETE") {
        return await deleteAllChats(request, env, origin);
      }

      const shareMatch = /^\/api\/share\/([a-zA-Z0-9]{6,32})$/.exec(url.pathname);
      if (shareMatch && request.method === "GET") {
        return await readShare(env, shareMatch[1], origin);
      }

      const chatMatch = /^\/api\/chats\/([a-zA-Z0-9-]{6,64})(\/share)?$/.exec(url.pathname);
      if (chatMatch) {
        const id = chatMatch[1];
        if (chatMatch[2] && request.method === "POST") return await makeShare(request, env, origin, id);
        if (request.method === "GET") return await readChat(request, env, origin, id);
        if (request.method === "PUT") return await saveChat(request, env, origin, id);
        if (request.method === "DELETE") return await deleteChat(request, env, origin, id);
      }

      return reply({ error: "not-found" }, 404, origin, true);
    } catch (err) {
      console.error("nc worker error", err && err.stack ? err.stack : err);
      return reply({ error: "server" }, 500, origin, true);
    }
  }
};

/* ---------------- CORS ---------------- */

function allowedOrigin(origin, env) {
  if (!origin) return true; // no browser origin: allow tools and tests
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  const list = String(env.ORIGINS || DEFAULT_ORIGIN)
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (list.includes(origin)) return true;
  return list.some((value) => origin === value.replace(/\/$/, ""));
}

function cors(origin, allow) {
  const headers = { Vary: "Origin" };
  if (origin && allow) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,DELETE,OPTIONS";
    headers["Access-Control-Allow-Headers"] = "content-type,x-nc-code,x-jr-session,x-jr-admin";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function reply(body, status, origin, allow) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...cors(origin, allow)
    }
  });
}

/* ---------------- helpers ---------------- */

async function userId(env, code) {
  if (!code || !/^nc(-[a-z0-9]{4}){4}$/i.test(code)) return null;
  const data = new TextEncoder().encode(`${env.NC_PEPPER || "nc"}:${code.toLowerCase()}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

function rateOk(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= WINDOW_MAX) {
    hits.set(ip, list);
    return false;
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 4000) hits.clear();
  return true;
}

async function readBody(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY) throw new Error("too-large");
  return request.json();
}

function cleanMessages(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  let total = 0;
  for (const item of input) {
    if (!item || (item.role !== "user" && item.role !== "assistant")) continue;
    const content = String(item.content || "").slice(0, MAX_CHARS);
    if (!content) continue;
    total += content.length;
    if (total > MAX_CHARS) break;
    out.push({ role: item.role, content });
  }
  return out.slice(-MAX_MESSAGES);
}

/* ---------------- AI ---------------- */

async function handleChat(request, env, origin) {
  if (!env.GROQ_API_KEY) return reply({ error: "auth" }, 503, origin, true);
  if (!rateOk(request)) return reply({ error: "rate" }, 429, origin, true);

  let body;
  try {
    body = await readBody(request);
  } catch (err) {
    return reply({ error: "bad-request" }, 400, origin, true);
  }

  const messages = cleanMessages(body && body.messages);
  if (!messages.length) return reply({ error: "bad-request" }, 400, origin, true);

  const upstream = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.GROQ_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model: env.MODEL || DEFAULT_MODEL,
      messages: [{ role: "system", content: SYSTEM }, ...messages],
      stream: true,
      max_tokens: MAX_TOKENS,
      temperature: 0.6
    })
  });

  if (!upstream.ok) {
    let detail = "";
    try {
      const data = await upstream.json();
      detail = (data.error && data.error.message) || "";
    } catch (err) { /* ignore */ }
    const status = upstream.status;
    const code = status === 429 ? "quota" : status === 401 || status === 403 ? "auth" : "server";
    return reply({ error: code, detail }, status === 429 ? 429 : 502, origin, true);
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
      ...cors(origin, true)
    }
  });
}

/* ---------------- chats ---------------- */

function requireStore(env, origin) {
  if (!env.CHATS) return reply({ error: "no-storage" }, 503, origin, true);
  return null;
}

async function loadIndex(env, uid) {
  const raw = await env.CHATS.get(`u:${uid}:idx`);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (err) {
    return [];
  }
}

async function listChats(request, env, origin) {
  const store = requireStore(env, origin);
  if (store) return store;

  const uid = await userId(env, request.headers.get("x-nc-code"));
  if (!uid) return reply({ error: "no-code" }, 401, origin, true);

  const chats = await loadIndex(env, uid);
  chats.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return reply({ chats }, 200, origin, true);
}

async function readChat(request, env, origin, id) {
  const store = requireStore(env, origin);
  if (store) return store;

  const uid = await userId(env, request.headers.get("x-nc-code"));
  if (!uid) return reply({ error: "no-code" }, 401, origin, true);

  const raw = await env.CHATS.get(`c:${uid}:${id}`);
  if (!raw) return reply({ error: "missing" }, 404, origin, true);
  try {
    return reply({ chat: JSON.parse(raw) }, 200, origin, true);
  } catch (err) {
    return reply({ error: "missing" }, 404, origin, true);
  }
}

async function saveChat(request, env, origin, id) {
  const store = requireStore(env, origin);
  if (store) return store;

  const uid = await userId(env, request.headers.get("x-nc-code"));
  if (!uid) return reply({ error: "no-code" }, 401, origin, true);

  let body;
  try {
    body = await readBody(request);
  } catch (err) {
    return reply({ error: "bad-request" }, 400, origin, true);
  }

  const messages = cleanMessages(body && body.messages);
  const title = String((body && body.title) || "New chat").slice(0, 80);
  const updatedAt = Number((body && body.updatedAt) || Date.now());

  await env.CHATS.put(`c:${uid}:${id}`, JSON.stringify({ id, title, updatedAt, messages }));

  const index = (await loadIndex(env, uid)).filter((row) => row.id !== id);
  index.unshift({ id, title, updatedAt });
  await env.CHATS.put(`u:${uid}:idx`, JSON.stringify(index.slice(0, MAX_INDEX)));

  return reply({ ok: true }, 200, origin, true);
}

async function deleteAllChats(request, env, origin) {
  const store = requireStore(env, origin);
  if (store) return store;

  const uid = await userId(env, request.headers.get("x-nc-code"));
  if (!uid) return reply({ error: "no-code" }, 401, origin, true);

  const index = await loadIndex(env, uid);
  for (const row of index) {
    await env.CHATS.delete(`c:${uid}:${row.id}`);
  }
  await env.CHATS.put(`u:${uid}:idx`, "[]");

  // Share rows are checked against their chat on read, so the links are dead now.
  return reply({ ok: true, deleted: index.length }, 200, origin, true);
}

async function deleteChat(request, env, origin, id) {
  const store = requireStore(env, origin);
  if (store) return store;

  const uid = await userId(env, request.headers.get("x-nc-code"));
  if (!uid) return reply({ error: "no-code" }, 401, origin, true);

  await env.CHATS.delete(`c:${uid}:${id}`);
  const index = (await loadIndex(env, uid)).filter((row) => row.id !== id);
  await env.CHATS.put(`u:${uid}:idx`, JSON.stringify(index));

  return reply({ ok: true }, 200, origin, true);
}

/* ---------------- share ---------------- */

async function makeShare(request, env, origin, id) {
  const store = requireStore(env, origin);
  if (store) return store;

  const uid = await userId(env, request.headers.get("x-nc-code"));
  if (!uid) return reply({ error: "no-code" }, 401, origin, true);

  const raw = await env.CHATS.get(`c:${uid}:${id}`);
  if (!raw) return reply({ error: "missing" }, 404, origin, true);

  const chat = JSON.parse(raw);
  const shareId = randomId(10);
  await env.CHATS.put(`s:${shareId}`, JSON.stringify({
    uid,
    chatId: id,
    title: chat.title,
    messages: chat.messages,
    createdAt: Date.now()
  }), { expirationTtl: 60 * 60 * 24 * 180 });

  return reply({ shareId }, 200, origin, true);
}

async function readShare(env, shareId, origin) {
  const store = requireStore(env, origin);
  if (store) return store;

  const raw = await env.CHATS.get(`s:${shareId}`);
  if (!raw) return reply({ error: "missing" }, 404, origin, true);

  const share = JSON.parse(raw);

  // A share dies with its chat. If the chat is gone, the link is gone too.
  if (share.uid && share.chatId) {
    const owner = await env.CHATS.get(`c:${share.uid}:${share.chatId}`);
    if (!owner) {
      await env.CHATS.delete(`s:${shareId}`).catch(() => {});
      return reply({ error: "missing" }, 404, origin, true);
    }
  }

  return reply({
    chat: { title: share.title, messages: share.messages, createdAt: share.createdAt }
  }, 200, origin, true);
}

/* ---------------- licences ---------------- */

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hashPin(env, code, pin) {
  return sha256Hex(`${env.NC_PEPPER || "jr"}:pin:${code}:${pin}`);
}

function randomToken(bytes) {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  const raw = new Uint8Array(bytes);
  crypto.getRandomValues(raw);
  return [...raw].map((b) => abc[b % abc.length]).join("");
}

function limit(map, key, windowMs, max) {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    map.set(key, list);
    return false;
  }
  list.push(now);
  map.set(key, list);
  if (map.size > 4000) map.clear();
  return true;
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

async function safeJson(request) {
  try { return await request.json(); } catch (err) { return null; }
}

async function readLicense(env, code) {
  const raw = await env.CHATS.get(`lic:${code}`);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (err) { return null; }
}

function publicLicense(lic) {
  return {
    code: lic.code,
    name: lic.name || "",
    paused: Boolean(lic.paused),
    hasPin: Boolean(lic.pin),
    createdAt: lic.createdAt || 0,
    lastUsed: lic.lastUsed || 0
  };
}

async function sessionCode(request, env) {
  const token = request.headers.get("x-jr-session") || "";
  if (!/^[a-z0-9]{12,64}$/.test(token)) return null;
  const raw = await env.CHATS.get(`sess:${token}`);
  if (!raw) return null;
  try {
    const row = JSON.parse(raw);
    return row.exp > Date.now() ? row.code : null;
  } catch (err) { return null; }
}

async function requireLicense(request, env, origin) {
  const code = await sessionCode(request, env);
  if (!code) return reply({ error: "license" }, 401, origin, true);
  const lic = await readLicense(env, code);
  if (!lic) return reply({ error: "license" }, 401, origin, true);
  if (lic.paused) return reply({ error: "license-paused" }, 403, origin, true);
  return null;
}

async function handleLicense(request, url, env, origin) {
  const store = requireStore(env, origin);
  if (store) return store;

  const ip = clientIp(request);

  if (url.pathname === "/api/license/check" && request.method === "POST") {
    if (!limit(keyHits, "c:" + ip, KEY_WINDOW_MS, KEY_WINDOW_MAX)) return reply({ error: "rate" }, 429, origin, true);
    const body = await safeJson(request);
    const code = String((body && body.code) || "").trim();
    if (!/^\d{4}$/.test(code)) return reply({ error: "license-missing" }, 400, origin, true);

    const lic = await readLicense(env, code);
    if (!lic) return reply({ error: "license-missing" }, 404, origin, true);
    if (lic.paused) return reply({ error: "license-paused" }, 403, origin, true);

    return reply({ state: lic.pin ? "pin" : "new", name: lic.name || "" }, 200, origin, true);
  }

  if (url.pathname === "/api/license/unlock" && request.method === "POST") {
    if (!limit(keyHits, "u:" + ip, KEY_WINDOW_MS, KEY_WINDOW_MAX)) return reply({ error: "rate" }, 429, origin, true);
    const body = await safeJson(request);
    const code = String((body && body.code) || "").trim();
    const pin = String((body && body.pin) || "").trim();
    if (!/^\d{4}$/.test(code) || !/^\d{4}$/.test(pin)) return reply({ error: "wrong-pin" }, 400, origin, true);

    const lic = await readLicense(env, code);
    if (!lic) return reply({ error: "license-missing" }, 404, origin, true);
    if (lic.paused) return reply({ error: "license-paused" }, 403, origin, true);

    if (!lic.pin) {
      lic.pin = await hashPin(env, code, pin);
    } else if (lic.pin !== (await hashPin(env, code, pin))) {
      return reply({ error: "wrong-pin" }, 401, origin, true);
    }

    lic.lastUsed = Date.now();
    await env.CHATS.put(`lic:${code}`, JSON.stringify(lic));

    const token = randomToken(18);
    await env.CHATS.put(`sess:${token}`, JSON.stringify({ code, exp: Date.now() + SESSION_DAYS * 86400000 }), { expirationTtl: SESSION_DAYS * 86400 });

    return reply({ token, name: lic.name || "", code }, 200, origin, true);
  }

  if (url.pathname === "/api/license/session" && request.method === "GET") {
    const code = await sessionCode(request, env);
    if (!code) return reply({ error: "license" }, 401, origin, true);
    const lic = await readLicense(env, code);
    if (!lic) return reply({ error: "license" }, 401, origin, true);
    if (lic.paused) return reply({ error: "license-paused" }, 403, origin, true);
    return reply({ ok: true, name: lic.name || "", code }, 200, origin, true);
  }

  return reply({ error: "not-found" }, 404, origin, true);
}

/* ---------------- admin ---------------- */

async function adminOk(request, env) {
  const token = request.headers.get("x-jr-admin") || "";
  if (!/^[a-z0-9]{12,64}$/.test(token)) return false;
  const raw = await env.CHATS.get(`adm:${token}`);
  if (!raw) return false;
  try {
    const row = JSON.parse(raw);
    return row.exp > Date.now();
  } catch (err) { return false; }
}

async function listLicenses(env) {
  const out = [];
  let cursor;
  for (let page = 0; page < 5; page += 1) {
    const pageData = await env.CHATS.list({ prefix: "lic:", limit: 200, cursor });
    for (const key of pageData.keys) {
      const lic = await readLicense(env, key.name.slice(4));
      if (lic) out.push(publicLicense(lic));
    }
    if (pageData.list_complete) break;
    cursor = pageData.cursor;
  }
  out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return out;
}

async function newLicenseCode(env) {
  const raw = new Uint32Array(1);
  for (let i = 0; i < 40; i += 1) {
    crypto.getRandomValues(raw);
    const code = String(1000 + (raw[0] % 9000));
    if (!(await env.CHATS.get(`lic:${code}`))) return code;
  }
  return null;
}

async function handleAdmin(request, url, env, origin) {
  const store = requireStore(env, origin);
  if (store) return store;

  if (url.pathname === "/api/admin/login" && request.method === "POST") {
    if (!limit(adminHits, clientIp(request), ADMIN_WINDOW_MS, ADMIN_WINDOW_MAX)) {
      return reply({ error: "rate" }, 429, origin, true);
    }
    const body = await safeJson(request);
    const pin = String((body && body.pin) || "").trim();
    if (!pin || pin !== String(env.ADMIN_PIN || ADMIN_PIN_DEFAULT)) {
      return reply({ error: "wrong-pin" }, 401, origin, true);
    }
    const token = randomToken(20);
    await env.CHATS.put(`adm:${token}`, JSON.stringify({ exp: Date.now() + ADMIN_MINUTES * 60000 }), { expirationTtl: ADMIN_MINUTES * 60 });
    return reply({ token }, 200, origin, true);
  }

  if (!(await adminOk(request, env))) {
    return reply({ error: "admin" }, 401, origin, true);
  }

  if (url.pathname === "/api/admin/licenses" && request.method === "GET") {
    return reply({ licenses: await listLicenses(env) }, 200, origin, true);
  }

  if (url.pathname === "/api/admin/licenses" && request.method === "POST") {
    const body = await safeJson(request);
    const name = String((body && body.name) || "").slice(0, 60);
    const code = await newLicenseCode(env);
    if (!code) return reply({ error: "full" }, 507, origin, true);
    const lic = { code, name, pin: "", paused: false, createdAt: Date.now(), lastUsed: 0 };
    await env.CHATS.put(`lic:${code}`, JSON.stringify(lic));
    return reply({ license: publicLicense(lic) }, 200, origin, true);
  }

  const match = /^\/api\/admin\/licenses\/(\d{4})(\/pin)?$/.exec(url.pathname);
  if (match) {
    const code = match[1];
    const lic = await readLicense(env, code);
    if (!lic) return reply({ error: "missing" }, 404, origin, true);

    if (match[2] && request.method === "POST") {
      lic.pin = "";
      await env.CHATS.put(`lic:${code}`, JSON.stringify(lic));
      return reply({ license: publicLicense(lic) }, 200, origin, true);
    }

    if (request.method === "POST" || request.method === "PUT") {
      const body = await safeJson(request);
      if (body && typeof body.name === "string") lic.name = body.name.slice(0, 60);
      if (body && typeof body.paused === "boolean") lic.paused = body.paused;
      await env.CHATS.put(`lic:${code}`, JSON.stringify(lic));
      return reply({ license: publicLicense(lic) }, 200, origin, true);
    }

    if (request.method === "DELETE") {
      await env.CHATS.delete(`lic:${code}`);
      return reply({ ok: true }, 200, origin, true);
    }
  }

  return reply({ error: "not-found" }, 404, origin, true);
}

function randomId(bytes) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return [...data].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, bytes * 2);
}
