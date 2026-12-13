/*
 * nc — the page.
 */
(function () {
  "use strict";

  var NC = window.NC;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var el = {
    app: $(".app"),
    gate: $("#gate"),
    gateCard: $("#gateCard"),
    keyStep: $("#keyStep"),
    pinStep: $("#pinStep"),
    keyInput: $("#keyInput"),
    pinInput: $("#pinInput"),
    pinInput2: $("#pinInput2"),
    keyGo: $("#keyGo"),
    pinGo: $("#pinGo"),
    gateErr: $("#gateErr"),
    gateTitle: $("#gateTitle"),
    gateSub: $("#gateSub"),
    gateTimer: $("#gateTimer"),
    sidebar: $("#sidebar"),
    closeSidebar: $("#closeSidebar"),
    openSidebar: $("#openSidebar"),
    backdrop: $("#backdrop"),
    newChatBtn: $("#newChatBtn"),
    chatList: $("#chatList"),
    chatListEmpty: $("#chatListEmpty"),
    chatTitle: $("#chatTitle"),
    modelTag: $("#modelTag"),
    shareBtn: $("#shareBtn"),
    themeBtn: $("#themeBtn"),
    thread: $("#thread"),
    empty: $("#empty"),
    prompts: $("#prompts"),
    messages: $("#messages"),
    composer: $("#composer"),
    input: $("#input"),
    sendBtn: $("#sendBtn"),
    stopBtn: $("#stopBtn"),
    notice: $("#notice"),
    storageBadge: $("#storageBadge"),
    syncBtn: $("#syncBtn"),
    syncDialog: $("#syncDialog"),
    syncCodeText: $("#syncCodeText"),
    copyCodeBtn: $("#copyCodeBtn"),
    syncInput: $("#syncInput"),
    useCodeBtn: $("#useCodeBtn"),
    newCodeBtn: $("#newCodeBtn"),
    storageNote: $("#storageNote"),
    shareDialog: $("#shareDialog"),
    shareLinkText: $("#shareLinkText"),
    copyShareBtn: $("#copyShareBtn"),
    openShareBtn: $("#openShareBtn"),
    shareLead: $("#shareLead"),
    toast: $("#toast"),
    status: $("#status"),
    composerHint: $("#composerHint"),
    jump: $("#jumpBtn"),
    sharedBar: $("#sharedBar"),
    sharedNewBtn: $("#sharedNewBtn"),
    searchInput: $("#searchInput"),
    searchClear: $("#searchClear"),
    deleteAllBtn: $("#deleteAllBtn"),
    confirmDialog: $("#confirmDialog"),
    confirmText: $("#confirmText"),
    confirmYes: $("#confirmYes"),
    confirmNo: $("#confirmNo")
  };

  var state = {
    code: NC.getCode(),
    chats: [],
    chat: null,
    busy: false,
    ctrl: null,
    mode: "chat",
    turn: 0,
    query: ""
  };

  var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;

  /* ---------------- helpers ---------------- */

  function uid() {
    var bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return "c" + Array.prototype.map.call(bytes, function (b) { return b.toString(36).padStart(2, "0"); }).join("");
  }

  function escapeText(text) {
    return window.ncEscape(text);
  }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.toast.hidden = true; }, 2200);
  }

  var confirmResolve = null;

  function askConfirm(options) {
    var opts = options || {};
    $("#confirmTitle").textContent = opts.title || "Are you sure?";
    el.confirmText.textContent = opts.text || "";
    el.confirmYes.textContent = opts.confirmLabel || "Delete";
    el.confirmYes.className = "btn " + (opts.safe ? "btn--primary" : "btn--danger-solid");
    openDialog(el.confirmDialog);
    return new Promise(function (resolve) { confirmResolve = resolve; });
  }

  function settleConfirm(value) {
    if (!confirmResolve) return;
    var resolve = confirmResolve;
    confirmResolve = null;
    if (el.confirmDialog.open) el.confirmDialog.close();
    resolve(value);
  }

  el.confirmYes.addEventListener("click", function () { settleConfirm(true); });
  el.confirmNo.addEventListener("click", function () { settleConfirm(false); });
  el.confirmDialog.addEventListener("close", function () { settleConfirm(false); });

  function shortDate(value) {
    var date = new Date(value || Date.now());
    var today = new Date();
    var sameDay = date.toDateString() === today.toDateString();
    if (sameDay) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return date.toLocaleDateString([], { day: "numeric", month: "short" });
  }

  function legacyCopy(text) {
    return new Promise(function (resolve) {
      var area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try { document.execCommand("copy"); } catch (err) { /* ignore */ }
      document.body.removeChild(area);
      resolve();
    });
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
  }

  /* ---------------- theme ---------------- */

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    el.themeBtn.textContent = theme === "dark" ? "◐" : "☀";
    el.themeBtn.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#0a0b0d" : "#ffffff");
  }

  el.themeBtn.addEventListener("click", function () {
    var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    NC.setTheme(next);
    applyTheme(next);
  });

  /* ---------------- sidebar ---------------- */

  function openSidebar(open) {
    document.body.classList.toggle("sidebar-open", !!open);
    el.backdrop.hidden = !open;
    el.openSidebar.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) el.closeSidebar.focus();
  }

  el.searchInput.addEventListener("input", function () {
    state.query = el.searchInput.value;
    el.searchClear.hidden = !state.query;
    renderList();
  });

  el.searchClear.addEventListener("click", function () {
    el.searchInput.value = "";
    state.query = "";
    el.searchClear.hidden = true;
    renderList();
    el.searchInput.focus();
  });

  el.openSidebar.addEventListener("click", function () { openSidebar(true); });
  el.closeSidebar.addEventListener("click", function () { openSidebar(false); });
  el.backdrop.addEventListener("click", function () { openSidebar(false); });

  /* ---------------- chat list ---------------- */

  function renderList() {
    el.chatList.innerHTML = "";
    var q = state.query.trim().toLowerCase();
    var chats = state.chats.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    if (q) {
      chats = chats.filter(function (row) {
        return String(row.title || "").toLowerCase().indexOf(q) !== -1;
      });
    }
    el.chatListEmpty.hidden = chats.length > 0;
    el.chatListEmpty.textContent = q && chats.length === 0
      ? 'No chat matches "' + state.query.trim() + '".'
      : "No chats yet. Your first chat shows up here.";

    chats.forEach(function (row) {
      var node = document.createElement("div");
      node.className = "row" + (state.chat && state.chat.id === row.id ? " row--on" : "");
      node.setAttribute("role", "listitem");
      node.dataset.id = row.id;
      node.innerHTML =
        '<div class="row__body">' +
          '<div class="row__title"></div>' +
          '<div class="row__meta">' + escapeText(shortDate(row.updatedAt)) + "</div>" +
        "</div>" +
        '<button class="row__more" type="button" aria-label="Chat options">⋯</button>';
      $(".row__title", node).textContent = row.title || "New chat";
      node.addEventListener("click", function (event) {
        if (event.target.closest(".row__more")) return;
        openChat(row.id);
      });
      $(".row__more", node).addEventListener("click", function (event) {
        event.stopPropagation();
        openMenu(event.currentTarget, row);
      });
      el.chatList.appendChild(node);
    });
  }

  function menuClose() {
    var open = $(".menu");
    if (open) open.remove();
    document.removeEventListener("click", menuClose);
  }

  function openMenu(anchor, row) {
    menuClose();
    var menu = document.createElement("div");
    menu.className = "menu";
    menu.innerHTML =
      '<button type="button" data-act="rename">Rename</button>' +
      '<button type="button" data-act="share">Share</button>' +
      '<button type="button" data-act="delete" class="menu__danger">Delete</button>';
    document.body.appendChild(menu);

    var box = anchor.getBoundingClientRect();
    var width = 150;
    menu.style.top = Math.min(box.bottom + 6, window.innerHeight - 130) + "px";
    menu.style.left = Math.max(8, Math.min(box.right - width, window.innerWidth - width - 8)) + "px";

    menu.addEventListener("click", function (event) {
      var act = event.target.closest("button") && event.target.closest("button").dataset.act;
      menuClose();
      if (act === "rename") startRename(row.id);
      if (act === "delete") removeChat(row.id);
      if (act === "share") shareChat(row.id);
    });

    setTimeout(function () { document.addEventListener("click", menuClose); }, 0);
  }

  function startRename(id) {
    var node = el.chatList.querySelector('[data-id="' + id + '"]');
    var row = state.chats.filter(function (item) { return item.id === id; })[0];
    if (!node || !row) return;
    var title = $(".row__title", node);
    var input = document.createElement("input");
    input.className = "row__input";
    input.value = row.title || "New chat";
    input.maxLength = 80;
    title.replaceWith(input);
    input.focus();
    input.select();

    var settled = false;
    var done = function (save) {
      if (settled) return;
      settled = true;
      var value = input.value.trim();
      if (save && value) {
        row.title = value;
        if (state.chat && state.chat.id === id) {
          state.chat.title = value;
          el.chatTitle.textContent = value;
          NC.store.save(state.chat).catch(function () {});
        } else {
          NC.store.get(id).then(function (chat) {
            if (!chat) return;
            chat.title = value;
            return NC.store.save(chat);
          }).catch(function () {});
        }
        renderList();
      } else {
        renderList();
      }
    };

    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") { event.preventDefault(); done(true); }
      if (event.key === "Escape") { event.preventDefault(); done(false); }
    });
    input.addEventListener("blur", function () { done(true); });
  }

  function removeChat(id) {
    var row = state.chats.filter(function (item) { return item.id === id; })[0];
    var name = row && row.title ? row.title : "this chat";
    askConfirm({
      title: "Delete this chat?",
      text: 'Chat "' + name + '" will be removed for good. This cannot be undone.',
      confirmLabel: "Delete"
    }).then(function (yes) {
      if (!yes) return;
      NC.store.remove(id).then(function () {
        state.chats = state.chats.filter(function (item) { return item.id !== id; });
        if (state.chat && state.chat.id === id) resetChat();
        renderList();
        toast("Chat deleted");
      }).catch(function (err) { toast(err.message || "Could not delete"); });
    });
  }

  /* ---------------- chats ---------------- */

  function resetChat() {
    state.chat = null;
    el.messages.innerHTML = "";
    el.chatTitle.textContent = "New chat";
    el.empty.hidden = false;
    el.shareBtn.disabled = false;
    renderList();
  }

  function freshChat() {
    return { id: uid(), title: "New chat", messages: [], updatedAt: Date.now(), draft: true };
  }

  function exitShared() {
    if (state.mode !== "shared" && !document.body.classList.contains("shared")) return;
    state.mode = "chat";
    document.body.classList.remove("shared");
    el.composer.hidden = false;
    el.sharedBar.hidden = true;
    el.composerHint.hidden = false;
    el.shareBtn.disabled = false;
    $(".tag", document).textContent = NC.modelLabel;
    if (/^#s=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  }

  function ensureChat() {
    if (!state.chat) state.chat = freshChat();
    exitShared();
    return state.chat;
  }

  function newChat() {
    if (state.busy) stop();
    state.turn += 1;
    exitShared();
    resetChat();
    state.chat = freshChat();
    el.empty.hidden = false;
    el.input.value = "";
    autosize();
    el.input.focus();
    renderList();
  }

  function openChat(id) {
    if (state.busy) stop();
    state.turn += 1;
    NC.store.get(id).then(function (chat) {
      if (!chat) { toast("That chat is not there any more."); return; }
      state.chat = chat;
      state.mode = "chat";
      state.chat.messages = chat.messages || [];
      el.messages.innerHTML = "";
      state.chat.messages.forEach(function (message) {
        addMessage(message.role, message.content, { ts: message.ts });
      });
      el.empty.hidden = state.chat.messages.length > 0;
      el.chatTitle.textContent = state.chat.title || "New chat";
      el.shareBtn.disabled = false;
      renderList();
      showRegenerate();
      scrollBottom(true);
      if (window.innerWidth <= 860) openSidebar(false);
    }).catch(function (err) {
      toast(err.message || "Could not open that chat");
    });
  }

  function saveChat() {
    if (!state.chat) return Promise.resolve();
    var chat = state.chat;
    if (!chat.messages.length) return Promise.resolve();
    chat.updatedAt = Date.now();
    chat.draft = false;
    if (chat.title === "New chat") {
      var first = chat.messages.filter(function (m) { return m.role === "user"; })[0];
      if (first) chat.title = first.content.replace(/\s+/g, " ").slice(0, 56);
    }
    el.chatTitle.textContent = chat.title;

    return NC.store.save(chat).then(function () {
      var row = state.chats.filter(function (item) { return item.id === chat.id; })[0];
      if (row) { row.title = chat.title; row.updatedAt = chat.updatedAt; }
      else state.chats.unshift({ id: chat.id, title: chat.title, updatedAt: chat.updatedAt });
      renderList();
    }).catch(function (err) {
      if (err && err.code === "no-storage") setNotice("Saving is off: the Worker needs the KV binding named CHATS.");
      else setNotice("The chat did not save. Check your connection.");
    });
  }

  /* ---------------- messages ---------------- */

  function addMessage(role, content, meta) {
    var info = meta || {};
    var node = document.createElement("article");
    node.className = "msg msg--" + role;

    if (role === "user") {
      node.innerHTML = '<div class="msg__bubble"></div>';
      $(".msg__bubble", node).textContent = content;
      el.messages.appendChild(node);
      return { node: node, set: function () {}, finish: function () {}, remove: function () { node.remove(); } };
    }

    node.innerHTML =
      '<div class="msg__avatar" aria-hidden="true">JJ</div>' +
      '<div class="msg__body"><div class="msg__text"></div>' +
      '<div class="msg__foot" hidden><time></time><button class="msg__copy" type="button">Copy</button></div></div>';

    var text = $(".msg__text", node);
    var foot = $(".msg__foot", node);
    var time = $("time", node);
    var pending = null;
    var timer = 0;

    function paint(markdown) {
      text.innerHTML = window.renderMarkdown(markdown);
    }

    function stamp(value) {
      time.textContent = new Date(value || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      foot.hidden = false;
    }

    $(".msg__copy", node).addEventListener("click", function () {
      copyText(text.textContent).then(function () { toast("Answer copied"); });
    });

    if (content) {
      paint(content);
      stamp(info.ts);
    } else {
      text.innerHTML = '<div class="thinking" aria-label="The AI is writing"><span></span><span></span><span></span></div>';
    }

    el.messages.appendChild(node);

    return {
      node: node,
      set: function (markdown) {
        text.classList.add("msg__text--stream");
        pending = markdown;
        if (timer) return;
        // About eight redraws a second instead of sixty: long answers stay smooth.
        timer = setTimeout(function () {
          timer = 0;
          paint(pending);
          scrollBottom(false);
        }, 120);
      },
      finish: function (markdown, at) {
        if (timer) { clearTimeout(timer); timer = 0; }
        text.classList.remove("msg__text--stream");
        paint(markdown);
        stamp(at);
        scrollBottom(false);
      },
      fail: function (message, onRetry) {
        text.classList.remove("msg__text--stream");
        text.innerHTML =
          '<div class="errcard"><p></p><button class="btn btn--small" type="button">Try again</button></div>';
        $("p", text).textContent = message;
        $("button", text).addEventListener("click", onRetry);
      },
      remove: function () { node.remove(); }
    };
  }

  function scrollBottom(force) {
    var thread = el.thread;
    var near = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 160;
    if (force || near) thread.scrollTop = thread.scrollHeight;
    if (force) el.jump.hidden = true;
  }

  function updateJump() {
    var far = el.thread.scrollHeight - el.thread.scrollTop - el.thread.clientHeight > 320;
    el.jump.hidden = !far;
  }

  var jumpFrame = 0;
  function updateJumpSoon() {
    if (jumpFrame) return;
    jumpFrame = requestAnimationFrame(function () { jumpFrame = 0; updateJump(); });
  }

  el.thread.addEventListener("scroll", updateJumpSoon);
  el.jump.addEventListener("click", function () { scrollBottom(true); });

  function clearRegenerate() {
    var row = $(".regen", el.messages);
    if (row) row.remove();
  }

  function showRegenerate() {
    clearRegenerate();
    if (!state.chat || state.mode === "shared") return;
    var msgs = state.chat.messages;
    if (!msgs || !msgs.length || msgs[msgs.length - 1].role !== "assistant") return;

    var row = document.createElement("div");
    row.className = "regen";
    row.innerHTML = '<button class="btn btn--small" type="button">↻ Regenerate answer</button>';
    $("button", row).addEventListener("click", regenerate);
    el.messages.appendChild(row);
  }

  function regenerate() {
    if (state.busy) stop();
    var msgs = state.chat && state.chat.messages;
    if (!msgs || !msgs.length || msgs[msgs.length - 1].role !== "assistant") return;
    msgs.pop();
    var nodes = el.messages.querySelectorAll(".msg--assistant");
    if (nodes.length) nodes[nodes.length - 1].remove();
    clearRegenerate();
    runTurn();
  }

  /* ---------------- composer ---------------- */

  function autosize() {
    el.input.style.height = "auto";
    el.input.style.height = Math.min(el.input.scrollHeight, 200) + "px";
  }

  function setBusy(busy) {
    state.busy = busy;
    el.sendBtn.hidden = busy;
    el.stopBtn.hidden = !busy;
    el.input.disabled = busy;
    el.composer.classList.toggle("composer--busy", busy);
    if (!busy) el.input.focus();
  }

  function setNotice(message) {
    if (!message) { el.notice.hidden = true; el.notice.textContent = ""; return; }
    el.notice.hidden = false;
    el.notice.textContent = message;
  }

  function stop() {
    if (!state.ctrl) return;
    var ctrl = state.ctrl;
    state.ctrl = null;
    ctrl.abort();
    setBusy(false);
    el.status.textContent = "Stopped.";
  }

  el.stopBtn.addEventListener("click", stop);

  el.composer.addEventListener("submit", function (event) {
    event.preventDefault();
    if (state.busy) return;
    var text = el.input.value.trim();
    if (!text) return;
    el.input.value = "";
    autosize();
    send(text);
  });

  el.input.addEventListener("input", function () {
    autosize();
    if (el.input.value.length > 8000) el.input.value = el.input.value.slice(0, 8000);
  });

  el.input.addEventListener("keydown", function (event) {
    if (event.key !== "Enter") return;
    if (coarse) return;
    if (event.shiftKey) return;
    if (event.isComposing) return;
    event.preventDefault();
    el.composer.requestSubmit();
  });

  $$(".prompt", el.prompts).forEach(function (button) {
    button.addEventListener("click", function () {
      var text = button.dataset.prompt || button.textContent.trim();
      el.input.value = text;
      autosize();
      el.composer.requestSubmit();
    });
  });

  /* ---------------- the turn ---------------- */

  function send(text) {
    var chat = ensureChat();
    el.empty.hidden = true;
    state.mode = "chat";
    clearRegenerate();

    chat.messages.push({ role: "user", content: text, ts: Date.now() });
    addMessage("user", text);
    scrollBottom(true);
    saveChat();
    runTurn();
  }

  function runTurn() {
    var chat = state.chat;
    if (!chat) return;
    var turn = ++state.turn;
    setBusy(true);
    setNotice("");

    var bubble = addMessage("assistant", "");
    var ctrl = new AbortController();
    state.ctrl = ctrl;
    var partial = "";

    var history = chat.messages
      .filter(function (m) { return m.role === "user" || m.role === "assistant"; })
      .map(function (m) { return { role: m.role, content: m.content }; })
      .slice(-24);

    NC.chat(history, {
      signal: ctrl.signal,
      onDelta: function (_delta, full) {
        partial = full;
        bubble.set(full);
      }
    }).then(function (answer) {
      if (state.turn !== turn) return;
      var text = answer || partial;
      if (!text) throw new Error("empty");
      bubble.finish(text);
      el.status.textContent = "Answer ready.";
      chat.messages.push({ role: "assistant", content: text, ts: Date.now() });
      showRegenerate();
      return saveChat();
    }).catch(function (err) {
      if (state.turn !== turn) return;
      if (err && (err.code === "license" || err.code === "license-paused")) {
        bubble.remove();
        NC.clearSession();
        showGate(err.code === "license-paused" ? err.message : "The site is locked. Enter your key again.");
        return;
      }
      if (err && err.name === "AbortError") {
        if (partial) {
          bubble.finish(partial);
          chat.messages.push({ role: "assistant", content: partial, ts: Date.now() });
          showRegenerate();
          saveChat();
        } else {
          bubble.remove();
        }
        return;
      }
      el.status.textContent = "The answer did not arrive. A retry button is ready.";
      bubble.fail(err && err.message ? err.message : "That did not work. Try again.", function () {
        bubble.remove();
        runTurn();
      });
      if (err && err.code === "no-worker") {
        setNotice("The AI is not connected. Add your Worker address to assets/config.js.");
      }
    }).then(function () {
      if (state.turn !== turn) return;
      state.ctrl = null;
      setBusy(false);
      scrollBottom(false);
    });
  }

  /* ---------------- code copy ---------------- */

  el.messages.addEventListener("click", function (event) {
    var button = event.target.closest("[data-copy]");
    if (!button) return;
    var block = button.closest(".cb");
    var code = block && $("pre code", block);
    if (!code) return;
    copyText(code.textContent).then(function () {
      button.textContent = "Copied";
      button.classList.add("cb__copy--on");
      setTimeout(function () { button.textContent = "Copy"; button.classList.remove("cb__copy--on"); }, 1400);
    });
  });

  /* ---------------- sync code ---------------- */

  function openDialog(dialog) {
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }

  function syncStatusText() {
    if (NC.demo) return "Demo mode: answers are samples, chats stay in this browser.";
    if (!NC.hasWorker) return "This page is not connected to a Worker yet, so chats stay in this browser only.";
    return "Chats save to your Cloudflare Worker. The sync code is the only key to them.";
  }

  el.syncBtn.addEventListener("click", function () {
    el.syncCodeText.textContent = state.code;
    el.storageNote.textContent = syncStatusText();
    el.syncInput.value = "";
    openDialog(el.syncDialog);
  });

  el.copyCodeBtn.addEventListener("click", function () {
    copyText(state.code).then(function () { toast("Code copied"); });
  });

  el.useCodeBtn.addEventListener("click", function () {
    if (NC.demo) { toast("Demo mode keeps its own chats"); return; }
    var value = el.syncInput.value.trim();
    try {
      state.code = NC.setCode(value);
    } catch (err) {
      toast(err.message);
      return;
    }
    el.syncCodeText.textContent = state.code;
    resetChat();
    loadChats().then(function () {
      el.syncDialog.close();
      toast(state.chats.length ? "Chats loaded" : "No chats under that code yet");
    });
  });

  el.newCodeBtn.addEventListener("click", function () {
    if (NC.demo) { toast("Demo mode keeps its own chats"); return; }
    askConfirm({
      title: "Make a new code?",
      text: "Your current chats stay under the old code. This page starts empty and saves under the new code.",
      confirmLabel: "Make new code",
      safe: true
    }).then(function (yes) {
      if (!yes) return;
      state.code = NC.newCode();
      el.syncCodeText.textContent = state.code;
      resetChat();
      loadChats();
    });
  });

  el.deleteAllBtn.addEventListener("click", function () {
    if (NC.demo) { toast("Demo mode keeps its own chats"); return; }
    var count = state.chats.length;
    if (!count) { toast("There are no chats to delete"); return; }

    askConfirm({
      title: "Delete all chats?",
      text: "All " + count + " chats under this code will be removed, and every share link for them stops working. This cannot be undone.",
      confirmLabel: "Delete all"
    }).then(function (yes) {
      if (!yes) return;
      if (state.busy) stop();
      NC.store.removeAll().then(function () {
        state.chats = [];
        state.query = "";
        el.searchInput.value = "";
        el.searchClear.hidden = true;
        renderList();
        resetChat();
        if (el.syncDialog.open) el.syncDialog.close();
        toast("All chats deleted");
      }).catch(function (err) {
        toast(err && err.message ? err.message : "Could not delete the chats");
      });
    });
  });

  $$("[data-close]").forEach(function (button) {
    button.addEventListener("click", function () {
      var dialog = button.closest("dialog");
      if (dialog) dialog.close();
    });
  });

  /* ---------------- share ---------------- */

  function shareChat(id) {
    var chat = state.chat && state.chat.id === id ? state.chat : null;
    if (!NC.hasWorker) {
      toast("Sharing needs the Worker. Add its address in assets/config.js.");
      return;
    }
    if (chat && !chat.messages.length) { toast("This chat has no messages yet."); return; }

    var ready = chat && state.chat.id === id
      ? saveChat().then(function () { return id; })
      : Promise.resolve(id);

    ready.then(function () {
      return NC.store.share(id);
    }).then(function (shareId) {
      var base = location.origin + location.pathname;
      var link = base + "#s=" + shareId;
      el.shareLinkText.textContent = link;
      el.openShareBtn.href = link;
      el.shareLead.textContent = "Anyone with this link can read a copy of this chat.";
      openDialog(el.shareDialog);
    }).catch(function (err) {
      toast(err && err.message ? err.message : "Could not make a link");
    });
  }

  el.shareBtn.addEventListener("click", function () {
    if (state.mode === "shared") { toast("This is a shared copy"); return; }
    if (!state.chat || !state.chat.messages.length) { toast("Send a message first"); return; }
    shareChat(state.chat.id);
  });

  el.copyShareBtn.addEventListener("click", function () {
    copyText(el.shareLinkText.textContent).then(function () { toast("Link copied"); });
  });

  /* ---------------- shared view ---------------- */

  function openShared(shareId) {
    NC.getShared(shareId).then(function (chat) {
      if (!chat) return;
      state.mode = "shared";
      state.chat = null;
      el.messages.innerHTML = "";
      (chat.messages || []).forEach(function (message) {
        addMessage(message.role, message.content, { ts: message.ts });
      });
      el.empty.hidden = true;
      el.chatTitle.textContent = chat.title || "Shared chat";
      el.composer.hidden = true;
      el.composerHint.hidden = true;
      el.sharedBar.hidden = false;
      el.shareBtn.disabled = true;
      document.body.classList.add("shared");
      $(".tag", document).textContent = "shared";
      scrollBottom(true);
    }).catch(function (err) {
      toast(err && err.message ? err.message : "Could not open that shared chat.");
    });
  }

  /* ---------------- load ---------------- */

  function loadChats() {
    return NC.store.list().then(function (chats) {
      state.chats = Array.isArray(chats) ? chats : [];
      renderList();
    }).catch(function (err) {
      if (err && err.code === "license") {
        NC.clearSession();
        showGate("The site is locked. Enter your key again.");
        return;
      }
      state.chats = [];
      renderList();
      if (err && err.code === "no-storage") setNotice("Saving is off: add the KV binding named CHATS to the Worker.");
    });
  }

  /* ---------------- license gate ---------------- */

  var gate = { timer: 0, left: 50, code: "" };

  function stopGateTimer() {
    if (gate.timer) { clearInterval(gate.timer); gate.timer = 0; }
  }

  function paintTimer() {
    el.gateTimer.textContent = "Leaving in " + gate.left + " s";
    el.gateTimer.classList.toggle("gate__timer--low", gate.left <= 10);
  }

  function startGateTimer() {
    stopGateTimer();
    gate.left = 50;
    paintTimer();
    gate.timer = setInterval(function () {
      gate.left -= 1;
      paintTimer();
      if (gate.left <= 0) leaveToBlank();
    }, 1000);
  }

  function leaveToBlank() {
    stopGateTimer();
    el.gate.hidden = true;
    el.app.hidden = true;
    try { location.replace("about:blank"); } catch (err) { /* ignore */ }
  }

  function gateError(message) {
    el.gateErr.textContent = message || "";
  }

  function showGate(message) {
    el.app.hidden = true;
    el.gate.hidden = false;
    el.gateTitle.textContent = message ? "Locked" : "Enter your license key";
    el.gateSub.textContent = message || "A 4-digit key from the owner.";
    gateError("");
    el.keyStep.hidden = false;
    el.pinStep.hidden = true;
    el.pinInput2.hidden = true;
    el.keyInput.value = "";
    el.pinInput.value = "";
    el.pinInput2.value = "";
    gate.code = "";
    startGateTimer();
    el.keyInput.focus();
  }

  function unlockUi() {
    stopGateTimer();
    el.gate.hidden = true;
    el.app.hidden = false;
  }

  function digits(input) {
    var value = String(input.value || "").replace(/\D/g, "").slice(0, 4);
    input.value = value;
    return value;
  }

  function checkKey() {
    var code = digits(el.keyInput);
    if (code.length !== 4) { gateError("The key is 4 numbers."); return; }
    gateError("");

    NC.licenseCheck(code).then(function (info) {
      gateError("");
      gate.code = code;
      el.keyStep.hidden = true;
      el.pinStep.hidden = false;
      el.pinInput.value = "";
      el.pinInput2.value = "";

      if (info.state === "new") {
        el.gateTitle.textContent = "Choose a PIN";
        el.gateSub.textContent = "Type 4 numbers. You use them with this key from now on.";
        el.pinInput2.hidden = false;
      } else {
        el.gateTitle.textContent = "Enter your PIN";
        el.gateSub.textContent = info.name ? "Welcome back, " + info.name + "." : "Welcome back.";
        el.pinInput2.hidden = true;
      }

      startGateTimer();
      el.pinInput.focus();
    }).catch(function (err) {
      if (err && err.code === "not-found") {
        // The Worker is older than this page: let people in, but say so.
        unlockUi();
        start();
        setNotice("The license check is not on the Worker yet. Paste the latest proxy/worker.js in Cloudflare and deploy.");
        return;
      }
      gateError(err && err.message ? err.message : "That key did not work.");
    });
  }

  function checkPin() {
    var pin = digits(el.pinInput);
    if (pin.length !== 4) { gateError("The PIN is 4 numbers."); return; }

    if (!el.pinInput2.hidden) {
      var again = digits(el.pinInput2);
      if (again !== pin) { gateError("The two PINs are not the same."); return; }
    }

    gateError("");
    NC.licenseUnlock(gate.code, pin).then(function (data) {
      NC.setSession(data.token);
      unlockUi();
      start();
    }).catch(function (err) {
      gateError(err && err.message ? err.message : "That PIN did not work.");
      if (err && err.code === "license-missing") { showGate(); return; }
      if (err && err.code === "wrong-pin") {
        el.pinInput.value = "";
        el.pinInput.focus();
      }
    });
  }

  function boot() {
    if (NC.demo || /^#s=/.test(location.hash) || !NC.hasWorker) {
      unlockUi();
      start();
      return;
    }
    if (!NC.getSession()) { showGate(); return; }
    NC.checkSession().then(function () {
      unlockUi();
      start();
    }).catch(function (err) {
      if (err && err.code === "not-found") {
        unlockUi();
        start();
        setNotice("The license check is not on the Worker yet. Paste the latest proxy/worker.js in Cloudflare and deploy.");
        return;
      }
      NC.clearSession();
      showGate(err && err.code === "license-paused" ? err.message : "");
    });
  }

  function start() {
    if (start._done) return;
    start._done = true;
    applyTheme(NC.getTheme());
    el.modelTag.textContent = NC.modelLabel;

    if (NC.demo) el.modelTag.textContent = "demo · sample answers";
    el.storageBadge.textContent = NC.demo
      ? "Demo mode · this browser"
      : NC.hasWorker ? "Saved to cloud" : "This browser only";
    el.storageBadge.classList.toggle("storage--local", !NC.hasWorker || NC.demo);

    if (coarse) el.composerHint.textContent = "Tap send to post your message";

    if (!NC.hasWorker && !NC.demo) {
      setNotice("The AI is not connected yet. Add your Worker address in assets/config.js. Until then, chats save in this browser only.");
    }

    var shared = /#s=([a-zA-Z0-9]{6,32})/.exec(location.hash);
    if (shared) {
      openShared(shared[1]);
    }

    loadChats();
    updateJump();
    el.input.focus();
  }

  $$("dialog.sheet").forEach(function (dialog) {
    dialog.addEventListener("click", function (event) {
      if (event.target !== dialog) return;
      var box = dialog.getBoundingClientRect();
      var outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
      if (outside) dialog.close();
    });
  });

  window.addEventListener("hashchange", function () {
    var shared = /#s=([a-zA-Z0-9]{6,32})/.exec(location.hash);
    if (shared) openShared(shared[1]);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      if (document.body.classList.contains("sidebar-open")) openSidebar(false);
      menuClose();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      newChat();
    }
  });

  el.newChatBtn.addEventListener("click", newChat);
  el.sharedNewBtn.addEventListener("click", function () { newChat(); });

  el.gateCard.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!el.keyStep.hidden) checkKey();
    else checkPin();
  });
  el.keyGo.addEventListener("click", checkKey);
  el.pinGo.addEventListener("click", checkPin);
  el.keyInput.addEventListener("input", startGateTimer);
  el.pinInput.addEventListener("input", startGateTimer);
  el.pinInput2.addEventListener("input", startGateTimer);

  boot();
})();
