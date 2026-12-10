/**
 * Setup guide on /terminal/?mode=live.
 * Run: node --test tests/test_live_wizard.js
 * State tests always run. The browser part needs Playwright and is skipped otherwise.
 * Every network call is answered locally. Nothing is sent to mainnet.
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const wiz = require("../terminal/vendor/live-wizard.js");

const ROOT = path.join(__dirname, "..", "terminal");
const src = fs.readFileSync(path.join(ROOT, "vendor", "live-wizard.js"), "utf8");
const page = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

function bots(over) {
  return Object.assign({ scout: true, news: true, sentiment: true, charts: true, risk: true, decision: true }, over || {});
}
function input(over) {
  return Object.assign({
    balancesKnown: true, funded: true, xlm: 25, usdc: 0, trust: false,
    network: "testnet", source: "bridge", unlocked: true,
    bots: bots(), riskPct: 1, armed: "off", running: false,
  }, over || {});
}
function step(model, id) { return model.steps.find((s) => s.id === id); }

describe("setup guide state", () => {
  it("has five steps in beginner order", () => {
    const model = wiz.assess(input());
    assert.deepEqual(model.steps.map((s) => s.id), ["fund", "trust", "swap", "bots", "arm"]);
    assert.equal(model.steps.length, 5);
  });

  it("marks XLM received only for a funded bridge bot", () => {
    const ok = step(wiz.assess(input({ xlm: 12.5 })), "fund");
    assert.equal(ok.done, true);
    assert.match(ok.status, /Done\. XLM received: 12\.5 XLM/);
    assert.match(ok.status, /testnet \(no cash value\)/);
    const dust = step(wiz.assess(input({ funded: true, xlm: 0 })), "fund");
    assert.equal(dust.done, false);
    assert.match(dust.status, /1 XLM base reserve/);
    assert.match(dust.status, /0\.5 XLM/);
    const wallet = step(wiz.assess(input({ source: "wallet", xlm: 100, trust: true, usdc: 40 })), "fund");
    assert.equal(wallet.done, false);
    assert.match(wallet.status, /bridge bot/);
    const pending = step(wiz.assess(input({ balancesKnown: false, source: "bridge" })), "fund");
    assert.equal(pending.done, false);
    assert.match(pending.status, /Checking Horizon/);
    const offline = step(wiz.assess(input({ source: "", balancesKnown: false })), "fund");
    assert.match(offline.status, /python -m bridge/);
    assert.match(offline.status, /127\.0\.0\.1:8642\/terminal\/\?mode=live/);
  });

  it("requires the trustline before the swap can be done, and USDC before the swap check", () => {
    const noTrust = wiz.assess(input({ trust: false, usdc: 0 }));
    assert.equal(step(noTrust, "trust").done, false);
    assert.match(step(noTrust, "trust").status, /No USDC trustline/);
    assert.equal(step(noTrust, "swap").done, false);
    const locked = step(wiz.assess(input({ trust: false, unlocked: false })), "trust");
    assert.match(locked.status, /Press Unlock first/);
    const pub = step(wiz.assess(input({ trust: false, network: "public" })), "trust");
    assert.match(pub.status, /I understand this swaps real XLM/);
    const trusted = wiz.assess(input({ trust: true, usdc: 0 }));
    assert.equal(step(trusted, "trust").done, true);
    assert.match(step(trusted, "trust").status, /0\.5 XLM stays locked/);
    assert.equal(step(trusted, "swap").done, false);
    assert.match(step(trusted, "swap").status, /USDC balance is 0/);
    const swapped = step(wiz.assess(input({ trust: true, usdc: 10.5, network: "public" })), "swap");
    assert.equal(swapped.done, true);
    assert.match(swapped.status, /USDC balance: 10\.5 USDC/);
    assert.match(swapped.status, /real money/);
    const unfundedTrust = step(wiz.assess(input({ funded: false, xlm: 0, trust: true, usdc: 5 })), "trust");
    assert.equal(unfundedTrust.done, false);
  });

  it("checks bots only when Risk, the Queen, a worker and a risk percent are set", () => {
    assert.equal(step(wiz.assess(input()), "bots").done, true);
    assert.match(step(wiz.assess(input()), "bots").status, /\$25 per order/);
    assert.match(step(wiz.assess(input()), "bots").status, /20%/);
    assert.match(step(wiz.assess(input()), "bots").status, /one open offer/);
    assert.match(step(wiz.assess(input()), "bots").status, /\$10/);
    assert.match(step(wiz.assess(input()), "bots").status, /daily loss stop/);
    assert.equal(step(wiz.assess(input({ bots: bots({ risk: false }) })), "bots").done, false);
    assert.match(step(wiz.assess(input({ bots: bots({ risk: false }) })), "bots").status, /Risk is OFF/);
    assert.equal(step(wiz.assess(input({ bots: bots({ decision: false }) })), "bots").done, false);
    assert.match(step(wiz.assess(input({ bots: bots({ decision: false }) })), "bots").status, /Queen is OFF/);
    assert.equal(step(wiz.assess(input({ bots: bots({ scout: false, news: false, sentiment: false, charts: false }) })), "bots").done, false);
    assert.equal(step(wiz.assess(input({ riskPct: 0 })), "bots").done, false);
    assert.equal(step(wiz.assess(input({ riskPct: 11 })), "bots").done, false);
    assert.equal(step(wiz.assess(input({ riskPct: 2 })), "bots").done, true);
    assert.match(step(wiz.assess(input({ riskPct: 2 })), "bots").status, /Hive risk is 2%/);
  });

  it("checks arm only for a deliberate testnet or mainnet arm, and never treats kill or disarm as armed", () => {
    assert.equal(step(wiz.assess(input()), "arm").done, false);
    assert.match(step(wiz.assess(input()), "arm").status, /will not do that for you/);
    const testnet = step(wiz.assess(input({ armed: "testnet", running: false })), "arm");
    assert.equal(testnet.done, true);
    assert.match(testnet.status, /Testnet is armed/);
    assert.match(testnet.status, /have not started/);
    const running = step(wiz.assess(input({ armed: "testnet", running: true })), "arm");
    assert.match(running.status, /Rounds are running/);
    const main = step(wiz.assess(input({ armed: "mainnet", network: "public" })), "arm");
    assert.equal(main.done, true);
    assert.match(main.status, /Real funds are at risk/);
    const killed = step(wiz.assess(input({ armed: "killed" })), "arm");
    assert.equal(killed.done, false);
    assert.match(killed.status, /release-kill/);
  });

  it("reads arm status text without treating a disarm as armed", () => {
    assert.equal(wiz.readArmed("Testnet session armed."), "testnet");
    assert.equal(wiz.readArmed("Testnet session armed · network testnet"), "testnet");
    assert.equal(wiz.readArmed("MAINNET Live session armed. Real funds are at risk."), "mainnet");
    assert.equal(wiz.readArmed("MAINNET Live armed · network public"), "mainnet");
    assert.equal(wiz.readArmed("Live disarmed."), "off");
    assert.equal(wiz.readArmed("Kill switch ON. Live disarmed."), "killed");
    assert.equal(wiz.readArmed("Locked · arming needs the local bridge and an unlocked session."), "off");
    assert.equal(wiz.readArmed("Live is off. Demo is the default. · network testnet"), "off");
  });

  it("explains the reserve, the fees and the live caps in the step copy", () => {
    const model = wiz.assess(input());
    const all = model.steps.map((s) => s.copy).join("\n");
    assert.match(all, /1 XLM base/);
    assert.match(all, /0\.5 XLM for each trustline/);
    assert.match(all, /0\.00001 XLM/);
    assert.match(all, /0\.01 XLM/);
    assert.match(all, /\$25 per order/);
    assert.match(all, /20% of the USDC balance/);
    assert.match(all, /one open offer/);
    assert.match(all, /spot only/);
    assert.match(all, /\$10/);
    assert.match(all, /daily loss stop \(default \$5\)/);
    assert.match(wiz.COPY.arm, /I UNDERSTAND THIS IS REAL MONEY/);
    assert.match(wiz.COPY.swap, /I understand this swaps real XLM/);
    assert.match(wiz.COPY.swap, /never ticks the box/);
    assert.match(wiz.COPY.arm, /never types that phrase/);
  });
});

describe("setup guide source", () => {
  it("is wired into the terminal page and does not arm, convert, store, or pre-fill", () => {
    assert.match(page, /vendor\/live-wizard\.js/);
    assert.match(page, /id="liveWizard"/);
    assert.match(page, /id="wizSkip"/);
    assert.match(page, /id="wizOpen"/);
    assert.match(page, /id="wizNext"/);
    assert.match(page, /id="wizStatus"[^>]*aria-live="polite"/);
    assert.doesNotMatch(src, /liveConfirm\.value/);
    assert.doesNotMatch(src, /lvConvReal\.checked\s*=/);
    assert.doesNotMatch(src, /\/stellar\/(mode|convert|trustline|kill|orders)/);
    assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|\.secret\b|innerHTML/);
    assert.doesNotMatch(src, /\.value\s*=/);
    const clicks = src.match(/\.click\s*\(\s*\)/g) || [];
    assert.deepEqual(clicks, [".click()"]);
    assert.match(src, /\$\("tg-" \+ b\.key\)/);
  });
});

function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_DIR && path.join(process.env.PLAYWRIGHT_DIR, "playwright"), "playwright", "/workspace/pw/node_modules/playwright"].filter(Boolean);
  for (const t of tries) { try { return require(t); } catch (e) {} }
  return null;
}
function chromiumPath() {
  if (process.env.PW_CHROMIUM) return process.env.PW_CHROMIUM;
  const base = path.join(process.env.HOME || "", ".cache", "ms-playwright");
  try {
    for (const d of fs.readdirSync(base).sort().reverse()) {
      const p = path.join(base, d, "chrome-headless-shell-linux64", "chrome-headless-shell");
      if (d.startsWith("chromium_headless_shell") && fs.existsSync(p)) return p;
    }
  } catch (e) {}
  return undefined;
}
const PW = loadPlaywright();
const SITE = "https://yogibear1323.github.io/alpha-hive/terminal/";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };

describe("setup guide in the browser", { skip: PW ? false : "playwright not installed" }, () => {
  let browser;
  before(async () => { browser = await PW.chromium.launch({ executablePath: chromiumPath() }); });
  after(async () => { if (browser) await browser.close(); });

  function botKey() {
    return "GBLGEMGXQ7EXAMPLEBOTACCOUNTAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".slice(0, 56).replace(/[^A-Z2-7]/g, "A");
  }
  async function open(query, opts) {
    opts = opts || {};
    const base = opts.base || SITE;
    const context = await browser.newContext({
      bypassCSP: true,
      viewport: { width: opts.width || 1280, height: opts.height || 900 },
    });
    const pg = await context.newPage();
    const seen = { posts: [], errors: [] };
    pg.on("pageerror", (e) => seen.errors.push(e.message));
    await pg.route("**/*", (route) => {
      const u = new URL(route.request().url());
      const pre = new URL(base).pathname;
      if (u.origin === new URL(base).origin && u.pathname.startsWith(pre)) {
        let rel = u.pathname.slice(pre.length) || "index.html";
        const f = path.join(ROOT, rel);
        if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
        return route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) });
      }
      if (/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) {
        if (opts.bridge) return opts.bridge(route, u, seen);
        return route.abort();
      }
      if ((u.hostname === "horizon-testnet.stellar.org" || u.hostname === "horizon.stellar.org") && u.pathname.startsWith("/accounts/")) {
        if (opts.horizonMissing) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ status: 404 }) });
        const issuer = u.hostname === "horizon.stellar.org"
          ? "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
          : "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
        const bals = [{ asset_type: "native", balance: opts.xlm || "25.0000000" }];
        if (opts.horizonTrust !== false) bals.unshift({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: issuer, balance: opts.usdc || "10.0000000" });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ balances: bals, subentry_count: bals.length - 1 }) });
      }
      if (u.hostname === "api.exchange.coinbase.com" && u.pathname === "/products/XLM-USD/ticker") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ price: "0.2500" }) });
      }
      if (u.hostname.endsWith("stellar.org") || u.hostname.endsWith("coinbase.com") || u.hostname.endsWith("kraken.com")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      }
      return route.abort();
    });
    await pg.goto(base + (query || ""));
    await pg.waitForFunction(() => !!window.AlphaHiveLiveWizard && !!window.AlphaHiveLiveView);
    return { page: pg, seen };
  }
  function bridgeFor(network, seen) {
    const BOT = botKey();
    return (route, u) => {
      const j = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
      let body = {};
      try { body = route.request().postData() ? JSON.parse(route.request().postData()) : {}; } catch (e) {}
      if (route.request().method() === "POST") seen.posts.push({ path: u.pathname, body });
      if (u.pathname === "/setup/status") return j({ ok: true, passphrase_set: true, bot_account: { public_key: BOT, network }, stellar_network: network, session_idle_seconds: 900 });
      if (u.pathname === "/unlock") return j({ token: "t", expires_in: 900 });
      if (u.pathname === "/session") return j({ bot_account: { public_key: BOT }, stellar_network: network });
      if (u.pathname === "/stellar/account") return j({ funded: true, xlm: "25", usdc: "0", has_usdc_trustline: false });
      if (u.pathname === "/stellar/orders") return j({ mode: "OFF", network, orders: [], fills: [], open_offers: [], positions: [] });
      if (u.pathname === "/stellar/mode") return j({ ok: true, mode: body.mode || "OFF" });
      return j({});
    };
  }
  async function unlock(pg) {
    await pg.waitForFunction(() => /Bridge bot account/.test(document.getElementById("lvAcct").textContent), null, { timeout: 10000 });
    await pg.click("#lvUnlockBtn");
    await pg.fill("#unlockPass", "pass");
    await pg.click("#unlockGo");
    await pg.waitForFunction(() => !document.getElementById("deskKill").disabled, null, { timeout: 5000 });
  }

  it("opens on ?mode=live with skip and reopen, and Next moves before a step is done", async () => {
    const { page: pg, seen } = await open("?mode=live");
    await pg.waitForFunction(() => document.body.classList.contains("live-session"));
    assert.equal(await pg.isVisible("#liveWizard"), true);
    assert.equal(await pg.isVisible("#wizSkip"), true);
    assert.equal(await pg.isVisible("#wizOpen"), true);
    assert.equal(await pg.isVisible("#wizPanel"), true);
    assert.equal(await pg.locator(".wiz-tab").count(), 5);
    assert.match(await pg.textContent("#wizCopy"), /1 XLM base/);
    assert.match(await pg.textContent("#wizStatus"), /Not yet/);
    await pg.click("#wizNext");
    await pg.waitForFunction(() => /Add the USDC trustline/.test(document.getElementById("wizStepTitle").textContent));
    assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "wizStepTitle");
    assert.deepEqual(seen.errors, []);
    await pg.context().close();
  });

  it("skips and reopens without hiding the live controls, and arrow keys move the steps", async () => {
    const { page: pg, seen } = await open("?mode=live");
    await pg.waitForFunction(() => document.body.classList.contains("live-session"));
    await pg.click("#wizSkip");
    assert.equal(await pg.isVisible("#wizPanel"), false);
    assert.equal(await pg.isVisible("#wizSkip"), true);
    assert.equal(await pg.isVisible("#wizOpen"), true);
    assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "wizOpen");
    for (const id of ["lvUnlockBtn", "lvRunBtn", "liveTestnetBtn", "deskKill"]) {
      assert.equal(await pg.isVisible("#" + id), true, id);
    }
    await pg.click("#wizOpen");
    assert.equal(await pg.isVisible("#wizPanel"), true);
    assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "wizStepTitle");
    await pg.focus("#wizTab-fund");
    await pg.keyboard.press("ArrowRight");
    assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "wizTab-trust");
    assert.equal(await pg.getAttribute("#wizTab-trust", "aria-selected"), "true");
    await pg.keyboard.press("End");
    assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "wizTab-arm");
    assert.match(await pg.textContent("#wizCopy"), /I UNDERSTAND THIS IS REAL MONEY/);
    assert.equal(await pg.inputValue("#liveConfirm"), "");
    assert.deepEqual(seen.errors, []);
    await pg.context().close();
  });

  it("shows live checks for the bridge bot and does not arm, convert, or pre-fill on testnet", async () => {
    const seenBox = { posts: [] };
    const { page: pg, seen } = await open("?mode=live", {
      base: "http://127.0.0.1:8642/terminal/",
      bridge: bridgeFor("testnet", seenBox),
      horizonTrust: false,
    });
    await unlock(pg);
    await pg.waitForFunction(() => /XLM received/.test(document.getElementById("wizStatus").textContent), null, { timeout: 8000 });
    assert.equal(await pg.textContent("#lvFundAddr"), botKey());
    assert.match(await pg.textContent("#wizMark-fund"), /Done/);
    assert.match(await pg.textContent("#wizMark-trust"), /To do/);
    assert.match(await pg.textContent("#wizMark-swap"), /To do/);
    await pg.click("#wizTab-bots");
    await pg.click("#wizTg-news");
    assert.equal(await pg.getAttribute("#tg-news", "aria-pressed"), "false");
    assert.equal(await pg.getAttribute("#wizTg-news", "aria-pressed"), "false");
    await pg.click("#wizRisk2");
    const risk = await pg.evaluate(() => window.G6_RISK.get());
    for (const k of ["scout", "news", "sentiment", "charts", "risk", "decision"]) assert.equal(risk[k], 2, k);
    assert.equal(await pg.getAttribute("#wizRisk2", "aria-pressed"), "true");
    await pg.click("#wizTab-arm");
    assert.equal(await pg.inputValue("#liveConfirm"), "");
    const before = seenBox.posts.map((p) => p.path);
    await pg.click("#wizNext");
    assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "liveTestnetBtn");
    assert.deepEqual(seenBox.posts.map((p) => p.path), before);
    assert.equal(seenBox.posts.some((p) => p.path === "/stellar/mode" || p.path === "/stellar/convert" || p.path === "/stellar/trustline"), false);
    assert.deepEqual(seen.errors, []);
    await pg.context().close();
  });

  it("on public leaves the phrase empty and the real-XLM box unticked", async () => {
    const seenBox = { posts: [] };
    const { page: pg, seen } = await open("?mode=live", {
      base: "http://127.0.0.1:8642/terminal/",
      bridge: bridgeFor("public", seenBox),
      horizonTrust: true,
      usdc: "8.5",
      xlm: "20.0000000",
    });
    await unlock(pg);
    await pg.waitForFunction(() => /USDC balance/.test(document.getElementById("wizMark-swap").textContent) || /Done/.test(document.getElementById("wizMark-swap").textContent), null, { timeout: 8000 });
    await pg.click("#wizTab-swap");
    assert.equal(await pg.isChecked("#lvConvReal"), false);
    assert.match(await pg.textContent("#wizCopy"), /never ticks the box/);
    await pg.click("#wizTab-arm");
    assert.equal(await pg.inputValue("#liveConfirm"), "");
    await pg.click("#wizNext");
    assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "liveConfirm");
    assert.equal(await pg.inputValue("#liveConfirm"), "");
    assert.equal(await pg.isChecked("#lvConvReal"), false);
    assert.equal(seenBox.posts.some((p) => p.path === "/stellar/mode" || p.path === "/stellar/convert"), false);
    assert.deepEqual(seen.errors, []);
    await pg.context().close();
  });

  it("fits a phone width", async () => {
    const { page: pg, seen } = await open("?mode=live", { width: 390, height: 800 });
    await pg.waitForFunction(() => document.body.classList.contains("live-session"));
    await pg.waitForFunction(() => document.querySelectorAll(".wiz-tab").length === 5);
    const over = await pg.evaluate(() => {
      const v = document.getElementById("liveView");
      return v.scrollWidth - v.clientWidth;
    });
    assert.ok(over <= 1, "live view overflows by " + over + "px");
    assert.deepEqual(seen.errors, []);
    await pg.context().close();
  });
});
