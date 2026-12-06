/* Alpha Hive Live session convert (bridge bot account only).
 * Lets you add a USDC trustline and convert XLM to USDC on the local bridge after Unlock,
 * using POST /stellar/trustline and POST /stellar/convert with signer:"bot". This page never
 * sees or sends a secret key. The wallet-box Convert dialog (stellarConvert) is unchanged
 * and still signs with a personal wallet or Alpha Hive key.
 */
(function () {
  "use strict";
  var HORIZON = { public: "https://horizon.stellar.org", testnet: "https://horizon-testnet.stellar.org" };
  var USDC = { public: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
               testnet: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };
  var BASE_RESERVE = 0.5;
  var FEE_CUSHION = 0.01;
  var DEFAULT_SLIPPAGE = 0.5;
  var MIN_SLIPPAGE = 0.1;
  var MAX_SLIPPAGE = 5;
  var FORM = ["lvConvAmt", "lvConvSlip", "lvConvMax", "lvConvTrustPreview", "lvConvTrustGo", "lvConvQuote", "lvConvGo", "lvConvReal"];
  var hz = { key: "", at: 0, data: null };
  var quote = null;
  var seq = 0;

  function $(id) { return document.getElementById(id); }
  function auth() { return window.G6_AUTH || null; }
  function liveMode() { return document.body.classList.contains("live-session"); }
  function unlocked() { var a = auth(); return !!(a && !a.public && a.unlocked && a.unlocked()); }
  function isPublicSite() { var a = auth(); return !a || !!a.public; }
  function bridgeStatus() { var a = auth(); return a && !a.public && a.status ? a.status() : null; }
  function acct() {
    var v = window.AlphaHiveLiveView;
    return v && v.account ? v.account() : null;
  }
  function text(id, t) { var e = $(id); if (e) e.textContent = t; }
  function formatHorizonSubmitError(err) {
    var W = window.AlphaHiveStellarWallet;
    if (W && typeof W.formatHorizonSubmitError === "function") return W.formatHorizonSubmitError(err);
    var raw = "";
    if (typeof err === "string") raw = err;
    else if (err) raw = err.detail || err.message || err.reason || "";
    raw = String(raw || "").trim();
    var codes = err && (err.result_codes || err.codes || (err.body && (err.body.result_codes || err.body.codes)));
    var tx = codes && codes.transaction;
    var ops = codes && (codes.operations || []);
    if (!Array.isArray(ops)) ops = ops ? [ops] : [];
    if (!tx && !ops.length) return raw || "The request failed.";
    var hints = {
      op_no_trust: "This account has no official USDC trustline. Add a USDC trustline first.",
      op_too_few_offers: "There is not enough liquidity on this path. Try a smaller amount, wait a moment, or raise slippage slightly and get a new quote.",
      op_under_dest_min: "The path moved past your minimum received. Raise slippage slightly and get a new quote, or try again.",
      tx_insufficient_fee: "The network fee was too low. Wait a moment and try again.",
      tx_bad_seq: "The account sequence changed. Try again.",
      op_underfunded: "The account does not have enough XLM after reserves.",
      op_line_full: "The USDC trustline is at its limit.",
      tx_bad_auth: "The signature was not accepted for this network. Check you are on Public or Testnet as intended.",
      tx_too_late: "The transaction expired before it was submitted. Try again."
    };
    var parts = [];
    if (tx) parts.push("Horizon code: " + tx);
    if (ops.length) parts.push("Operation: " + ops.join(", "));
    var msg = parts.join(". ") + ".";
    var used = [];
    function add(code) { var h = hints[code]; if (h && used.indexOf(h) < 0) used.push(h); }
    if (tx) add(tx);
    for (var i = 0; i < ops.length; i++) add(ops[i]);
    if (used.length) msg += " " + used.join(" ");
    if (raw && msg.indexOf(raw) < 0) msg += " Raw: " + raw;
    return msg;
  }
  function showStatError(e) {
    text("lvConvStat", formatHorizonSubmitError(e) || "The request failed.");
  }
  function call(path, body) {
    var a = auth();
    if (!a || !a.call) return Promise.reject(new Error("The local bridge is not connected."));
    return a.call(path, { method: "POST", body: JSON.stringify(body) }).then(function (j) {
      if (j && j.ok === false) {
        var err = new Error((j.detail || j.error || "The request failed."));
        err.result_codes = j.result_codes || j.codes;
        err.codes = err.result_codes;
        err.detail = j.detail || j.error;
        err.body = j;
        throw err;
      }
      return j;
    });
  }
  function slippageValue() {
    var inp = $("lvConvSlip");
    var n = inp ? Number(inp.value) : DEFAULT_SLIPPAGE;
    return n;
  }
  function slippageOk(n) {
    return typeof n === "number" && isFinite(n) && n >= MIN_SLIPPAGE && n <= MAX_SLIPPAGE;
  }
  function clearQuote(reason) {
    quote = null;
    showQuote(null);
    updateConfirm(acct(), currentInfo(), true);
    if (reason) text("lvConvStat", reason);
  }
  function fmtAmt(n, d) {
    var v = Number(n);
    if (!isFinite(v) || v < 0) return "";
    var s = v.toFixed(d == null ? 7 : d);
    s = s.replace(/\.?0+$/, "");
    return s || "0";
  }
  function spendable(info) {
    if (!info || !info.funded) return 0;
    var sub = Number(info.subentry_count);
    if (!isFinite(sub)) sub = info.trust ? 1 : 0;
    var sponsoring = Number(info.num_sponsoring) || 0;
    var sponsored = Number(info.num_sponsored) || 0;
    var entries = 2 + sub + sponsoring - sponsored;
    if (entries < 0) entries = 0;
    var reserve = entries * BASE_RESERVE;
    var sell = Number(info.selling) || 0;
    var s = Number(info.xlm) - sell - reserve - FEE_CUSHION;
    return s > 0 ? s : 0;
  }
  function txHash(j) {
    var r = j && j.result != null ? j.result : j;
    var h = (r && (r.hash || r.tx_hash || r.id)) || (j && (j.tx_hash || j.hash)) || "";
    h = String(h).toLowerCase();
    return /^[0-9a-f]{64}$/.test(h) ? h : "";
  }
  function txLink(j, network) {
    var u = j && (j.tx_link || j.link);
    if (typeof u === "string" && /^https:\/\/stellar\.expert\/explorer\/(testnet|public)\/tx\/[0-9a-f]{64}$/.test(u)) return u;
    var h = txHash(j);
    var net = network === "public" ? "public" : "testnet";
    return h ? "https://stellar.expert/explorer/" + net + "/tx/" + h : "";
  }
  function setTx(j, network) {
    var box = $("lvConvTx");
    if (!box) return;
    while (box.firstChild) box.removeChild(box.firstChild);
    var url = txLink(j, network);
    if (!url) return;
    var a = document.createElement("a");
    a.setAttribute("href", url);
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
    a.textContent = url;
    box.appendChild(a);
  }
  function clearTx() {
    var box = $("lvConvTx");
    if (box) { while (box.firstChild) box.removeChild(box.firstChild); }
  }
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
  function readAccount(a) {
    var key = a.network + ":" + a.address;
    if (hz.key === key && hz.data && Date.now() - hz.at < 8000) return Promise.resolve(hz.data);
    return fetchJson(HORIZON[a.network] + "/accounts/" + a.address, 8000).then(function (j) {
      var info;
      if (j.__missing) info = { funded: false, xlm: 0, usdc: 0, trust: false, subentry_count: 0, selling: 0 };
      else {
        var xlm = 0, usdc = 0, trust = false, selling = 0;
        (j.balances || []).forEach(function (b) {
          if (b.asset_type === "native") { xlm = Number(b.balance) || 0; selling = Number(b.selling_liabilities) || 0; }
          else if (b.asset_code === "USDC" && b.asset_issuer === USDC[a.network]) { usdc = Number(b.balance) || 0; trust = true; }
        });
        var sub = j.subentry_count;
        if (sub == null || sub === "") {
          sub = (j.balances || []).filter(function (b) { return b.asset_type !== "native"; }).length;
        } else sub = Number(sub) || 0;
        info = { funded: true, xlm: xlm, usdc: usdc, trust: trust, selling: selling,
          subentry_count: sub,
          num_sponsoring: Number(j.num_sponsoring) || 0,
          num_sponsored: Number(j.num_sponsored) || 0 };
      }
      hz = { key: key, at: Date.now(), data: info };
      return info;
    });
  }
  function invalidate() { hz = { key: "", at: 0, data: null }; }
  function setDisabled(on, reason) {
    FORM.forEach(function (id) {
      var e = $(id);
      if (!e) return;
      if (id === "lvConvReal") return;
      e.disabled = !!on;
    });
    var gate = $("lvConvGate");
    if (gate) { gate.hidden = !on || !reason; if (on) gate.textContent = reason || ""; }
  }
  function showQuote(q) {
    var box = $("lvConvQuoteBox");
    if (!box) return;
    if (!q) { box.hidden = true; text("lvConvOut", "—"); text("lvConvMin", "—"); return; }
    box.hidden = false;
    var dest = q.dest_amount || q.destination_amount;
    var min = q.dest_min;
    text("lvConvOut", dest != null ? fmtAmt(dest) + " USDC" : "—");
    text("lvConvMin", min != null ? fmtAmt(min) + " USDC" : "—");
    var lab = $("lvConvMinLabel");
    var slip = q.slippage_pct != null ? q.slippage_pct : slippageValue();
    if (lab && slippageOk(Number(slip))) lab.textContent = "Minimum received (" + fmtAmt(slip, 1) + "% slippage)";
    else if (lab) lab.textContent = "Minimum received";
  }
  function updateConfirm(a, info, enabled) {
    var go = $("lvConvGo");
    var real = $("lvConvReal");
    var wrap = $("lvConvRealWrap");
    var isPub = a && a.network === "public";
    if (wrap) wrap.hidden = !isPub;
    if (real && !isPub) real.checked = false;
    var ok = !!(enabled && info && info.funded && info.trust && quote);
    if (isPub) ok = ok && real && real.checked;
    if (go) go.disabled = !ok;
  }
  function refreshBalances() {
    if (window.AlphaHiveLiveView && AlphaHiveLiveView.paint) AlphaHiveLiveView.paint();
  }

  function sync() {
    var box = $("lvConvert");
    if (!box) return;
    if (!liveMode()) { box.hidden = true; return; }
    var a = acct();
    var isBridge = !!(a && a.source === "bridge");
    box.hidden = !isBridge;
    var realWrap = $("lvConvRealWrap");
    if (realWrap) realWrap.hidden = !(isBridge && a && a.network === "public");
    if (!isBridge) {
      setDisabled(true, "");
      showQuote(null);
      quote = null;
      return;
    }
    if (isPublicSite() || !bridgeStatus()) {
      setDisabled(true, "Start the local bridge to convert the bot account’s XLM to USDC.");
      quote = null; showQuote(null);
      return;
    }
    if (!unlocked()) {
      setDisabled(true, "Unlock the local session to convert the bot account’s XLM to USDC.");
      quote = null; showQuote(null);
      return;
    }
    var mine = ++seq;
    readAccount(a).then(function (info) {
      if (mine !== seq) return;
      applyInfo(a, info);
    }, function () {
      if (mine !== seq) return;
      setDisabled(true, "Could not read the bot account from Horizon. Try again shortly.");
    });
  }

  function applyInfo(a, info) {
    var trustBox = $("lvConvTrust");
    if (trustBox) trustBox.hidden = !!(info && info.funded && info.trust);
    var goT = $("lvConvTrustGo");
    if (goT && (!info || info.trust)) goT.hidden = true;
    if (!info || !info.funded) {
      setDisabled(true, "Fund the bot account before converting.");
      text("lvConvSpendable", "");
      quote = null; showQuote(null);
      return;
    }
    var max = spendable(info);
    text("lvConvSpendable", "Spendable: " + fmtAmt(max) + " XLM (leaves the 1 XLM account reserve, 0.5 XLM per entry, and a 0.01 XLM fee buffer).");
    setDisabled(false, "");
    var amt = $("lvConvAmt"), slip = $("lvConvSlip"), maxBtn = $("lvConvMax"), qp = $("lvConvQuote"), tp = $("lvConvTrustPreview");
    if (amt) amt.disabled = !info.trust;
    if (slip) slip.disabled = !info.trust;
    if (maxBtn) maxBtn.disabled = !info.trust;
    if (qp) qp.disabled = !info.trust;
    if (tp) tp.disabled = !!info.trust;
    if (!info.trust) {
      quote = null; showQuote(null);
    }
    updateConfirm(a, info, true);
  }

  function currentInfo() { return hz.data; }

  function useMax() {
    var info = currentInfo();
    var inp = $("lvConvAmt");
    if (!inp || !info) return;
    inp.value = fmtAmt(spendable(info));
    quote = null; showQuote(null);
    updateConfirm(acct(), info, true);
    text("lvConvStat", "Amount set to max spendable XLM.");
  }

  function amountValue() {
    var inp = $("lvConvAmt");
    var n = inp ? Number(inp.value) : NaN;
    return n;
  }

  function getQuote() {
    var a = acct();
    var info = currentInfo();
    var n = amountValue();
    var max = spendable(info);
    clearTx();
    if (!(n > 0)) { text("lvConvStat", "Enter an XLM amount greater than zero."); return; }
    if (!info || !info.trust) { text("lvConvStat", "Add a USDC trustline first."); return; }
    if (n > max + 1e-8) { text("lvConvStat", "That amount is above the spendable XLM. Use max spendable so the reserve stays in the account."); return; }
    var slip = slippageValue();
    if (!slippageOk(slip)) { text("lvConvStat", "Slippage must be between " + MIN_SLIPPAGE + "% and " + MAX_SLIPPAGE + "%."); return; }
    var send = fmtAmt(n);
    text("lvConvStat", "Getting a quote…");
    quote = null; showQuote(null); updateConfirm(a, info, true);
    call("/stellar/convert", { direction: "xlm_to_usdc", send_amount: send, slippage_pct: slip, signer: "bot", confirm: false })
      .then(function (j) {
        if (!j || j.ok === false) throw new Error((j && (j.detail || j.error)) || "Quote failed.");
        quote = { send_amount: send, dest_amount: j.dest_amount || j.destination_amount, dest_min: j.dest_min, slippage_pct: slip, raw: j };
        showQuote(quote);
        updateConfirm(a, info, true);
        text("lvConvStat", "Quote ready at " + fmtAmt(slip, 1) + "% slippage. Review the expected USDC and minimum received, then confirm.");
      })
      .catch(function (e) { showStatError(e); });
  }

  function confirmConvert() {
    var a = acct();
    var info = currentInfo();
    var go = $("lvConvGo");
    if (!quote || !a || (go && go.disabled)) return;
    var real = $("lvConvReal");
    if (a.network === "public" && !(real && real.checked)) {
      text("lvConvStat", "On Public, tick “I understand this swaps real XLM” before confirming.");
      return;
    }
    text("lvConvStat", a.network === "public" ? "Submitting the swap of real XLM…" : "Submitting the convert…");
    if (go) go.disabled = true;
    call("/stellar/convert", { direction: "xlm_to_usdc", send_amount: quote.send_amount, slippage_pct: quote.slippage_pct, signer: "bot", confirm: true })
      .then(function (j) {
        if (j && j.preview && !j.submitted) {
          text("lvConvStat", "The bridge prepared this swap but did not submit it. On Public, arm Live session first, then confirm again.");
          updateConfirm(a, info, true);
          return;
        }
        if (j && j.submitted === false && !j.ok) throw new Error((j && j.error) || "Convert did not submit.");
        var msg = "Converted " + quote.send_amount + " XLM to USDC.";
        if (j && j.submitted) msg = "Convert submitted. " + msg;
        text("lvConvStat", msg);
        setTx(j, a.network);
        quote = null; showQuote(null);
        invalidate();
        refreshBalances();
        sync();
      })
      .catch(function (e) {
        showStatError(e);
        updateConfirm(a, info, true);
      });
  }

  function previewTrust() {
    var a = acct();
    text("lvConvStat", "Preparing the USDC trustline…");
    clearTx();
    call("/stellar/trustline", { signer: "bot", confirm: false })
      .then(function (j) {
        var go = $("lvConvTrustGo");
        if (go) { go.hidden = false; go.disabled = false; }
        var extra = a && a.network === "public" ? " This uses real XLM on Public (about 0.5 XLM stays locked as reserve)." : "";
        text("lvConvStat", "Ready to add a USDC trustline to the bot account." + extra + " Confirm to submit.");
      })
      .catch(function (e) { showStatError(e); });
  }

  function confirmTrust() {
    var a = acct();
    if (a && a.network === "public") {
      var real = $("lvConvReal");
      if (!(real && real.checked)) {
        var wrap = $("lvConvRealWrap");
        if (wrap) wrap.hidden = false;
        text("lvConvStat", "On Public, tick “I understand this swaps real XLM” before adding a trustline. A trustline locks about 0.5 XLM as reserve.");
        return;
      }
    }
    var go = $("lvConvTrustGo");
    if (go) go.disabled = true;
    text("lvConvStat", "Adding the USDC trustline…");
    call("/stellar/trustline", { signer: "bot", confirm: true })
      .then(function (j) {
        if (j && j.preview && !j.submitted) {
          text("lvConvStat", "The bridge prepared the trustline but did not submit it. On Public, arm Live session first, then confirm again.");
          if (go) go.disabled = false;
          return;
        }
        text("lvConvStat", "USDC trustline added. You can get a convert quote now.");
        setTx(j, a && a.network);
        invalidate();
        refreshBalances();
        sync();
      })
      .catch(function (e) {
        showStatError(e);
        if (go) go.disabled = false;
      });
  }

  function init() {
    var max = $("lvConvMax"); if (max) max.onclick = useMax;
    var q = $("lvConvQuote"); if (q) q.onclick = getQuote;
    var go = $("lvConvGo"); if (go) go.onclick = confirmConvert;
    var tp = $("lvConvTrustPreview"); if (tp) tp.onclick = previewTrust;
    var tg = $("lvConvTrustGo"); if (tg) tg.onclick = confirmTrust;
    var amt = $("lvConvAmt");
    if (amt) amt.addEventListener("input", function () { clearQuote(""); });
    var slip = $("lvConvSlip");
    if (slip) {
      if (!slip.value) slip.value = String(DEFAULT_SLIPPAGE);
      slip.addEventListener("input", function () { clearQuote("Slippage changed. Get a new quote."); });
      slip.addEventListener("change", function () { clearQuote("Slippage changed. Get a new quote."); });
    }
    var real = $("lvConvReal");
    if (real) real.addEventListener("change", function () { updateConfirm(acct(), currentInfo(), true); });
  }

  window.AlphaHiveLiveConvert = { init: init, sync: sync, formatHorizonSubmitError: formatHorizonSubmitError };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
