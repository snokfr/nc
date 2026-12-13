/*
 * Jarvis Jr — admin page. Talks to the Worker with an admin token.
 */
(function () {
  "use strict";

  var CFG = window.NC_CONFIG || {};
  var WORKER = String(CFG.workerUrl || "").replace(/\/+$/, "");
  var TOKEN_KEY = "jr.admin";
  var THEME_KEY = "nc.theme";
  var $ = function (sel, root) { return (root || document).querySelector(sel); };

  var el = {
    loginPanel: $("#loginPanel"),
    adminPanel: $("#adminPanel"),
    loginForm: $("#loginForm"),
    adminPin: $("#adminPin"),
    loginErr: $("#loginErr"),
    logoutBtn: $("#logoutBtn"),
    themeBtn: $("#themeBtn"),
    newForm: $("#newForm"),
    newName: $("#newName"),
    madeKey: $("#madeKey"),
    list: $("#licenseList"),
    listEmpty: $("#listEmpty"),
    listErr: $("#listErr"),
    countLabel: $("#countLabel"),
    refreshBtn: $("#refreshBtn")
  };

  function getToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch (err) { return ""; }
  }

  function setToken(value) {
    try {
      if (value) sessionStorage.setItem(TOKEN_KEY, value);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch (err) { /* ignore */ }
  }

  function messageFor(code) {
    switch (code) {
      case "wrong-pin": return "That PIN is not right.";
      case "rate": return "Too many tries. Wait a few minutes.";
      case "admin": return "The admin session ended. Log in again.";
      case "missing": return "That key is not there any more.";
      case "no-storage": return "The Worker has no KV binding named CHATS.";
      case "full": return "No keys are free. Delete an old key first.";
      case "not-found": return "The Worker is old. Paste proxy/worker.js in Cloudflare and deploy.";
      case "offline": return "No connection. Check your network. If it is up, paste the new proxy/worker.js in Cloudflare.";
      default: return "That did not work.";
    }
  }

  function api(path, method, body, adminToken) {
    var headers = { "content-type": "application/json" };
    if (adminToken) headers["x-jr-admin"] = adminToken;
    return fetch(WORKER + path, {
      method: method || "GET",
      headers: headers,
      body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var error = new Error(messageFor(data.error));
          error.code = data.error;
          throw error;
        }
        return data;
      });
    }, function () {
      var error = new Error(messageFor("offline"));
      error.code = "offline";
      throw error;
    });
  }

  /* ---------- theme ---------- */

  function theme() {
    var saved = "";
    try { saved = localStorage.getItem(THEME_KEY) || ""; } catch (err) { saved = ""; }
    if (saved !== "dark" && saved !== "light") {
      saved = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    return saved;
  }

  function applyTheme(value) {
    document.documentElement.setAttribute("data-theme", value);
    el.themeBtn.textContent = value === "dark" ? "◐" : "☀";
  }

  el.themeBtn.addEventListener("click", function () {
    var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    try { localStorage.setItem(THEME_KEY, next); } catch (err) { /* ignore */ }
    applyTheme(next);
  });

  /* ---------- login ---------- */

  function openPanel() {
    el.loginPanel.hidden = true;
    el.adminPanel.hidden = false;
    el.logoutBtn.hidden = false;
    load();
  }

  function closePanel() {
    el.loginPanel.hidden = false;
    el.adminPanel.hidden = true;
    el.logoutBtn.hidden = true;
    el.list.innerHTML = "";
    el.adminPin.value = "";
    el.adminPin.focus();
  }

  el.loginForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var pin = el.adminPin.value.replace(/\D/g, "").slice(0, 4);
    el.adminPin.value = pin;
    if (pin.length !== 4) { el.loginErr.textContent = "The admin PIN is 4 numbers."; return; }
    el.loginErr.textContent = "";

    api("/api/admin/login", "POST", { pin: pin }).then(function (data) {
      setToken(data.token);
      openPanel();
    }).catch(function (err) {
      el.loginErr.textContent = err.message;
    });
  });

  el.logoutBtn.addEventListener("click", function () {
    setToken("");
    closePanel();
  });

  /* ---------- list ---------- */

  function stateOf(lic) {
    if (lic.paused) return { text: "paused", cls: "lic__state--off" };
    if (!lic.hasPin) return { text: "no PIN yet", cls: "lic__state--new" };
    return { text: "active", cls: "lic__state--on" };
  }

  function render(list) {
    el.list.innerHTML = "";
    el.listEmpty.hidden = list.length > 0;
    el.countLabel.textContent = list.length ? "(" + list.length + ")" : "";

    list.forEach(function (lic) {
      var row = document.createElement("div");
      row.className = "lic";
      row.dataset.code = lic.code;

      var state = stateOf(lic);
      row.innerHTML =
        '<span class="lic__code"></span>' +
        '<input class="lic__name" type="text" maxlength="60" aria-label="Name">' +
        '<span class="lic__state ' + state.cls + '">' + state.text + "</span>" +
        '<div class="lic__acts">' +
          '<button type="button" data-act="pause">' + (lic.paused ? "Resume" : "Pause") + "</button>" +
          '<button type="button" data-act="pin">Reset PIN</button>' +
          '<button type="button" class="danger" data-act="delete">Delete</button>' +
        "</div>";

      $(".lic__code", row).textContent = lic.code;
      var nameInput = $(".lic__name", row);
      nameInput.value = lic.name || "";
      nameInput.placeholder = "No name";

      var saveName = function () {
        var name = nameInput.value.trim();
        api("/api/admin/licenses/" + lic.code, "PUT", { name: name }, getToken()).catch(function (err) {
          el.listErr.textContent = err.message;
        });
      };
      nameInput.addEventListener("change", saveName);
      nameInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); nameInput.blur(); }
      });

      row.addEventListener("click", function (event) {
        var button = event.target.closest("button");
        if (!button) return;
        var act = button.dataset.act;

        if (act === "pause") {
          api("/api/admin/licenses/" + lic.code, "PUT", { paused: !lic.paused }, getToken())
            .then(load).catch(function (err) { el.listErr.textContent = err.message; });
          return;
        }

        if (act === "pin") {
          if (!window.confirm("Reset the PIN for key " + lic.code + "? The person picks a new PIN on the next visit.")) return;
          api("/api/admin/licenses/" + lic.code + "/pin", "POST", {}, getToken())
            .then(load).catch(function (err) { el.listErr.textContent = err.message; });
          return;
        }

        if (act === "delete") {
          if (!window.confirm("Delete key " + lic.code + "? This cannot be undone.")) return;
          api("/api/admin/licenses/" + lic.code, "DELETE", null, getToken())
            .then(load).catch(function (err) { el.listErr.textContent = err.message; });
        }
      });

      el.list.appendChild(row);
    });
  }

  function load() {
    el.listErr.textContent = "";
    return api("/api/admin/licenses", "GET", null, getToken()).then(function (data) {
      render(data.licenses || []);
    }).catch(function (err) {
      if (err.code === "admin") { setToken(""); closePanel(); return; }
      el.listErr.textContent = err.message;
    });
  }

  /* ---------- make a key ---------- */

  el.newForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var name = el.newName.value.trim();
    el.listErr.textContent = "";

    api("/api/admin/licenses", "POST", { name: name }, getToken()).then(function (data) {
      el.madeKey.hidden = false;
      el.madeKey.innerHTML = "New key: <strong></strong> for ";
      $("strong", el.madeKey).textContent = data.license.code;
      el.madeKey.appendChild(document.createTextNode(data.license.name || "no name"));
      el.newName.value = "";
      load();
    }).catch(function (err) {
      el.listErr.textContent = err.message;
    });
  });

  el.refreshBtn.addEventListener("click", load);

  /* ---------- start ---------- */

  applyTheme(theme());
  if (!WORKER) {
    el.loginErr.textContent = "No Worker address in assets/config.js.";
  } else if (getToken()) {
    openPanel();
  } else {
    el.adminPin.focus();
  }
})();
