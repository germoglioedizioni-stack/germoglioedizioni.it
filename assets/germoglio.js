/* Germoglio — motore delle pagine (nessun dato inviato a terzi, nessun cookie) */
(function () {
  "use strict";
  var HOLE = /\{\{\s*([\w.$]+)\s*\}\}/g, WHOLE = /^\{\{\s*([\w.$]+)\s*\}\}$/;
  function get(ctx, path) { return path.split(".").reduce(function (o, k) { return o == null ? undefined : o[k]; }, ctx); }
  function sub(str, ctx) { return str.replace(HOLE, function (_, p) { var v = get(ctx, p); return v == null || typeof v === "function" ? "" : String(v); }); }

  var root = null, tpl = null, comp = null, scheduled = false;
  window.DCLogic = function (props) { this.props = props || {}; this.state = {}; };
  window.DCLogic.prototype.setState = function (o) {
    this.state = Object.assign({}, this.state, typeof o === "function" ? o(this.state) : o);
    if (!scheduled) { scheduled = true; Promise.resolve().then(function () { scheduled = false; update(); }); }
  };

  function eventName(attr, el) {
    var n = attr.slice(2).toLowerCase();
    if (n === "change") { var t = (el.getAttribute("type") || "").toLowerCase(); var tag = el.localName; if ((tag === "input" && t !== "checkbox" && t !== "radio") || tag === "textarea") return "input"; }
    return n;
  }

  // Costruisce l'albero virtuale (nodi DOM non collegati) a partire dal template
  function render(node, ctx, out) {
    if (node.nodeType === 3) { out.appendChild(document.createTextNode(sub(node.nodeValue, ctx))); return; }
    if (node.nodeType !== 1) return;
    var tag = node.localName;
    if (tag === "sc-for") {
      var m = WHOLE.exec((node.getAttribute("list") || "").trim()); var list = m ? get(ctx, m[1]) || [] : [];
      var as = node.getAttribute("as") || "item";
      list.forEach(function (it, i) { var c = Object.create(ctx); c[as] = it; c.$index = i; node.childNodes.forEach(function (ch) { render(ch, c, out); }); });
      return;
    }
    if (tag === "sc-if") {
      var mm = WHOLE.exec((node.getAttribute("value") || "").trim());
      if (mm && get(ctx, mm[1])) node.childNodes.forEach(function (ch) { render(ch, ctx, out); });
      return;
    }
    var el = document.createElementNS(node.namespaceURI, node.localName);
    el.__h = {}; el.__p = {};
    Array.prototype.forEach.call(node.attributes, function (a) {
      if (/^hint-/.test(a.name)) return;
      var w = WHOLE.exec(a.value);
      if (/^on[a-z]/i.test(a.name)) { var fn = w ? get(ctx, w[1]) : null; if (typeof fn === "function") el.__h[eventName(a.name, node)] = fn; return; }
      if (w) {
        var val = get(ctx, w[1]);
        if (a.name === "value" || a.name === "checked") { el.__p[a.name] = a.name === "checked" ? !!val : (val == null ? "" : String(val)); if (a.name === "checked") { if (val) el.setAttribute("checked", ""); } else el.setAttribute("value", el.__p.value); return; }
        if (typeof val === "function") return;
        if (val === true) { el.setAttribute(a.name, ""); return; }
        if (val === false || val == null) { if (a.name === "disabled" || a.name === "selected" || a.name === "open") return; el.setAttribute(a.name, ""); return; }
        el.setAttribute(a.name, String(val)); return;
      }
      el.setAttribute(a.name, sub(a.value, ctx));
    });
    var kids = node.content ? node.content.childNodes : node.childNodes;
    kids.forEach(function (ch) { render(ch, ctx, el); });
    out.appendChild(el);
  }

  function bind(el, h) {
    el.__h = h;
    if (!el.__bound) el.__bound = {};
    Object.keys(h).forEach(function (type) {
      if (el.__bound[type]) return;
      el.__bound[type] = true;
      el.addEventListener(type, function (e) { var f = el.__h && el.__h[type]; if (f) f(e); });
    });
  }
  function setProps(el, p) {
    if ("value" in p && el.value !== p.value) el.value = p.value;
    if ("checked" in p && el.checked !== p.checked) el.checked = p.checked;
  }
  // Applica i nodi nuovi all'albero vivo (mantiene focus, testo digitato e stato dei <details>)
  function prepare(n) {
    if (n.nodeType !== 1) return n;
    Array.prototype.forEach.call(n.childNodes, prepare);
    if (n.__h) bind(n, n.__h);
    return n;
  }
  function afterInsert(n) {
    if (n.nodeType !== 1) return;
    if (n.__p) setProps(n, n.__p);
    Array.prototype.forEach.call(n.children, afterInsert);
  }
  function patch(live, next) {
    var a = live.childNodes, b = Array.prototype.slice.call(next.childNodes);
    for (var i = 0; i < b.length; i++) {
      var o = a[i], n = b[i];
      if (!o) { live.appendChild(prepare(n)); afterInsert(n); continue; }
      if (o.nodeType !== n.nodeType || (n.nodeType === 1 && (o.localName !== n.localName || o.namespaceURI !== n.namespaceURI))) { live.replaceChild(prepare(n), o); afterInsert(n); continue; }
      if (n.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
      if (n.nodeType !== 1) continue;
      Array.prototype.slice.call(o.attributes).forEach(function (at) {
        if (!n.hasAttribute(at.name) && !(at.name === "open" && o.localName === "details")) o.removeAttribute(at.name);
      });
      Array.prototype.forEach.call(n.attributes, function (at) { if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value); });
      bind(o, n.__h || {});
      patch(o, n);
      if (n.__p) setProps(o, n.__p);
    }
    while (a.length > b.length) live.removeChild(live.lastChild);
  }
  function update() {
    var vals = {};
    try { vals = comp ? comp.renderVals() : {}; } catch (e) { console.error(e); }
    var frag = document.createElement("div");
    tpl.content.childNodes.forEach(function (ch) { render(ch, vals, frag); });
    patch(root, frag);
  }

  function start() {
    root = document.querySelector("x-dc");
    if (!root) return;
    tpl = document.getElementById("dc-tpl");
    if (!tpl) { tpl = document.createElement("template"); tpl.innerHTML = root.innerHTML; root.innerHTML = ""; }
    var sc = document.querySelector("script[data-dc-script]");
    if (sc) {
      try {
        var C = new Function("DCLogic", sc.textContent + "\n;return typeof Component!=='undefined'?Component:null;")(window.DCLogic);
        if (C) comp = new C({});
      } catch (e) { console.error(e); }
    }
    update();
    document.documentElement.setAttribute("data-ready", "1");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
