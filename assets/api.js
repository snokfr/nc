/*
 * nc — talks to the Cloudflare Worker, or falls back to this browser only.
 * The sync code never gets saved in plain form on the server: the Worker
 * hashes it with a secret before it touches storage.
 */
(function () {
  "use strict";

  var CFG = window.NC_CONFIG || {};
  var WORKER = String(CFG.workerUrl || "").replace(/\/+$/, "");
  var CODE_KEY = "nc.code";
  var THEME_KEY = "nc.theme";
  var INDEX_KEY = "nc.index";
  var CHAT_PREFIX = "nc.chat.";
  var DEMO = /(?:^|[?&])demo=1(?:&|$)/.test(location.search);
  var CODE_RE = /^nc(-[a-z0-9]{4}){4}$/;

  function NCError(code, message) {
    this.name = "NCError";
    this.code = code;
    this.message = message || messageFor(code);
  }
  NCError.prototype = Object.create(Error.prototype);
  NCError.prototype.constructor = NCError;

  function messageFor(code) {
    switch (code) {
      case "no-worker": return "The AI is not connected yet. Add the Worker address in assets/config.js.";
      case "no-storage": return "The Worker has no chat storage yet. Add the KV binding named CHATS.";
      case "rate": return "Too many messages in a short time. Wait a minute and try again.";
      case "quota": return "The free AI limit is full for today. Try again tomorrow.";
      case "auth": return "The Worker has no valid AI key. Check the GROQ_API_KEY secret.";
      case "origin": return "This address is not allowed to use the AI. Check the Worker settings.";
      case "offline": return "No connection to the AI. Check your network. If it is up, paste the new proxy/worker.js in Cloudflare: the page needs the x-jr-session header.";
      case "bad-code": return "That sync code does not look right. It should look like nc-xxxx-xxxx-xxxx-xxxx.";
      case "license": return "The site is locked. Enter your license key again.";
      case "license-missing": return "That key is not on the list. Check the 4 numbers.";
      case "license-paused": return "This key is paused. Ask the owner to turn it back on.";
      case "wrong-pin": return "That PIN is not right.";
      case "admin": return "The admin session ended. Log in again.";
      case "full": return "No keys are free. Delete an old key first.";
      default: return "That did not work. Try again.";
    }
  }

  /* ---------- local storage ---------- */

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (err) { return fallback; }
  }

  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (err) { return false; }
  }

  function drop(key) {
    try { localStorage.removeItem(key); } catch (err) { /* ignore */ }
  }

  var local = {
    name: "local",
    list: function () {
      var index = read(INDEX_KEY, []);
      return Promise.resolve(Array.isArray(index) ? index : []);
    },
    get: function (id) {
      return Promise.resolve(read(CHAT_PREFIX + id, null));
    },
    save: function (chat) {
      write(CHAT_PREFIX + chat.id, chat);
      var index = read(INDEX_KEY, []);
      if (!Array.isArray(index)) index = [];
      index = index.filter(function (row) { return row.id !== chat.id; });
      index.unshift({ id: chat.id, title: chat.title, updatedAt: chat.updatedAt });
      write(INDEX_KEY, index);
      return Promise.resolve();
    },
    remove: function (id) {
      drop(CHAT_PREFIX + id);
      var index = read(INDEX_KEY, []);
      write(INDEX_KEY, (Array.isArray(index) ? index : []).filter(function (row) { return row.id !== id; }));
      return Promise.resolve();
    },
    removeAll: function () {
      var index = read(INDEX_KEY, []);
      if (Array.isArray(index)) index.forEach(function (row) { drop(CHAT_PREFIX + row.id); });
      drop(INDEX_KEY);
      return Promise.resolve();
    },
    share: function () { return Promise.reject(new NCError("no-worker")); }
  };

  /* ---------- remote storage ---------- */

  function headers() {
    var out = { "content-type": "application/json", "x-nc-code": getCode() };
    var token = getSession();
    if (token) out["x-jr-session"] = token;
    return out;
  }

  /* ---------- license session ---------- */

  var SESSION_KEY = "jr.session";

  function getSession() {
    try { return localStorage.getItem(SESSION_KEY) || ""; } catch (err) { return ""; }
  }

  function setSession(token) {
    try { localStorage.setItem(SESSION_KEY, token); } catch (err) { /* ignore */ }
  }

  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (err) { /* ignore */ }
  }

  function licenseRequest(path, body) {
    if (!WORKER) return Promise.reject(new NCError("no-worker"));
    var opts = { method: body ? "POST" : "GET" };
    if (body) {
      opts.headers = { "content-type": "application/json" };
      opts.body = JSON.stringify(body);
    }
    return fetch(WORKER + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new NCError(data.error || "server", messageFor(data.error));
        return data;
      });
    }, function () { throw new NCError("offline"); });
  }

  function licenseCheck(code) {
    return licenseRequest("/api/license/check", { code: code });
  }

  function licenseUnlock(code, pin) {
    return licenseRequest("/api/license/unlock", { code: code, pin: pin });
  }

  function checkSession() {
    return licenseRequest("/api/license/session").then(function () { return true; });
  }

  function request(path, method, body) {
    var opts = { method: method || "GET", headers: headers() };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return fetch(WORKER + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new NCError(data.error || "server", messageFor(data.error));
        return data;
      });
    }, function () { throw new NCError("offline"); });
  }

  var remote = {
    name: "remote",
    list: function () {
      return request("/api/chats").then(function (data) { return data.chats || []; });
    },
    get: function (id) {
      return request("/api/chats/" + encodeURIComponent(id)).then(function (data) { return data.chat || null; });
    },
    save: function (chat) {
      return request("/api/chats/" + encodeURIComponent(chat.id), "PUT", {
        title: chat.title,
        updatedAt: chat.updatedAt,
        messages: chat.messages
      });
    },
    remove: function (id) {
      return request("/api/chats/" + encodeURIComponent(id), "DELETE");
    },
    removeAll: function () {
      return request("/api/chats", "DELETE");
    },
    share: function (id) {
      return request("/api/chats/" + encodeURIComponent(id) + "/share", "POST").then(function (data) {
        return data.shareId;
      });
    }
  };

  /* ---------- sync code ---------- */

  function makeCode() {
    var abc = "abcdefghijkmnpqrstuvwxyz23456789";
    var bytes = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    var out = "nc";
    for (var g = 0; g < 4; g += 1) {
      out += "-";
      for (var k = 0; k < 4; k += 1) out += abc[bytes[g * 4 + k] % abc.length];
    }
    return out;
  }

  function getCode() {
    var code = "";
    try { code = localStorage.getItem(CODE_KEY) || ""; } catch (err) { code = ""; }
    if (!CODE_RE.test(code)) {
      code = makeCode();
      try { localStorage.setItem(CODE_KEY, code); } catch (err) { /* ignore */ }
    }
    return code;
  }

  function setCode(value) {
    var code = String(value || "").trim().toLowerCase();
    if (!CODE_RE.test(code)) throw new NCError("bad-code");
    try { localStorage.setItem(CODE_KEY, code); } catch (err) { /* ignore */ }
    return code;
  }

  function newCode() {
    var code = makeCode();
    try { localStorage.setItem(CODE_KEY, code); } catch (err) { /* ignore */ }
    return code;
  }

  /* ---------- theme ---------- */

  function getTheme() {
    var saved = "";
    try { saved = localStorage.getItem(THEME_KEY) || ""; } catch (err) { saved = ""; }
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }

  function setTheme(theme) {
    try { localStorage.setItem(THEME_KEY, theme); } catch (err) { /* ignore */ }
  }

  /* ---------- shared chat ---------- */

  function getShared(shareId) {
    if (!WORKER) return Promise.reject(new NCError("no-worker"));
    return fetch(WORKER + "/api/share/" + encodeURIComponent(shareId)).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new NCError(data.error || "missing", "That shared chat is not there any more.");
        return data.chat;
      });
    }, function () { throw new NCError("offline"); });
  }

  /* ---------- chat ---------- */

  var DEMO_ANSWER = [
    "Here is a small Node script for that. Save it as `scan.mjs` and run `node scan.mjs ./assets`.",
    "",
    "**What it does**",
    "",
    "- reads every file in the folder",
    "- skips hidden files and `node_modules`",
    "- prints the three largest files",
    "",
    "```js",
    'import { readdir, stat } from "node:fs/promises";',
    "",
    'const dir = process.argv[2] ?? ".";',
    "const rows = [];",
    "",
    "for (const name of await readdir(dir)) {",
    '  if (name.startsWith(".") || name === "node_modules") continue;',
    "  const info = await stat(`${dir}/${name}`);",
    "  if (info.isFile()) rows.push({ name, size: info.size });",
    "}",
    "",
    "rows.sort((a, b) => b.size - a.size);",
    "console.log(rows.slice(0, 3));",
    "```",
    "",
    "The sort runs **largest first**. Want me to add a total size line too?"
  ].join("\n");

  function demoChat(messages, opts) {
    var words = DEMO_ANSWER.split(/(\s+)/);
    var full = "";
    var index = 0;
    return new Promise(function (resolve, reject) {
      var timer = setInterval(function () {
        if (opts.signal && opts.signal.aborted) {
          clearInterval(timer);
          var abort = new Error("Aborted");
          abort.name = "AbortError";
          reject(abort);
          return;
        }
        if (index >= words.length) {
          clearInterval(timer);
          resolve(full);
          return;
        }
        full += words[index];
        index += 1;
        opts.onDelta(words[index - 1], full);
      }, 22);
    });
  }

  function chat(messages, opts) {
    var options = opts || {};
    if (DEMO) return demoChat(messages, options);
    if (!WORKER) return Promise.reject(new NCError("no-worker"));

    return fetch(WORKER + "/api/chat", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ messages: messages }),
      signal: options.signal
    }).then(function (res) {
      if (!res.ok || !res.body) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          var code = data.error || (res.status === 429 ? "rate" : "server");
          throw new NCError(code, messageFor(code));
        });
      }

      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = "";
      var full = "";

      function handle(chunk) {
        chunk.split("\n").forEach(function (line) {
          if (line.indexOf("data:") !== 0) return;
          var payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") return;
          var json;
          try { json = JSON.parse(payload); } catch (err) { return; }
          if (json.error) throw new NCError(json.error, messageFor(json.error));
          var choice = json.choices && json.choices[0];
          var delta = choice && choice.delta && choice.delta.content;
          if (delta) {
            full += delta;
            options.onDelta(delta, full);
          }
        });
      }

      function pump() {
        return reader.read().then(function (step) {
          if (step.done) return full;
          buffer += decoder.decode(step.value, { stream: true });
          var cut;
          while ((cut = buffer.indexOf("\n\n")) !== -1) {
            handle(buffer.slice(0, cut));
            buffer = buffer.slice(cut + 2);
          }
          return pump();
        });
      }

      return pump();
    }, function (err) {
      if (err && err.name === "AbortError") throw err;
      throw new NCError("offline");
    });
  }

  window.NC = {
    demo: DEMO,
    hasWorker: !!WORKER,
    modelLabel: CFG.modelLabel || "groq",
    getCode: getCode,
    setCode: setCode,
    newCode: newCode,
    getSession: getSession,
    setSession: setSession,
    clearSession: clearSession,
    licenseCheck: licenseCheck,
    licenseUnlock: licenseUnlock,
    checkSession: checkSession,
    getTheme: getTheme,
    setTheme: setTheme,
    store: DEMO || !WORKER ? local : remote,
    getShared: getShared,
    chat: chat,
    NCError: NCError
  };
})();
