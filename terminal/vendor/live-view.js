/* Alpha Hive Live session view (view and navigation only).
 * Shows the trading balance at the top of the Live session tab: XLM, USDC and an approximate
 * USD value for the account in use, read-only from Horizon:
 *   - the bridge bot account (public key from GET /setup/status) when the local bridge answers;
 *   - otherwise the signed-in Alpha Hive account, on its selected network;
 *   - otherwise the account and network the Stellar wallet box is showing (wallet or lookup);
 *   - otherwise a Sign in button.
 * Below it, the start-the-bots controls stay visible. Until the local bridge is reachable and
 * unlocked they are disabled, with a one-line note on how to start it. This file holds no keys,
 * signs nothing, never posts to the bridge, and changes no gate: every order, arm and kill still
 * goes through the existing handlers and the bridge's own checks.
 */
(function () {
  "use strict";
  var HORIZON = { public: "https://horizon.stellar.org", testnet: "https://horizon-testnet.stellar.org" };
  var USDC = { public: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
               testnet: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };
  var POLL_MS = 20000;
  var CONTROLS = ["liveTestnetBtn", "liveConfirm", "liveArmBtn", "liveDisarmBtn", "deskRefresh", "deskCancelAll", "deskKill"];
  var timer = null, seq = 0, px = null, pxAt = 0, lastAcct = "";
  var lastSnap = null;

  function $(id) { return document.getElementById(id); }
  function auth() { return window.G6_AUTH || null; }
  function keys() { return window.AlphaHiveKeySession || null; }
  function liveMode() { return document.body.classList.contains("live-session"); }
  function isPublicSite() { var a = auth(); return !a || !!a.public; }
  function bridgeStatus() { var a = auth(); return a && !a.public && a.status ? a.status() : null; }
  function unlocked() { var a = auth(); return !!(a && !a.public && a.unlocked && a.unlocked()); }
  function net(n) { n = String(n || "").toLowerCase(); return n === "public" || n === "mainnet" || n === "live" ? "public" : "testnet"; }
  function validG(a) { return typeof a === "string" && /^G[A-Z2-7]{55}$/.test(a); }
  function short(a) { return a ? a.slice(0, 6) + "…" + a.slice(-6) : ""; }
  function fmt(n, d) { var v = Number(n); return isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: d == null ? 4 : d }) : "—"; }
  function usd(n) { var v = Number(n); return isFinite(v) ? "$" + v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"; }
  function text(id, t) { var e = $(id); if (e) e.textContent = t; }
  function fetchJson(url, ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, ms || 8000) : null;
    return fetch(url, ctl ? { signal: ctl.signal, cache: "no-store" } : { cache: "no-store" }).then(function (r) {
      if (t) clearTimeout(t);
      if (r.status === 404) return { __missing: true };
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }, function (e) { if (t) clearTimeout(t); throw e; });
  }

  /* Which account the Live session uses right now. */
  function account() {
    var s = bridgeStatus();
    if (s && s.bot_account && validG(s.bot_account.public_key)) {
      return { address: s.bot_account.public_key, network: net(s.bot_account.network || s.stellar_network), source: "bridge" };
    }
    var k = keys();
    if (k && k.isSignedIn && k.isSignedIn() && validG(k.address())) {
      return { address: k.address(), network: net(k.network && k.network()), source: "key" };
    }
    /* Same account and network the Stellar wallet box is showing (connected wallet or looked-up
     * address), so the Live session never disagrees with the box above it. Read-only. */
    var w = window.AlphaHiveStellarWallet;
    if (w && w.getAddress && validG(w.getAddress())) {
      var tb = $("stellarTestnet");
      var wn = tb ? (tb.checked ? "testnet" : "public") : (w.getNetwork ? w.getNetwork() : "public");
      return { address: w.getAddress(), network: wn, source: "wallet" };
    }
    return null;
  }

  function xlmUsd() {
    if (px && Date.now() - pxAt < 60000) return Promise.resolve(px);
    return fetchJson("https://api.exchange.coinbase.com/products/XLM-USD/ticker", 6000).then(function (j) {
      var p = Number(j && j.price); if (!(p > 0)) throw new Error("no price");
      return { price: p, src: "Coinbase" };
    }).catch(function () {
      return fetchJson("https://api.kraken.com/0/public/Ticker?pair=XLMUSD", 6000).then(function (j) {
        var r = j && j.result ? j.result[Object.keys(j.result)[0]] : null;
        var p = Number(r && r.c && r.c[0]); if (!(p > 0)) throw new Error("no price");
        return { price: p, src: "Kraken" };
      });
    }).then(function (v) { px = v; pxAt = Date.now(); return v; }, function () { return null; });
  }

  function readBalances(acct) {
    return fetchJson(HORIZON[acct.network] + "/accounts/" + acct.address, 8000).then(function (j) {
      if (j.__missing) return { funded: false, xlm: 0, usdc: 0 };
      var xlm = 0, usdc = 0, trust = false;
      (j.balances || []).forEach(function (b) {
        if (b.asset_type === "native") xlm = Number(b.balance) || 0;
        else if (b.asset_code === "USDC" && b.asset_issuer === USDC[acct.network]) { usdc = Number(b.balance) || 0; trust = true; }
      });
      return { funded: true, xlm: xlm, usdc: usdc, trust: trust };
    });
  }


  function paintFund(acct) {
    var box = $("lvFund");
    if (!box) return;
    if (!acct) {
      box.hidden = true;
      text("lvFundAddr", "");
      text("lvFundNet", "");
      text("lvCopyStat", "");
      var note = $("lvFundNote");
      if (note) { while (note.firstChild) note.removeChild(note.firstChild); }
      return;
    }
    var netLabel = acct.network === "public" ? "Public" : "Testnet";
    var addrEl = $("lvFundAddr");
    if (!box.hidden && addrEl && addrEl.textContent === acct.address && $("lvFundNet") && $("lvFundNet").textContent === netLabel) return;
    box.hidden = false;
    text("lvFundNet", netLabel);
    if (addrEl) addrEl.textContent = acct.address;
    var note = $("lvFundNote");
    if (!note) return;
    while (note.firstChild) note.removeChild(note.firstChild);
    if (acct.network === "public") {
      note.textContent = "Send XLM from your own wallet to this address. A new account needs at least 2 XLM; about 30 XLM covers the $25 order cap. This is real money.";
    } else {
      note.appendChild(document.createTextNode("Testnet only, no cash value. Fund free with Friendbot: "));
      var link = document.createElement("a");
      var href = "https://friendbot.stellar.org/?addr=" + encodeURIComponent(acct.address);
      link.setAttribute("href", href);
      link.setAttribute("rel", "noopener noreferrer");
      link.setAttribute("target", "_blank");
      link.textContent = href;
      note.appendChild(link);
    }
  }

  function copyAddr() {
    var addrEl = $("lvFundAddr");
    var addr = addrEl ? String(addrEl.textContent || "").trim() : "";
    var stat = $("lvCopyStat");
    function say(t) { if (stat) stat.textContent = t; }
    if (!validG(addr)) { say(""); return; }
    function ok() { say("Copied"); }
    function fallback() {
      try {
        if (window.getSelection && document.createRange && addrEl) {
          var range = document.createRange();
          range.selectNodeContents(addrEl);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          if (document.execCommand("copy")) { ok(); return; }
        }
        var ta = document.createElement("textarea");
        ta.value = addr;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        var copied = document.execCommand("copy");
        document.body.removeChild(ta);
        if (copied) ok(); else say("Select the address and copy it");
      } catch (e) { say("Select the address and copy it"); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(addr).then(ok, fallback);
    } else fallback();
  }

  function paintBalances() {
    var acct = account();
    var box = $("lvBals"), sign = $("lvSignin");
    if (!acct) {
      if (box) box.hidden = true;
      if (sign) sign.hidden = false;
      text("lvAcct", "No account signed in.");
      text("lvStat", "");
      lastAcct = "";
      lastSnap = null;
      paintFund(null);
      notifyWizard();
      return Promise.resolve(null);
    }
    if (box) box.hidden = false;
    if (sign) sign.hidden = true;
    var key = acct.source + ":" + acct.network + ":" + acct.address;
    if (key !== lastAcct) {
      text("lvXlm", "—"); text("lvUsdc", "—"); text("lvUsd", "—");
      lastAcct = key;
      lastSnap = { pending: true, funded: false, xlm: 0, usdc: 0, trust: false, network: acct.network, source: acct.source, address: acct.address, usd: null, xlmUsd: null, priceSrc: "" };
      paintFund(acct);
    } else paintFund(acct);
    var who = acct.source === "bridge" ? "Bridge bot account" : acct.source === "wallet" ? "Wallet box account" : "Alpha Hive account";
    var netTxt = acct.network === "public" ? "Public network (real funds)" : "Testnet";
    var a = $("lvAcct");
    if (a) { a.textContent = who + " · " + short(acct.address) + " · " + netTxt; a.title = acct.address; }
    text("lvStat", "Reading balances from Horizon…");
    var mine = ++seq;
    return Promise.all([readBalances(acct), xlmUsd()]).then(function (r) {
      if (mine !== seq) return null;
      var b = r[0], p = r[1];
      text("lvXlm", fmt(b.xlm) + " XLM");
      text("lvUsdc", fmt(b.usdc) + " USDC");
      var xlmN = Number(b.xlm) || 0, usdcN = Number(b.usdc) || 0;
      var pxN = p && Number(p.price);
      var priced = pxN > 0;
      var wlt = window.AlphaHiveStellarWallet;
      var calc = wlt && wlt.usdValue ? wlt.usdValue({ xlm: xlmN, usdc: usdcN }, priced ? pxN : null) : null;
      var v = calc ? calc.usd : (usdcN + (priced ? xlmN * pxN : 0));
      var haveUsd = !!(calc ? calc.priced : (priced || usdcN > 0));
      if (haveUsd) {
        text("lvUsd", "≈ " + usd(v));
        if (acct.network === "testnet") { var tag = document.createElement("small"); tag.textContent = "testnet, no cash value"; $("lvUsd").appendChild(tag); }
        var usdEl = $("lvUsd");
        if (usdEl) usdEl.title = (priced ? (fmt(xlmN) + " XLM × " + usd(pxN) + " + ") : "") + fmt(usdcN) + " USDC × $1";
      } else text("lvUsd", "USD value unavailable");
      var bits = [];
      if (!b.funded) bits.push("Not funded yet");
      else if (!b.trust) bits.push("No USDC trustline yet.");
      if (acct.network === "testnet" && !b.funded && acct.source !== "bridge") bits.push("This is the Testnet view. For real XLM, untick Testnet in the Stellar wallet box.");
      bits.push("Read-only from Horizon at " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + (p ? " · XLM-USD " + p.price.toFixed(4) + " from " + p.src : "") + ".");
      text("lvStat", bits.join(" "));
      lastSnap = { pending: false, funded: !!b.funded, xlm: b.xlm, usdc: b.usdc, trust: !!b.trust, network: acct.network, source: acct.source, address: acct.address, usd: haveUsd ? v : null, xlmUsd: priced ? pxN : null, priceSrc: p && p.src ? p.src : "" };
      notifyWizard();
      return b;
    }).catch(function () {
      if (mine !== seq) return null;
      text("lvStat", "Could not read balances from Horizon. Retrying shortly.");
      notifyWizard();
      return null;
    });
  }

  /* Read-only balance snapshot for the setup guide. No keys, no posts. */
  function snapshot() {
    if (!lastSnap) return null;
    return {
      pending: !!lastSnap.pending,
      funded: !!lastSnap.funded,
      xlm: Number(lastSnap.xlm) || 0,
      usdc: Number(lastSnap.usdc) || 0,
      trust: !!lastSnap.trust,
      network: lastSnap.network || "testnet",
      source: lastSnap.source || "",
      address: lastSnap.address || "",
      usd: lastSnap.usd == null || !isFinite(Number(lastSnap.usd)) ? null : Number(lastSnap.usd),
      xlmUsd: lastSnap.xlmUsd == null || !isFinite(Number(lastSnap.xlmUsd)) ? null : Number(lastSnap.xlmUsd),
      priceSrc: lastSnap.priceSrc || ""
    };
  }
  function notifyWizard() {
    var w = window.AlphaHiveLiveWizard;
    if (w && typeof w.sync === "function") w.sync();
    if (window.G6_PAINT_ACCOUNT) { try { window.G6_PAINT_ACCOUNT(); } catch (e) {} }
  }

  /* Enable the start-the-bots controls only once the local bridge answers and is unlocked. */
  function gate() {
    if (!liveMode()) return;
    var pub = isPublicSite(), status = bridgeStatus(), on = unlocked();
    var note = $("lvBridgeNote"), un = $("lvUnlockBtn");
    if (note) {
      note.hidden = on;
      if (pub) note.innerHTML = "Bridge not connected: on your computer run <code>python -m bridge</code> and <code>python web/app.py</code>, open <code>http://127.0.0.1:8642/terminal/?mode=live</code>, then Unlock.";
      else if (!status) note.innerHTML = "Bridge not reachable: start it with <code>python -m bridge</code>, then Unlock.";
      else note.innerHTML = "Bridge connected. Unlock to arm, run and use the kill switch.";
    }
    if (un) { un.hidden = on; un.disabled = pub || !status; }
    var box = $("liveArmBox");
    if (box) box.hidden = false;
    if (!on) {
      // Show the controls so the steps are visible, but keep them inert until unlocked.
      ["liveTestnetBtn", "liveConfirmLbl", "liveConfirm", "liveArmBtn", "liveDisarmBtn"].forEach(function (id) { var e = $(id); if (e) e.hidden = false; });
      text("liveArmStat", "Locked · arming needs the local bridge and an unlocked session.");
    }
    CONTROLS.forEach(function (id) { var e = $(id); if (e) e.disabled = !on; });
    if (typeof window.G6_SESS_REPAINT === "function") window.G6_SESS_REPAINT();
  }

  function notifyConvert() {
    if (window.AlphaHiveLiveConvert && typeof AlphaHiveLiveConvert.sync === "function") AlphaHiveLiveConvert.sync();
  }

  function paint() {
    if (!$("liveView")) return;
    subscribe();
    gate();
    if (liveMode()) paintBalances();
    notifyConvert();
    notifyWizard();
  }

  function show() {
    if (!$("liveView")) return;
    var a = auth();
    if (a && !a.public && a.refreshStatus) { a.refreshStatus().then(paint, paint); } else paint();
    if (timer) clearInterval(timer);
    timer = setInterval(function () { if (liveMode()) { paintBalances(); notifyConvert(); } else { clearInterval(timer); timer = null; } }, POLL_MS);
  }

  function init() {
    var sbtn = $("lvSignInBtn");
    if (sbtn) sbtn.onclick = function () { var h = window.G6_HIVE_ACCOUNT; if (h && h.open) h.open({ signin: true }); };
    var copyBtn = $("lvCopyAddr");
    if (copyBtn) copyBtn.onclick = copyAddr;
    var un = $("lvUnlockBtn");
    if (un) un.onclick = function () { var a = auth(); if (a && !a.public) a.openUnlock("Unlock to use Live session. Real funds stay behind the risk guard, kill switch and daily loss stop."); };
    var rb = $("lvRunBtn");
    if (rb) rb.onclick = function () { var sb = $("startSess"); if (sb && !sb.disabled) sb.click(); };
    subscribe();
    /* Repaint right away when the wallet box's Testnet checkbox or account changes. */
    document.addEventListener("change", function (ev) { if (ev.target && ev.target.id === "stellarTestnet" && liveMode()) setTimeout(paint, 50); });
    document.addEventListener("click", function (ev) { var t = ev.target; if (liveMode() && t && t.closest && t.closest("#stellarBox")) setTimeout(paint, 600); });
  }
  var subscribed = false;
  function subscribe() {
    var k = keys();
    if (subscribed || !k || !k.onChange) return;
    subscribed = true;
    try { k.onChange(function () { if (liveMode()) paint(); }); } catch (e) {}
  }

  window.AlphaHiveLiveView = { init: init, show: show, paint: paint, gate: gate, account: account, snapshot: snapshot };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
