/*
 * nc — small, safe markdown renderer and code highlighter.
 *
 * All text is escaped before it is turned into HTML, so a model answer can
 * never inject a tag, an attribute or a script. Links allow http, https,
 * mailto and #hash only.
 */
(function () {
  "use strict";

  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }

  /* ---------- highlighter ---------- */

  var KEYWORDS = {
    js: "await async break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield get set null undefined true false",
    ts: "abstract any as asserts async await boolean break case catch class const constructor continue declare default delete do else enum export extends finally for from function if implements import in instanceof interface keyof let namespace never new null number object of private protected public readonly return satisfies static string super switch symbol this throw try type typeof undefined unique unknown var void while yield true false",
    py: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda None nonlocal not or pass raise return self True False try while with yield match case print len range int str float list dict set tuple",
    json: "true false null",
    bash: "if then else elif fi for while do done case esac function in return local export readonly echo cd ls cp mv rm mkdir cat grep sed awk sudo npm node git source exit set",
    sh: "if then else elif fi for while do done case esac function in return local export readonly echo cd ls cp mv rm mkdir cat grep sed awk sudo npm node git source exit set",
    html: "",
    css: "important media supports keyframes import font-face root",
    sql: "select from where group by order having join left right inner outer on as insert into values update set delete create table alter drop index limit offset distinct union all and or not null is like in between count sum avg min max case when then else end",
    go: "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false string int bool error",
    rust: "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while Some None Ok Err String Vec",
    java: "abstract boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long new null package private protected public return short static super switch this throw throws try void while true false var record",
    c: "auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while include define NULL true false bool",
    yaml: "true false null yes no on off",
    toml: "true false"
  };

  var HASH_COMMENT = {
    py: 1, bash: 1, sh: 1, yaml: 1, toml: 1, ruby: 1, r: 1, dockerfile: 1, makefile: 1, ini: 1, conf: 1
  };

  var ALIAS = {
    javascript: "js", jsx: "js", mjs: "js", cjs: "js", node: "js",
    typescript: "ts", tsx: "ts",
    python: "py", py3: "py",
    shell: "bash", zsh: "bash", console: "bash", terminal: "bash", cmd: "bash",
    golang: "go", "c++": "c", cpp: "c", h: "c", hpp: "c", cs: "java", csharp: "java",
    yml: "yaml", jsonc: "json", html: "html", htm: "html", xml: "html", vue: "html",
    scss: "css", less: "css", scss2: "css", text: "", txt: "", plain: "", plaintext: "", "": ""
  };

  function normLang(lang) {
    var key = String(lang || "").toLowerCase().trim();
    if (Object.prototype.hasOwnProperty.call(ALIAS, key)) return ALIAS[key];
    return KEYWORDS[key] !== undefined ? key : key;
  }

  function paintPlain(text, set) {
    if (!set) return esc(text);
    var out = "";
    var last = 0;
    var re = /[A-Za-z_$][\w$]*/g;
    var m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(last, m.index));
      var word = m[0];
      if (set[word]) out += '<span class="tok-k">' + word + "</span>";
      else out += word;
      last = re.lastIndex;
    }
    return out + esc(text.slice(last));
  }

  function keywordSet(lang) {
    var list = KEYWORDS[lang];
    if (!list) return null;
    var set = Object.create(null);
    list.split(" ").forEach(function (w) { if (w) set[w] = 1; });
    return set;
  }

  function hlGeneric(code, lang) {
    var set = keywordSet(lang);
    var hash = HASH_COMMENT[lang] ? 1 : 0;
    var comment = hash
      ? "(?:\\/\\/[^\\n]*|#[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)"
      : "(?:\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)";
    var re = new RegExp(
      comment +
      '|("(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)' +
      "|\\b(0[xX][0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b",
      "g"
    );
    var out = "";
    var last = 0;
    var m;
    while ((m = re.exec(code))) {
      out += paintPlain(code.slice(last, m.index), set);
      if (m[1]) out += '<span class="tok-c">' + esc(m[1]) + "</span>";
      else if (m[2]) out += '<span class="tok-s">' + esc(m[2]) + "</span>";
      else out += '<span class="tok-n">' + esc(m[3]) + "</span>";
      last = re.lastIndex;
    }
    return out + paintPlain(code.slice(last), set);
  }

  function hlHtml(code) {
    var out = "";
    var re = /(<!--[\s\S]*?-->)|(<\/?)([a-zA-Z][\w:.-]*)|("[^"]*"|'[^']*')|(\/?>)/g;
    var last = 0;
    var m;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index));
      if (m[1]) out += '<span class="tok-c">' + esc(m[1]) + "</span>";
      else if (m[2]) out += '<span class="tok-p">' + esc(m[2]) + '</span><span class="tok-k">' + esc(m[3]) + "</span>";
      else if (m[4]) out += '<span class="tok-s">' + esc(m[4]) + "</span>";
      else out += '<span class="tok-p">' + esc(m[5]) + "</span>";
      last = re.lastIndex;
    }
    return out + esc(code.slice(last));
  }

  function highlight(code, lang) {
    var key = normLang(lang);
    if (!key) return esc(code);
    if (key === "html") return hlHtml(code);
    if (key === "css" || key === "sql" || key === "json" || KEYWORDS[key]) return hlGeneric(code, key);
    return esc(code);
  }

  /* ---------- inline ---------- */

  function safeHref(raw) {
    var url = String(raw || "").trim();
    if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url) || /^#/.test(url)) return url;
    return null;
  }

  function inlineText(escaped) {
    var text = escaped;

    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (all, label, url) {
      var href = safeHref(url.replace(/&amp;/g, "&"));
      if (!href) return label;
      return '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + label + "</a>";
    });

    text = text.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, function (all, before, url) {
      return before + '<a href="' + esc(url.replace(/&amp;/g, "&")) + '" target="_blank" rel="noopener noreferrer">' + url + "</a>";
    });

    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    text = text.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    return text;
  }

  function inline(raw) {
    var parts = String(raw).split(/(`[^`\n]*`)/g);
    return parts.map(function (part) {
      if (part.length > 1 && part.charAt(0) === "`" && part.charAt(part.length - 1) === "`") {
        return "<code>" + esc(part.slice(1, -1)) + "</code>";
      }
      return inlineText(esc(part));
    }).join("");
  }

  /* ---------- blocks ---------- */

  function codeBlock(code, lang) {
    var body = String(code == null ? "" : code).replace(/\n+$/, "");
    if (!body.trim()) return "";
    var label = String(lang || "text").toLowerCase() || "text";
    var painted = highlight(body, label);
    if (typeof painted !== "string" || !painted) painted = esc(body);
    return (
      '<div class="cb">' +
        '<div class="cb__head"><span class="cb__lang">' + esc(label) + "</span>" +
        '<button class="cb__copy" type="button" data-copy>Copy</button></div>' +
        "<pre><code>" + painted + "</code></pre>" +
      "</div>"
    );
  }

  function renderMarkdown(source) {
    var lines = String(source == null ? "" : source).replace(/\r\n?/g, "\n").split("\n");
    var out = [];
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];

      if (!line.trim()) { i += 1; continue; }

      var fence = /^\s*(`{3,}|~{3,})\s*([\w#+.\-]*)\s*$/.exec(line);
      if (fence) {
        var marker = fence[1].charAt(0);
        var closeRe = new RegExp("^\\s*" + marker + "{3,}\\s*$");
        var buf = [];
        i += 1;
        while (i < lines.length && !closeRe.test(lines[i])) { buf.push(lines[i]); i += 1; }
        i += 1;
        out.push(codeBlock(buf.join("\n"), fence[2]));
        continue;
      }

      var heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        var level = Math.min(heading[1].length + 1, 6);
        out.push("<h" + level + ">" + inline(heading[2].trim()) + "</h" + level + ">");
        i += 1;
        continue;
      }

      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push("<hr>"); i += 1; continue; }

      if (/^\s*>\s?/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ""));
          i += 1;
        }
        out.push("<blockquote>" + inline(quote.join("\n").trim()).replace(/\n/g, "<br>") + "</blockquote>");
        continue;
      }

      if (line.indexOf("|") !== -1 && i + 1 < lines.length && /^\s*\|?[\s:-]*-[\s|:-]*$/.test(lines[i + 1]) && lines[i + 1].indexOf("-") !== -1) {
        var header = splitRow(line);
        i += 2;
        var body = [];
        while (i < lines.length && lines[i].indexOf("|") !== -1 && lines[i].trim()) { body.push(splitRow(lines[i])); i += 1; }
        out.push(table(header, body));
        continue;
      }

      if (/^\s*(?:[-*+]|\d{1,2}[.)])\s+/.test(line)) {
        var run = [];
        while (i < lines.length) {
          var probe = lines[i];
          // A code fence ends the list, so the fence renders as real code.
          if (/^\s*(`{3,}|~{3,})/.test(probe)) break;
          var isItem = /^\s*(?:[-*+]|\d{1,2}[.)])\s+/.test(probe);
          var isMore = /^\s{2,}\S/.test(probe);
          if (!isItem && !isMore) break;
          run.push(probe);
          i += 1;
        }
        if (run.length) out.push(list(run));
        continue;
      }

      var para = [];
      while (
        i < lines.length && lines[i].trim() &&
        !/^\s*(`{3,}|~{3,})/.test(lines[i]) &&
        !/^(#{1,6})\s+/.test(lines[i]) &&
        !/^\s*(?:[-*+]|\d{1,2}[.)])\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i])
      ) {
        para.push(lines[i].trim());
        i += 1;
      }
      if (!para.length) { para.push(lines[i].trim()); i += 1; }
      out.push("<p>" + inline(para.join("\n")).replace(/\n/g, "<br>") + "</p>");
    }

    return out.join("\n");
  }

  function splitRow(line) {
    return line.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(function (c) { return c.trim(); });
  }

  function table(header, rows) {
    var html = '<div class="tbl"><table><thead><tr>';
    header.forEach(function (cell) { html += "<th>" + inline(cell) + "</th>"; });
    html += "</tr></thead><tbody>";
    rows.forEach(function (row) {
      html += "<tr>";
      for (var c = 0; c < header.length; c += 1) html += "<td>" + inline(row[c] || "") + "</td>";
      html += "</tr>";
    });
    return html + "</tbody></table></div>";
  }

  // Builds real nested lists: a deeper item becomes a child of the item above.
  function list(run) {
    var ordered = /^\s*\d/.test(run[0]);
    var roots = [];
    var stack = [{ indent: -1, children: roots }];
    var current = null;

    run.forEach(function (line) {
      var m = /^(\s*)(?:[-*+]|\d{1,2}[.)])\s+(.*)$/.exec(line);
      if (!m) {
        if (current) current.text += "<br>" + inline(line.trim());
        return;
      }
      var indent = m[1].length;
      while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
      var node = { text: inline(m[2].trim()), children: [] };
      stack[stack.length - 1].children.push(node);
      stack.push({ indent: indent, children: node.children });
      current = node;
    });

    function render(nodes) {
      var tag = ordered ? "ol" : "ul";
      return "<" + tag + ">" + nodes.map(function (node) {
        return "<li>" + node.text + (node.children.length ? render(node.children) : "") + "</li>";
      }).join("") + "</" + tag + ">";
    }

    return render(roots);
  }

  window.renderMarkdown = renderMarkdown;
  window.ncEscape = esc;
})();
