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
    composerHint: $("#composerHint")
  };

  var state = {
    code: NC.getCode(),
    chats: [],
    chat: null,
    busy: false,
    ctrl: null,
    mode: "chat",
    render: null
  };

  var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;

  /* ---------------- helpers ---------------- */

  function uid() {
    var bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return "c" + Array.prototype.map.call(bytes, function (b) { return b.toString(36).padStart(2, "0"); }).join("");
  }

  function escapeText(text) {
    return String(text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.toast.hidden = true; }, 2200);
  }

  function shortDate(value) {
    var date = new Date(value || Date.now());
    var today = new Date();
    var sameDay = date.toDateString() === today.toDateString();
    if (sameDay) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return date.toLocaleDateString([], { day: "numeric", month: "short" });
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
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

  el.openSidebar.addEventListener("click", function () { openSidebar(true); });
  el.closeSidebar.addEventListener("click", function () { openSidebar(false); });
  el.backdrop.addEventListener("click", function () { openSidebar(false); });

  /* ---------------- chat list ---------------- */

  function renderList() {
    el.chatList.innerHTML = "";
    var chats = state.chats.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    el.chatListEmpty.hidden = chats.length > 0;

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

    var done = function (save) {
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
    if (!window.confirm('Delete "' + name + '"? This cannot be undone.')) return;
    NC.store.remove(id).then(function () {
      state.chats = state.chats.filter(function (item) { return item.id !== id; });
      if (state.chat && state.chat.id === id) resetChat();
      renderList();
      toast("Chat deleted");
    }).catch(function (err) { toast(err.message || "Could not delete"); });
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

  function ensureChat() {
    if (!state.chat) state.chat = freshChat();
    if (state.mode === "shared") {
      state.mode = "chat";
      location.hash = "";
      document.body.classList.remove("shared");
      el.composer.hidden = false;
    }
    return state.chat;
  }

  function newChat() {
    if (state.busy) stop();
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
    NC.store.get(id).then(function (chat) {
      if (!chat) { toast("That chat is not there any more."); return; }
      state.chat = chat;
      state.mode = "chat";
      state.chat.messages = chat.messages || [];
      el.messages.innerHTML = "";
      state.chat.messages.forEach(function (message) {
        addMessage(message.role, message.content);
      });
      el.empty.hidden = state.chat.messages.length > 0;
      el.chatTitle.textContent = state.chat.title || "New chat";
      el.shareBtn.disabled = false;
      renderList();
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

  function addMessage(role, content) {
    var node = document.createElement("article");
    node.className = "msg msg--" + role;

    if (role === "user") {
      node.innerHTML = '<div class="msg__bubble"></div>';
      $(".msg__bubble", node).textContent = content;
      el.messages.appendChild(node);
      return { node: node, set: function () {} };
    }

    node.innerHTML =
      '<div class="msg__avatar" aria-hidden="true">nc</div>' +
      '<div class="msg__body"><div class="msg__text"></div></div>';

    var text = $(".msg__text", node);
    var pending = null;
    var frame = 0;

    function paint(markdown) {
      text.innerHTML = window.renderMarkdown(markdown);
    }

    if (content) paint(content);
    else text.innerHTML = '<div class="thinking" aria-label="The AI is writing"><span></span><span></span><span></span></div>';

    el.messages.appendChild(node);

    return {
      node: node,
      set: function (markdown) {
        pending = markdown;
        if (frame) return;
        frame = requestAnimationFrame(function () {
          frame = 0;
          paint(pending);
          scrollBottom(false);
        });
      },
      finish: function (markdown) {
        if (frame) { cancelAnimationFrame(frame); frame = 0; }
        paint(markdown);
        scrollBottom(false);
      },
      fail: function (message, onRetry) {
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
    if (state.ctrl) state.ctrl.abort();
    if (state.render && state.render._stopDemo) state.render._stopDemo();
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

    chat.messages.push({ role: "user", content: text, ts: Date.now() });
    addMessage("user", text);
    scrollBottom(true);
    saveChat();
    runTurn();
  }

  function runTurn() {
    var chat = state.chat;
    if (!chat) return;
    setBusy(true);
    setNotice("");

    var bubble = addMessage("assistant", "");
    var ctrl = new AbortController();
    state.ctrl = ctrl;
    var partial = "";

    var history = chat.messages
      .filter(function (m) { return m.role === "user" || m.role === "assistant"; })
      .map(function (m) { return { role: m.role, content: m.content }; });

    NC.chat(history, {
      signal: ctrl.signal,
      onDelta: function (_delta, full) {
        partial = full;
        bubble.set(full);
      }
    }).then(function (answer) {
      var text = answer || partial;
      if (!text) throw new Error("empty");
      bubble.finish(text);
      chat.messages.push({ role: "assistant", content: text, ts: Date.now() });
      return saveChat();
    }).catch(function (err) {
      if (err && err.name === "AbortError") {
        if (partial) {
          bubble.finish(partial);
          chat.messages.push({ role: "assistant", content: partial, ts: Date.now() });
          saveChat();
        } else {
          bubble.remove();
        }
        return;
      }
      bubble.fail(err && err.message ? err.message : "That did not work. Try again.", function () {
        bubble.remove();
        runTurn();
      });
      if (err && err.code === "no-worker") {
        setNotice("The AI is not connected. Add your Worker address to assets/config.js.");
      }
    }).then(function () {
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
    if (!window.confirm("Make a new code? Your current chats stay under the old code, and this page will start empty.")) return;
    state.code = NC.newCode();
    el.syncCodeText.textContent = state.code;
    resetChat();
    loadChats();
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
        addMessage(message.role, message.content);
      });
      el.empty.hidden = true;
      el.chatTitle.textContent = chat.title || "Shared chat";
      el.composer.hidden = true;
      el.composerHint.textContent = "You are reading a shared copy. Start a new chat to ask your own questions.";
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
      state.chats = [];
      renderList();
      if (err && err.code === "no-storage") setNotice("Saving is off: add the KV binding named CHATS to the Worker.");
    });
  }

  function start() {
    applyTheme(NC.getTheme());
    el.modelTag.textContent = NC.modelLabel;

    if (NC.demo) el.modelTag.textContent = "demo · sample answers";
    el.storageBadge.textContent = NC.demo
      ? "Demo mode · this browser"
      : NC.hasWorker ? "Saved to cloud" : "This browser only";
    el.storageBadge.classList.toggle("storage--local", !NC.hasWorker || NC.demo);

    if (coarse) el.composerHint.textContent = "Tap send to post your message";

    var shared = /#s=([a-zA-Z0-9]{6,32})/.exec(location.hash);
    if (shared) {
      openShared(shared[1]);
    }

    loadChats();
    el.input.focus();
  }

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

  start();
})();
