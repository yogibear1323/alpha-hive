/* Alpha Hive Live session setup guide.
 * A five-step walkthrough for someone opening /terminal/?mode=live for the first time.
 * It only reads balances and points at the existing Fund, Convert, bot, risk and Arm controls.
 * It never sends, swaps, adds a trustline, arms, starts a round, ticks the real-XLM box,
 * or types the mainnet confirmation phrase. It holds no keys and does not store anything.
 */
(function (factory) {
  var api = factory();
  if (typeof module === "object" && module.exports && typeof window === "undefined") module.exports = api;
  if (typeof window !== "undefined") window.AlphaHiveLiveWizard = api;
})(function () {
  "use strict";

  var BOTS = [
    { key: "scout", name: "Scout" },
    { key: "news", name: "News" },
    { key: "sentiment", name: "Sentiment" },
    { key: "charts", name: "Charts" },
    { key: "risk", name: "Risk" },
    { key: "decision", name: "Queen" }
  ];
  var FOCUS = { fund: "lvFund", trust: "lvConvert", swap: "lvConvert", bots: "", arm: "liveArmBox" };

  var COPY = {
    fund: "Send XLM to the bridge bot account shown in Fund this bot. Stellar keeps a reserve so the account can exist: 1 XLM base, plus 0.5 XLM for each trustline. USDC needs one trustline, so send at least 2 XLM before you swap. Network fees are tiny (the base fee is 0.00001 XLM per operation). The converter also holds back 0.01 XLM so the reserve and the fees are not spent. No memo is needed. On testnet, the Friendbot link in that box is free and has no cash value. On the public network this is real money: send only what you can lose. About 30 XLM leaves room for the $25 order cap after a swap. Copy the address or scan the QR in Fund your account after you unlock. This guide never sends XLM.",
    trust: "USDC is the dollar-like token the bot trades against. The account will not hold USDC until you add a trustline, and that locks about 0.5 XLM as extra reserve. You still own that XLM; it stays in the account. In the Convert box, press Preview USDC trustline, read the note, then press Confirm add USDC trustline. The bridge signs with the bot account. This page never sees the secret key. On the public network, tick “I understand this swaps real XLM” yourself first. This guide will not tick that box and will not submit the trustline.",
    swap: "The bot buys XLM with USDC, so it needs a USDC balance. In the Convert box, type how much XLM to swap or press Use max spendable. Max spendable leaves the 1 XLM base reserve, 0.5 XLM for the trustline, and a 0.01 XLM fee cushion. Press Get quote. Slippage (default 0.5%) is how far the price may move before the swap stops. Read the minimum USDC, then press Confirm convert yourself. On the public network, tick “I understand this swaps real XLM” yourself. This guide never fills the amount, never ticks the box, and never confirms a swap.",
    bots: "Turn each bot ON or OFF. An OFF bot sits out the next round. If Risk is OFF, every round is skipped: Risk is the guard, and the Queen cannot overrule it. The Queen must be ON to open a trade. Cautious is 1% and Standard is 2%. That is the share of the balance the hive’s math may risk. It does not raise the live limits. Live orders stay inside the bridge: at most $25 per order, at most 20% of the USDC balance, only one open offer, and spot only (no leverage and no shorting). If the bot loses $10 since you armed, the kill switch trips and sells the XLM back to USDC. A daily loss stop (default $5) blocks new orders for the rest of the UTC day. The same switches and the 1% and 2% buttons are on each bot card. The Kill switch stays on the page.",
    arm: "Arming is a separate choice from this guide. On testnet, press Arm testnet session. Testnet tokens have no cash value. On the public network, type I UNDERSTAND THIS IS REAL MONEY yourself into the empty box, then press Arm Live session. This guide never types that phrase and never presses Arm. Mainnet also needs ALPHA_HIVE_ALLOW_LIVE=1 on the bridge and a restart; this page cannot turn that on. After the status says armed, press Run live session yourself when you want rounds to start. Nothing starts until you press it. You can press Kill switch at any time."
  };

  var STEPS = [
    { id: "fund", label: "1 Fund", title: "Send XLM to the bot account" },
    { id: "trust", label: "2 Trustline", title: "Add the USDC trustline" },
    { id: "swap", label: "3 Swap", title: "Swap some XLM to USDC" },
    { id: "bots", label: "4 Bots", title: "Choose bots and a risk level" },
    { id: "arm", label: "5 Arm", title: "Arm the session, then start rounds" }
  ];

  function trimNum(n) {
    var v = Number(n);
    if (!isFinite(v)) return "—";
    return v.toFixed(4).replace(/\.?0+$/, "") || "0";
  }

  function readArmed(text) {
    var t = String(text || "");
    if (/kill switch on/i.test(t)) return "killed";
    if (/disarmed/i.test(t)) return "off";
    if (/mainnet live/i.test(t) && /armed/i.test(t)) return "mainnet";
    if (/testnet session armed/i.test(t)) return "testnet";
    return "off";
  }

  function moneyLine(network) {
    return network === "public" ? "on the public network (real money)" : "on testnet (no cash value)";
  }

  function assess(input) {
    input = input || {};
    var known = input.balancesKnown === true;
    var isBot = input.source === "bridge";
    var xlm = Number(input.xlm);
    var usdc = Number(input.usdc);
    if (!isFinite(xlm)) xlm = 0;
    if (!isFinite(usdc)) usdc = 0;
    var network = input.network === "public" ? "public" : "testnet";
    var bots = input.bots || {};
    var riskOn = bots.risk !== false;
    var queenOn = bots.decision !== false;
    var workerOn = ["scout", "news", "sentiment", "charts"].some(function (k) { return bots[k] !== false; });
    var pct = Number(input.riskPct);
    var riskOk = isFinite(pct) && pct >= 0.1 && pct <= 10;
    var fundDone = isBot && known && !!input.funded && xlm > 0;
    var trustDone = fundDone && !!input.trust;
    var swapDone = trustDone && usdc > 0;
    var botsDone = riskOn && queenOn && workerOn && riskOk;
    var armedKind = input.armed === "testnet" || input.armed === "mainnet" || input.armed === "killed" ? input.armed : "off";
    var armDone = armedKind === "testnet" || armedKind === "mainnet";

    var fundStatus;
    if (!isBot) {
      fundStatus = known
        ? "Not yet. Live rounds use the bridge bot account, and this page is showing a different account. On your computer run python -m bridge, then open http://127.0.0.1:8642/terminal/?mode=live."
        : "Not yet. Start the local bridge with python -m bridge and the web app with python web/app.py, open http://127.0.0.1:8642/terminal/?mode=live, then press Unlock. The bot address will appear in Fund this bot.";
    } else if (!known) {
      fundStatus = "Checking Horizon for an XLM deposit…";
    } else if (!fundDone) {
      fundStatus = "Not yet. No XLM has arrived. Copy the address in Fund this bot (or scan the QR in Fund your account) and send at least 2 XLM: 1 XLM base reserve, plus 0.5 XLM for the USDC trustline, with a little left for the 0.00001 XLM network fee.";
    } else {
      fundStatus = "Done. XLM received: " + trimNum(xlm) + " XLM " + moneyLine(network) + ".";
    }

    var trustStatus;
    if (!isBot || !known) {
      trustStatus = "Not yet. The USDC trustline is added on the bridge bot account after it has XLM.";
    } else if (!input.funded || !(xlm > 0)) {
      trustStatus = "Not yet. Fund the bot account with XLM first. A trustline needs the account to exist, and it locks about 0.5 XLM as reserve.";
    } else if (!input.trust) {
      trustStatus = "Not yet. No USDC trustline. Press Preview USDC trustline, then Confirm add USDC trustline."
        + (input.unlocked ? "" : " Press Unlock first.")
        + (network === "public" ? " On the public network, tick “I understand this swaps real XLM” yourself." : "");
    } else {
      trustStatus = "Done. The USDC trustline is on the bot account. About 0.5 XLM stays locked as reserve.";
    }

    var swapStatus;
    if (!trustDone) {
      swapStatus = "Not yet. Add the USDC trustline first, then swap. Leave the 1 XLM base reserve and 0.5 XLM trustline reserve in the account.";
    } else if (!swapDone) {
      swapStatus = "Not yet. USDC balance is 0. Get a quote, then press Confirm convert yourself."
        + (network === "public" ? " Tick “I understand this swaps real XLM” yourself before you confirm." : " Testnet USDC has no cash value.");
    } else {
      swapStatus = "Done. USDC balance: " + trimNum(usdc) + " USDC " + moneyLine(network) + ".";
    }

    var botsStatus;
    if (!riskOn) botsStatus = "Not yet. Risk is OFF, so every round will be skipped. Turn Risk ON.";
    else if (!queenOn) botsStatus = "Not yet. The Queen is OFF, so no new trade will open. Turn the Queen ON.";
    else if (!workerOn) botsStatus = "Not yet. Turn at least one of Scout, News, Sentiment or Charts ON so the Queen has a report to read.";
    else if (!riskOk) botsStatus = "Not yet. Pick Cautious (1%) or Standard (2%). The live caps ($25, 20% of the balance, one open offer) stay in the bridge.";
    else botsStatus = "Done. Risk and the Queen are ON. Hive risk is " + trimNum(pct) + "%. Live caps still apply: $25 per order, 20% of the balance, one open offer, spot only, a $10 drawdown kill, and a daily loss stop (default $5).";

    var armStatus;
    if (armedKind === "killed") {
      armStatus = "Not armed. The kill switch is ON. On this computer run python -m bridge release-kill, then arm again yourself.";
    } else if (armedKind === "mainnet") {
      armStatus = "Done. Mainnet is armed. Real funds are at risk.";
    } else if (armedKind === "testnet") {
      armStatus = "Done. Testnet is armed. Testnet tokens have no cash value.";
    } else {
      armStatus = "Not armed. Live is off, which is the safe default. On testnet press Arm testnet session. On the public network type the phrase yourself, then press Arm Live session. This guide will not do that for you.";
    }
    if (armDone) {
      armStatus += input.running
        ? " Rounds are running. Press Stop when you want them to pause."
        : " Rounds have not started. Press Run live session yourself when you want them to start.";
    }

    var status = { fund: fundStatus, trust: trustStatus, swap: swapStatus, bots: botsStatus, arm: armStatus };
    var done = { fund: fundDone, trust: trustDone, swap: swapDone, bots: botsDone, arm: armDone };
    return {
      steps: STEPS.map(function (s) {
        return { id: s.id, label: s.label, title: s.title, copy: COPY[s.id], done: !!done[s.id], status: status[s.id] };
      })
    };
  }

  var step = 0;
  var skipped = false;
  var didAutoFocus = false;

  function $(id) { return typeof document === "undefined" ? null : document.getElementById(id); }
  function liveMode() { return !!(document.body && document.body.classList.contains("live-session")); }

  function readBots() {
    var out = {};
    BOTS.forEach(function (b) {
      var t = $("tg-" + b.key);
      out[b.key] = t ? t.getAttribute("aria-pressed") !== "false" : true;
    });
    return out;
  }
  function readRunning() {
    var stop = $("stopSess");
    return !!(stop && !stop.disabled);
  }
  function pageInput() {
    var view = window.AlphaHiveLiveView;
    var snap = view && view.snapshot ? view.snapshot() : null;
    var auth = window.G6_AUTH;
    var eff = window.G6_RISK && G6_RISK.eff && G6_RISK.eff();
    return {
      balancesKnown: !!(snap && !snap.pending),
      funded: !!(snap && snap.funded),
      xlm: snap ? snap.xlm : 0,
      usdc: snap ? snap.usdc : 0,
      trust: !!(snap && snap.trust),
      network: snap && snap.network === "public" ? "public" : "testnet",
      source: snap ? snap.source : "",
      bridge: !!(auth && !auth.public && auth.status && auth.status()),
      unlocked: !!(auth && !auth.public && auth.unlocked && auth.unlocked()),
      bots: readBots(),
      riskPct: eff && isFinite(Number(eff.pct)) ? Number(eff.pct) : null,
      armed: readArmed($("liveArmStat") ? $("liveArmStat").textContent : ""),
      running: readRunning()
    };
  }

  function ensureTabs() {
    var list = $("wizSteps");
    if (!list || list.childElementCount) return;
    STEPS.forEach(function (s, i) {
      var li = document.createElement("li");
      var b = document.createElement("button");
      b.type = "button";
      b.className = "wiz-tab";
      b.id = "wizTab-" + s.id;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", "wizPanelBody");
      b.addEventListener("click", function () { go(i, false); });
      var name = document.createElement("span");
      name.className = "wiz-tab-name";
      name.textContent = s.label;
      var mark = document.createElement("span");
      mark.className = "wiz-tab-mark";
      mark.id = "wizMark-" + s.id;
      b.appendChild(name);
      b.appendChild(mark);
      li.appendChild(b);
      list.appendChild(li);
    });
    list.addEventListener("keydown", function (ev) {
      var i = step;
      if (ev.key === "ArrowRight" || ev.key === "ArrowDown") i = Math.min(STEPS.length - 1, step + 1);
      else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") i = Math.max(0, step - 1);
      else if (ev.key === "Home") i = 0;
      else if (ev.key === "End") i = STEPS.length - 1;
      else return;
      ev.preventDefault();
      go(i, true);
    });
  }

  function ensureBots() {
    var row = $("wizBotRow");
    if (!row || row.childElementCount) return;
    BOTS.forEach(function (b) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn ghost sm wiz-bot";
      btn.id = "wizTg-" + b.key;
      btn.addEventListener("click", function () {
        var t = $("tg-" + b.key);
        if (t) t.click();
        sync();
      });
      row.appendChild(btn);
    });
  }

  function paintBots(bots) {
    BOTS.forEach(function (b) {
      var btn = $("wizTg-" + b.key);
      if (!btn) return;
      var on = !bots || bots[b.key] !== false;
      btn.textContent = b.name + (on ? " · ON" : " · OFF");
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function paintRisk() {
    var g = window.G6_RISK && G6_RISK.get && G6_RISK.get();
    var uniform = null;
    if (g) {
      var vals = BOTS.map(function (b) { return g[b.key]; });
      if (vals.length && vals.every(function (v) { return v === vals[0]; })) uniform = vals[0];
    }
    var b1 = $("wizRisk1"), b2 = $("wizRisk2");
    if (b1) b1.setAttribute("aria-pressed", uniform === 1 ? "true" : "false");
    if (b2) b2.setAttribute("aria-pressed", uniform === 2 ? "true" : "false");
  }

  function applyChrome() {
    var panel = $("wizPanel");
    if (panel) panel.hidden = !!skipped;
    var open = $("wizOpen");
    if (open) open.setAttribute("aria-expanded", skipped ? "false" : "true");
  }

  function highlight(id) {
    var nodes = document.querySelectorAll(".wiz-focus");
    for (var i = 0; i < nodes.length; i++) nodes[i].classList.remove("wiz-focus");
    if (skipped || !liveMode()) return;
    var target = FOCUS[id] && $(FOCUS[id]);
    if (target && !target.hidden) target.classList.add("wiz-focus");
  }

  function render() {
    if (!$("liveWizard")) return null;
    ensureTabs();
    ensureBots();
    var input = pageInput();
    var model = assess(input);
    if (step < 0 || step >= model.steps.length) step = 0;
    var s = model.steps[step];
    model.steps.forEach(function (st, i) {
      var tab = $("wizTab-" + st.id);
      var mark = $("wizMark-" + st.id);
      if (tab) {
        tab.setAttribute("aria-selected", i === step ? "true" : "false");
        tab.tabIndex = i === step ? 0 : -1;
      }
      if (mark) {
        mark.textContent = st.done ? "✓ Done" : "To do";
        mark.classList.toggle("is-done", !!st.done);
      }
    });
    var title = $("wizStepTitle");
    if (title) title.textContent = s.title;
    var copy = $("wizCopy");
    if (copy) copy.textContent = s.copy;
    var status = $("wizStatus");
    if (status) status.textContent = s.status;
    var bots = $("wizBots");
    if (bots) bots.hidden = s.id !== "bots";
    paintBots(input.bots);
    paintRisk();
    var back = $("wizBack");
    if (back) back.disabled = step === 0;
    var next = $("wizNext");
    if (next) {
      if (step === STEPS.length - 1) next.setAttribute("aria-label", "Next, move to Arm or Run without pressing it");
      else next.removeAttribute("aria-label");
    }
    var body = $("wizPanelBody");
    if (body) body.setAttribute("aria-labelledby", "wizTab-" + s.id);
    applyChrome();
    highlight(s.id);
    return model;
  }

  function go(i, focusTab) {
    step = i;
    render();
    if (focusTab) {
      var tab = $("wizTab-" + STEPS[i].id);
      if (tab) tab.focus();
    } else {
      var title = $("wizStepTitle");
      if (title) title.focus();
    }
  }

  function focusAction() {
    var input = pageInput();
    var el = null;
    if (input.armed === "testnet" || input.armed === "mainnet") el = $("lvRunBtn");
    else if (input.network === "public") el = $("liveConfirm");
    else el = $("liveTestnetBtn");
    if (el && !el.hidden && !el.disabled) { el.focus(); return; }
    var box = $("liveArmBox");
    if (box && !box.hidden) box.focus();
  }

  function onNext() {
    if (step < STEPS.length - 1) go(step + 1, false);
    else focusAction();
  }
  function onBack() { if (step > 0) go(step - 1, false); }

  function openGuide() {
    skipped = false;
    render();
    var title = $("wizStepTitle");
    if (title) title.focus();
  }
  function skipGuide() {
    skipped = true;
    render();
    var b = $("wizOpen");
    if (b) b.focus();
  }

  function applyRisk(pct) {
    var R = window.G6_RISK;
    if (!R || typeof R.set !== "function") return;
    BOTS.forEach(function (b) { R.set(b.key, String(pct)); });
    sync();
  }

  function sync() {
    var model = render();
    if (!model || skipped || !liveMode() || didAutoFocus) return model;
    didAutoFocus = true;
    if (document.activeElement && document.activeElement !== document.body) return model;
    var title = $("wizStepTitle");
    if (title) title.focus();
    return model;
  }

  function boot() {
    if (!$("liveWizard")) return;
    ensureTabs();
    ensureBots();
    var open = $("wizOpen");
    var skip = $("wizSkip");
    var next = $("wizNext");
    var back = $("wizBack");
    var r1 = $("wizRisk1");
    var r2 = $("wizRisk2");
    if (open) open.addEventListener("click", openGuide);
    if (skip) skip.addEventListener("click", skipGuide);
    if (next) next.addEventListener("click", onNext);
    if (back) back.addEventListener("click", onBack);
    if (r1) r1.addEventListener("click", function () { applyRisk(1); });
    if (r2) r2.addEventListener("click", function () { applyRisk(2); });
    document.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest && ev.target.closest("#liveArmBox, #lvRunBtn, #startSess, #stopSess, #floor");
      if (t) setTimeout(sync, 0);
    });
    var arm = $("liveArmStat");
    if (arm && typeof MutationObserver === "function") {
      new MutationObserver(function () { sync(); }).observe(arm, { childList: true, characterData: true, subtree: true });
    }
    render();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }

  return {
    STEPS: STEPS,
    COPY: COPY,
    BOTS: BOTS,
    assess: assess,
    readArmed: readArmed,
    trimNum: trimNum,
    sync: sync,
    boot: boot,
    openGuide: openGuide,
    skipGuide: skipGuide
  };
});
