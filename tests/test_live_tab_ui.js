/**
 * Live session tab on the public site (github.io) with no bridge.
 * Run: node --test tests/test_live_tab_ui.js
 * The browser part needs Playwright + Chromium; it is skipped when they are not installed.
 * Set PLAYWRIGHT_DIR (folder holding the playwright package) and PW_CHROMIUM (executable) if needed.
 * Every network call is answered locally: the page is served as if from yogibear1323.github.io,
 * Horizon and the price feeds are mocked, and nothing reaches the internet or a local bridge.
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "terminal");
const src = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const view = fs.readFileSync(path.join(ROOT, "vendor", "live-view.js"), "utf8");
const convert = fs.readFileSync(path.join(ROOT, "vendor", "live-convert.js"), "utf8");

describe("live tab source", () => {
  it("setMode('live') no longer returns early on the public site", () => {
    const body = src.slice(src.indexOf("function setMode(which)"), src.indexOf("$(\"modeSingle\").onclick"));
    assert.doesNotMatch(body, /G6_AUTH\.public\)\{[^}]*return;/);
    assert.match(body, /AlphaHiveLiveView\.show\(\)/);
  });
  it("supports ?mode=live deep links", () => {
    assert.match(src, /m==="live"\|\|q\.has\("live"\)/);
  });
  it("keeps a live account block, a live primary control, and a collapsible fund panel", () => {
    assert.match(src, /id="acctTitle"/);
    assert.match(src, /id="acctVlabel"/);
    assert.match(src, /id="livePrimaryNote"/);
    assert.match(src, /id="fundToggle"/);
    assert.match(src, /id="fundBody"/);
    assert.match(src, /id="stellarSwitch"/);
    assert.match(src, /function paintDashAccount\(/);
    assert.match(src, /Go to arm live session/);
    const mode = src.slice(src.indexOf("function setMode(which)"), src.indexOf("$(\"modeSingle\").onclick"));
    assert.doesNotMatch(mode, /balNum"\)\.textContent=money\(parseFloat/);
    assert.match(view, /usdValue/);
    assert.match(view, /USDC × \$1/);
  });
  it("keeps the CSP unchanged (no new hosts)", () => {
    const csp = src.match(/Content-Security-Policy" content="([^"]+)"/)[1];
    assert.equal(csp, "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self'; connect-src 'self' https://horizon.stellar.org https://horizon-testnet.stellar.org https://friendbot.stellar.org https://api.exchange.coinbase.com https://api.kraken.com http://127.0.0.1:8765 http://localhost:8765 http://127.0.0.1:8642 http://localhost:8642; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; worker-src 'none'");
  });
  it("live view never posts to the bridge or touches keys", () => {
    assert.doesNotMatch(view, /method:\s*"POST"/);
    assert.doesNotMatch(view, /\bsignXDR\b|localStorage|sessionStorage|\.secret\b/);
    assert.doesNotMatch(view, /\.call\(/);
  });
  it("shows a Fund this bot panel with textContent address, copy, and network notes", () => {
    assert.match(src, /id="lvFund"/);
    assert.match(src, /id="lvFundAddr"/);
    assert.match(src, /id="lvCopyAddr"/);
    assert.match(src, />Copy address</);
    assert.match(view, /addrEl\.textContent = acct\.address/);
    assert.doesNotMatch(view, /lvFundAddr[^;]*innerHTML/);
    assert.match(view, /navigator\.clipboard/);
    assert.match(view, /execCommand\("copy"\)/);
    assert.match(view, /friendbot\.stellar.org\/\?addr=/);
    assert.match(view, /This is real money\./);
    assert.match(view, /Not funded yet/);
  });
  it("adds a Live session convert control for the bridge bot without changing wallet Convert or posting from live-view", () => {
    assert.match(src, /vendor\/live-convert\.js/);
    assert.match(src, /id="lvConvert"/);
    assert.match(src, /id="lvConvQuote"/);
    assert.match(src, /id="lvConvGo"/);
    assert.match(src, /I understand this swaps real XLM/);
    assert.match(src, /id="lvConvSlip"/);
    assert.match(src, /for="lvConvSlip"/);
    assert.match(src, /id="lvConvStat"[^>]*aria-live="polite"/);
    assert.match(src, /id="stellarConvertDlg"/);
    assert.match(src, /id="stellarConvert"/);
    assert.doesNotMatch(view, /method:\s*"POST"/);
    assert.match(convert, /function call\(/);
    assert.match(convert, /a\.call\(/);
    assert.match(convert, /\/stellar\/convert/);
    assert.match(convert, /\/stellar\/trustline/);
    assert.match(convert, /signer:\s*"bot"/);
    assert.match(convert, /slippage_pct:\s*slip/);
    assert.match(convert, /formatHorizonSubmitError/);
    assert.match(convert, /I understand this swaps real XLM/);
    assert.doesNotMatch(convert, /innerHTML/);
    assert.doesNotMatch(convert, /\bsignXDR\b|localStorage|sessionStorage|bot_secret|\.secret\b/);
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

describe("live tab on the public site with no bridge", { skip: PW ? false : "playwright not installed" }, () => {
  let browser;
  before(async () => { browser = await PW.chromium.launch({ executablePath: chromiumPath() }); });
  after(async () => { if (browser) await browser.close(); });

  async function open(query, opts) {
    opts = opts || {};
    const base = opts.base || SITE;
    const context = await browser.newContext({ bypassCSP: true, viewport: { width: opts.width || 1280, height: 900 } });
    const page = await context.newPage();
    const seen = { bridge: 0, horizon: [], errors: [] };
    page.on("pageerror", (e) => seen.errors.push(e.message));
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      const pre = new URL(base).pathname;
      if (u.origin === new URL(base).origin && u.pathname.startsWith(pre)) {
        let rel = u.pathname.slice(pre.length) || "index.html";
        const f = path.join(ROOT, rel);
        if (!f.startsWith(ROOT) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
        return route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) });
      }
      if (/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) {
        seen.bridge++;
        if (opts.bridge) return opts.bridge(route, u);
        return route.abort();
      }
      if ((u.hostname === "horizon-testnet.stellar.org" || u.hostname === "horizon.stellar.org") && u.pathname.startsWith("/accounts/")) {
        seen.horizon.push(u.pathname);
        if (opts.horizonMissing) {
          return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ status: 404, title: "Resource Missing" }) });
        }
        const issuer = u.hostname === "horizon.stellar.org"
          ? "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
          : "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
        const bals = [{ asset_type: "native", balance: opts.xlm || "123.4567000" }];
        if (opts.horizonTrust !== false) {
          bals.unshift({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: issuer, balance: opts.usdc || "45.5000000" });
        }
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
    await page.goto(base + (query || ""));
    await page.waitForFunction(() => !!window.AlphaHiveLiveView && !!window.G6_AUTH);
    return { page, seen };
  }

  it("Live session is clickable and shows the view with disabled controls and a Sign in button", async () => {
    const { page, seen } = await open("");
    assert.equal(await page.isDisabled("#modeLive"), false);
    await page.click("#modeLive");
    await page.waitForFunction(() => document.body.classList.contains("live-session"));
    assert.equal(await page.isVisible("#liveView"), true);
    assert.equal(await page.isVisible("#lvSignInBtn"), true);
    assert.equal(await page.isVisible("#lvBals"), false);
    assert.equal(await page.isVisible("#lvFund"), false);
    assert.equal(await page.isVisible("#lvConvert"), false);
    assert.equal(await page.isVisible("#unlockOverlay"), false);
    const note = await page.textContent("#lvBridgeNote");
    assert.match(note, /python -m bridge/);
    assert.match(note, /Unlock/);
    for (const id of ["lvUnlockBtn", "liveTestnetBtn", "liveConfirm", "liveArmBtn", "liveDisarmBtn", "deskRefresh", "deskCancelAll", "deskKill"]) {
      assert.equal(await page.isVisible("#" + id), true, id + " visible");
      assert.equal(await page.isDisabled("#" + id), true, id + " disabled");
    }
    assert.equal(await page.isVisible("#lvRunBtn"), true);
    assert.equal(await page.isDisabled("#lvRunBtn"), false);
    assert.equal(await page.isDisabled("#startSess"), false);
    assert.match(await page.textContent("#startSess"), /Set up live trading/);
    assert.doesNotMatch(await page.textContent("#startSess"), /demo session/i);
    assert.equal(await page.textContent("#lvRunBtn"), await page.textContent("#startSess"));
    assert.equal(await page.getAttribute("#modeLive", "class").then((c) => /\bon\b/.test(c)), true);
    // The view sits above the start-the-bots controls.
    const order = await page.evaluate(() => { const v = document.getElementById("lvBals").parentElement, a = document.getElementById("liveArmBox"); return v.contains(a) && !!(document.getElementById("lvTitle").compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING); });
    assert.equal(order, true);
    // Clicking a disabled control does nothing, and nothing called a bridge.
    await page.click("#deskKill", { force: true });
    assert.equal(seen.bridge, 0);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("?mode=live opens the view directly", async () => {
    const { page, seen } = await open("?mode=live");
    await page.waitForFunction(() => document.body.classList.contains("live-session"));
    assert.equal(await page.isVisible("#liveView"), true);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("shows XLM, USDC and approx USD for a signed-in Alpha Hive account (read-only Horizon)", async () => {
    const { page, seen } = await open("?mode=live");
    await page.waitForFunction(() => window.AlphaHiveKeySession && typeof AlphaHiveKeySession.generateAccount === "function", null, { timeout: 15000 });
    const addr = await page.evaluate(() => { const g = AlphaHiveKeySession.generateAccount({ network: "testnet" }); AlphaHiveKeySession.createAccount({ address: g.address, secret: g.secret, network: "testnet" }); return g.address; });
    await page.waitForFunction(() => /XLM/.test(document.getElementById("lvXlm").textContent) && /≈/.test(document.getElementById("lvUsd").textContent), null, { timeout: 10000 });
    assert.equal(await page.isVisible("#lvBals"), true);
    assert.equal(await page.isVisible("#lvSignInBtn"), false);
    assert.equal((await page.textContent("#lvXlm")).replace(/,/g, ""), "123.4567 XLM");
    assert.equal(await page.textContent("#lvUsdc"), "45.50 USDC");
    assert.match(await page.textContent("#lvUsd"), /≈ \$76\.36testnet, no cash value/);
    assert.match(await page.textContent("#lvAcct"), /Alpha Hive account .* Testnet/);
    assert.equal(await page.textContent("#lvFundAddr"), addr);
    assert.equal(await page.isVisible("#lvCopyAddr"), true);
    assert.equal(await page.isVisible("#lvConvert"), false, "wallet/key accounts keep using the existing Convert dialog");
    assert.equal(await page.textContent("#lvFundNet"), "Testnet");
    assert.equal(await page.getAttribute("#lvFundNote a", "href"), "https://friendbot.stellar.org/?addr=" + addr);
    assert.match(await page.textContent("#lvFundNote"), /Testnet only, no cash value/);
    assert.ok(seen.horizon.length >= 1 && seen.horizon.every((p) => p === "/accounts/" + addr), seen.horizon.join(","));
    // Trading controls stay disabled without the bridge even when signed in.
    for (const id of ["liveArmBtn", "deskKill"]) assert.equal(await page.isDisabled("#" + id), true, id);
    assert.equal(await page.isDisabled("#startSess"), false);
    assert.match(await page.textContent("#startSess"), /Set up live trading/);
    assert.doesNotMatch(await page.textContent("#startSess"), /demo session/i);
    assert.equal(seen.bridge, 0);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("mirrors the Stellar wallet box (looked-up address, Public network) when no key is signed in", async () => {
    const { page, seen } = await open("?mode=live");
    await page.waitForFunction(() => window.AlphaHiveKeySession && typeof AlphaHiveKeySession.generateAccount === "function", null, { timeout: 15000 });
    const addr = await page.evaluate(() => { const g = AlphaHiveKeySession.generateAccount({ network: "testnet" }); document.getElementById("stellarLookup").value = g.address; document.getElementById("stellarLookupBtn").click(); return g.address; });
    await page.evaluate(() => { const c = document.getElementById("stellarTestnet"); c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.waitForFunction(() => /Wallet box account/.test(document.getElementById("lvAcct").textContent) && /Testnet/.test(document.getElementById("lvAcct").textContent), null, { timeout: 10000 });
    assert.match(await page.textContent("#lvAcct"), /Testnet/);
    await page.evaluate(() => { const c = document.getElementById("stellarTestnet"); c.checked = false; c.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.waitForFunction(() => /Public network/.test(document.getElementById("lvAcct").textContent), null, { timeout: 10000 });
    assert.equal(await page.isVisible("#lvSignInBtn"), false);
    assert.equal(await page.textContent("#lvFundAddr"), addr);
    assert.equal(await page.isVisible("#lvCopyAddr"), true);
    assert.equal(await page.textContent("#lvFundNet"), "Public");
    assert.match(await page.textContent("#lvFundNote"), /Send XLM from your own wallet to this address\. A new account needs at least 2 XLM; about 30 XLM covers the \$25 order cap\. This is real money\./);
    assert.equal(await page.locator("#lvFundNote a").count(), 0);
    assert.equal(seen.bridge, 0);
    await page.close();
  });

  it("Single run and Demo session still work as before", async () => {
    const { page, seen } = await open("");
    await page.click("#modeLive");
    await page.click("#modeSession");
    assert.equal(await page.evaluate(() => document.body.classList.contains("session-mode") && !document.body.classList.contains("live-session")), true);
    assert.equal(await page.isVisible("#liveView"), false);
    assert.equal(await page.isDisabled("#startSess"), false);
    assert.equal(await page.textContent("#startSess"), "▶ Run demo session");
    await page.click("#modeSingle");
    assert.equal(await page.evaluate(() => document.body.classList.contains("session-mode")), false);
    assert.equal(await page.isVisible("#runBtn"), true);
    assert.equal(await page.isVisible("#liveView"), false);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("on localhost with a bridge it shows the bot account, then enables the controls after unlock", async () => {
    const BOT = "GBLGEMGXQ7EXAMPLEBOTACCOUNTAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".slice(0, 56).replace(/[^A-Z2-7]/g, "A");
    const posts = [];
    const bridge = (route, u) => {
      const j = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
      if (route.request().method() === "POST") posts.push(u.pathname);
      if (u.pathname === "/setup/status") return j({ ok: true, passphrase_set: true, bot_account: { public_key: BOT, network: "testnet" }, stellar_network: "testnet", session_idle_seconds: 900 });
      if (u.pathname === "/unlock") return j({ token: "t", expires_in: 900 });
      if (u.pathname === "/session") return j({ bot_account: { public_key: BOT }, stellar_network: "testnet" });
      if (u.pathname === "/stellar/account") return j({ funded: true, xlm: "123.4567", usdc: "45.5" });
      if (u.pathname === "/stellar/orders") return j({ mode: "OFF", network: "testnet", orders: [], fills: [], open_offers: [], positions: [] });
      return j({});
    };
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge });
    await page.waitForFunction(() => document.body.classList.contains("live-session"));
    await page.waitForFunction(() => /Bridge bot account/.test(document.getElementById("lvAcct").textContent), null, { timeout: 10000 });
    assert.match(await page.textContent("#lvBridgeNote"), /Bridge connected\. Unlock/);
    assert.equal(await page.isVisible("#lvConvert"), true);
    assert.match(await page.textContent("#lvConvGate"), /Unlock the local session/);
    assert.equal(await page.isDisabled("#lvConvQuote"), true);
    assert.equal(await page.isDisabled("#lvUnlockBtn"), false);
    assert.equal(await page.isDisabled("#deskKill"), true);
    await page.click("#lvUnlockBtn");
    await page.fill("#unlockPass", "pass");
    await page.click("#unlockGo");
    await page.waitForFunction(() => !document.getElementById("deskKill").disabled, null, { timeout: 5000 });
    assert.equal(await page.isVisible("#lvBridgeNote"), false);
    assert.equal(await page.isVisible("#lvUnlockBtn"), false);
    assert.equal(await page.isDisabled("#lvRunBtn"), false);
    assert.equal(await page.isDisabled("#liveTestnetBtn"), false);
    assert.equal(await page.isVisible("#liveArmBtn"), false, "mainnet arm stays hidden on testnet as before");
    await page.waitForFunction(() => !document.getElementById("lvConvQuote").disabled, null, { timeout: 5000 });
    assert.equal(await page.isVisible("#lvConvert"), true);
    assert.equal(await page.isDisabled("#lvConvGo"), true);
    assert.match((await page.textContent("#lvXlm")).replace(/,/g, ""), /123\.4567 XLM/);
    assert.equal(await page.textContent("#lvFundAddr"), BOT);
    assert.equal(await page.isVisible("#lvCopyAddr"), true);
    assert.equal(await page.textContent("#lvFundNet"), "Testnet");
    assert.equal(await page.getAttribute("#lvFundNote a", "href"), "https://friendbot.stellar.org/?addr=" + BOT);
    assert.deepEqual(posts, ["/unlock"], "the view itself posts nothing");
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("shows Not funded yet when Horizon has no account, not an error", async () => {
    const { page, seen } = await open("?mode=live", { horizonMissing: true });
    await page.waitForFunction(() => window.AlphaHiveKeySession && typeof AlphaHiveKeySession.generateAccount === "function", null, { timeout: 15000 });
    const addr = await page.evaluate(() => { const g = AlphaHiveKeySession.generateAccount({ network: "testnet" }); AlphaHiveKeySession.createAccount({ address: g.address, secret: g.secret, network: "testnet" }); return g.address; });
    await page.waitForFunction(() => /Not funded yet/.test(document.getElementById("lvStat").textContent), null, { timeout: 10000 });
    assert.doesNotMatch(await page.textContent("#lvStat"), /Could not read|Error|error/);
    assert.equal(await page.isVisible("#lvBals"), true);
    assert.equal(await page.textContent("#lvFundAddr"), addr);
    assert.equal(await page.isVisible("#lvCopyAddr"), true);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  function botKey() {
    return "GBLGEMGXQ7EXAMPLEBOTACCOUNTAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".slice(0, 56).replace(/[^A-Z2-7]/g, "A");
  }
  function convertBridge(opts) {
    opts = opts || {};
    const BOT = opts.BOT || botKey();
    const network = opts.network || "testnet";
    const posts = [];
    const HASH = "ab".repeat(32);
    const state = { trust: !!opts.trust, funded: opts.funded !== false };
    const bridge = (route, u) => {
      const j = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
      let body = {};
      try { body = route.request().postData() ? JSON.parse(route.request().postData()) : {}; } catch (e) {}
      if (route.request().method() === "POST") posts.push({ path: u.pathname, body });
      if (u.pathname === "/setup/status") return j({ ok: true, passphrase_set: true, bot_account: { public_key: BOT, network }, stellar_network: network, session_idle_seconds: 900 });
      if (u.pathname === "/unlock") return j({ token: "t", expires_in: 900 });
      if (u.pathname === "/session") return j({ bot_account: { public_key: BOT }, stellar_network: network });
      if (u.pathname === "/stellar/account") return j({ funded: state.funded, xlm: "123.4567", usdc: state.trust ? "45.5" : "0" });
      if (u.pathname === "/stellar/orders") return j({ mode: "OFF", network, orders: [], fills: [], open_offers: [], positions: [] });
      if (u.pathname === "/stellar/trustline") {
        if (!body.confirm) return j({ ok: true, needs_confirm: true, public_key: BOT });
        if (opts.trustFail) return j({ ok: false, submitted: false, preview: false, network, public_key: BOT, ...opts.trustFail });
        state.trust = true;
        return j({ ok: true, submitted: true, preview: false, network, public_key: BOT, result: { hash: HASH } });
      }
      if (u.pathname === "/stellar/convert") {
        if (!body.confirm) return j({ ok: true, needs_confirm: true, dest_amount: "2.5000000", dest_min: "2.4875000", send_amount: body.send_amount, slippage_pct: body.slippage_pct });
        if (opts.convertFail) return j({ ok: false, submitted: false, preview: false, network, public_key: BOT, ...opts.convertFail });
        if (opts.previewOnly) return j({ ok: true, submitted: false, preview: true, network, public_key: BOT });
        return j({ ok: true, submitted: true, preview: false, network, public_key: BOT, dest_min: "2.4875000", result: { hash: HASH }, direction: "xlm_to_usdc" });
      }
      return j({});
    };
    return { BOT, posts, HASH, state, bridge, network };
  }
  async function unlockLive(page) {
    await page.waitForFunction(() => /Bridge bot account/.test(document.getElementById("lvAcct").textContent), null, { timeout: 10000 });
    await page.click("#lvUnlockBtn");
    await page.fill("#unlockPass", "pass");
    await page.click("#unlockGo");
    await page.waitForFunction(() => !document.getElementById("deskKill").disabled, null, { timeout: 5000 });
  }

  it("walks through Add USDC trustline preview then confirm for the bridge bot", async () => {
    const { BOT, posts, HASH, bridge } = convertBridge({ trust: false });
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge, horizonTrust: false });
    await unlockLive(page);
    await page.waitForFunction(() => document.getElementById("lvConvTrust") && !document.getElementById("lvConvTrust").hidden, null, { timeout: 5000 });
    assert.equal(await page.isDisabled("#lvConvQuote"), true);
    assert.equal(await page.isDisabled("#lvConvAmt"), true);
    await page.click("#lvConvTrustPreview");
    await page.waitForFunction(() => document.getElementById("lvConvTrustGo") && !document.getElementById("lvConvTrustGo").hidden, null, { timeout: 5000 });
    assert.match(await page.textContent("#lvConvStat"), /Ready to add a USDC trustline/);
    await page.click("#lvConvTrustGo");
    await page.waitForFunction(() => /USDC trustline added/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    const href = await page.getAttribute("#lvConvTx a", "href");
    assert.equal(href, "https://stellar.expert/explorer/testnet/tx/" + HASH);
    const tl = posts.filter((p) => p.path === "/stellar/trustline");
    assert.equal(tl.length, 2);
    assert.equal(tl[0].body.confirm, false);
    assert.equal(tl[0].body.signer, "bot");
    assert.equal(tl[1].body.confirm, true);
    assert.equal(await page.locator("#stellarConvertDlg").count(), 1);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("quotes and confirms a Testnet XLM to USDC convert for the bridge bot", async () => {
    const { posts, HASH, bridge } = convertBridge({ trust: true });
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge });
    await unlockLive(page);
    await page.waitForFunction(() => !document.getElementById("lvConvQuote").disabled, null, { timeout: 5000 });
    await page.click("#lvConvMax");
    const amt = await page.inputValue("#lvConvAmt");
    assert.equal(amt, "121.9467");
    await page.fill("#lvConvAmt", "10");
    await page.click("#lvConvQuote");
    await page.waitForFunction(() => /Quote ready/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    assert.equal(await page.isVisible("#lvConvQuoteBox"), true);
    assert.match(await page.textContent("#lvConvOut"), /2\.5 USDC/);
    assert.match(await page.textContent("#lvConvMin"), /2\.4875 USDC/);
    assert.equal(await page.isVisible("#lvConvRealWrap"), false);
    assert.equal(await page.isDisabled("#lvConvGo"), false);
    await page.click("#lvConvGo");
    await page.waitForFunction(() => /Converted/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    assert.equal(await page.getAttribute("#lvConvTx a", "href"), "https://stellar.expert/explorer/testnet/tx/" + HASH);
    const cv = posts.filter((p) => p.path === "/stellar/convert");
    assert.equal(cv.length, 2);
    assert.deepEqual(cv[0].body, { direction: "xlm_to_usdc", send_amount: "10", slippage_pct: 0.5, signer: "bot", confirm: false });
    assert.deepEqual(cv[1].body, { direction: "xlm_to_usdc", send_amount: "10", slippage_pct: 0.5, signer: "bot", confirm: true });
    assert.equal((await page.textContent("#lvXlm")).replace(/,/g, ""), "123.4567 XLM");
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("requires the real-XLM checkbox before confirm on Public", async () => {
    const { posts, HASH, bridge } = convertBridge({ trust: true, network: "public" });
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge });
    await unlockLive(page);
    await page.waitForFunction(() => !document.getElementById("lvConvQuote").disabled, null, { timeout: 5000 });
    await page.fill("#lvConvAmt", "10");
    await page.click("#lvConvQuote");
    await page.waitForFunction(() => /Quote ready/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    assert.equal(await page.isVisible("#lvConvRealWrap"), true);
    assert.equal(await page.isDisabled("#lvConvGo"), true);
    await page.check("#lvConvReal");
    assert.equal(await page.isDisabled("#lvConvGo"), false);
    await page.click("#lvConvGo");
    await page.waitForFunction(() => /Converted/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    assert.equal(await page.getAttribute("#lvConvTx a", "href"), "https://stellar.expert/explorer/public/tx/" + HASH);
    const cv = posts.filter((p) => p.path === "/stellar/convert");
    assert.equal(cv[cv.length - 1].body.confirm, true);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("disables convert with a fund note when the bot account is not on-chain", async () => {
    const { bridge } = convertBridge({ funded: false, trust: false });
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge, horizonMissing: true });
    await unlockLive(page);
    await page.waitForFunction(() => /Fund the bot account/.test(document.getElementById("lvConvGate").textContent || ""), null, { timeout: 5000 });
    assert.equal(await page.isDisabled("#lvConvQuote"), true);
    assert.equal(await page.isDisabled("#lvConvGo"), true);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("passes the slippage field through quote and confirm, and clears a stale quote when it changes", async () => {
    const { posts, HASH, bridge } = convertBridge({ trust: true });
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge });
    await unlockLive(page);
    await page.waitForFunction(() => !document.getElementById("lvConvQuote").disabled, null, { timeout: 5000 });
    await page.fill("#lvConvAmt", "10");
    await page.click("#lvConvQuote");
    await page.waitForFunction(() => /Quote ready/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    assert.equal(await page.isDisabled("#lvConvGo"), false);
    await page.fill("#lvConvSlip", "1");
    await page.waitForFunction(() => document.getElementById("lvConvGo").disabled, null, { timeout: 5000 });
    assert.equal(await page.isVisible("#lvConvQuoteBox"), false);
    assert.match(await page.textContent("#lvConvStat"), /Get a new quote/);
    await page.click("#lvConvQuote");
    await page.waitForFunction(() => /Quote ready at 1% slippage/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    assert.equal(await page.isDisabled("#lvConvGo"), false);
    await page.click("#lvConvGo");
    await page.waitForFunction(() => /Converted/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    const cv = posts.filter((p) => p.path === "/stellar/convert");
    assert.equal(cv.length, 3);
    assert.equal(cv[0].body.slippage_pct, 0.5);
    assert.equal(cv[1].body.slippage_pct, 1);
    assert.equal(cv[1].body.confirm, false);
    assert.equal(cv[2].body.slippage_pct, 1);
    assert.equal(cv[2].body.confirm, true);
    assert.equal(await page.getAttribute("#lvConvTx a", "href"), "https://stellar.expert/explorer/testnet/tx/" + HASH);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("rejects an out-of-range slippage and does not fetch a quote", async () => {
    const { posts, bridge } = convertBridge({ trust: true });
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge });
    await unlockLive(page);
    await page.waitForFunction(() => !document.getElementById("lvConvQuote").disabled, null, { timeout: 5000 });
    await page.fill("#lvConvAmt", "10");
    await page.fill("#lvConvSlip", "9");
    await page.click("#lvConvQuote");
    await page.waitForFunction(() => /Slippage must be between/.test(document.getElementById("lvConvStat").textContent || ""), null, { timeout: 5000 });
    assert.equal(posts.filter((p) => p.path === "/stellar/convert").length, 0);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("shows Horizon result codes and a hint when convert submit fails", async () => {
    const { bridge } = convertBridge({
      trust: true,
      convertFail: {
        result_codes: { transaction: "tx_failed", operations: ["op_too_few_offers"] },
        detail: "The transaction failed when submitted to the stellar network.",
        error: "tx_failed",
      },
    });
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge });
    await unlockLive(page);
    await page.waitForFunction(() => !document.getElementById("lvConvQuote").disabled, null, { timeout: 5000 });
    await page.fill("#lvConvAmt", "10");
    await page.click("#lvConvQuote");
    await page.waitForFunction(() => /Quote ready/.test(document.getElementById("lvConvStat").textContent), null, { timeout: 5000 });
    await page.click("#lvConvGo");
    await page.waitForFunction(() => /op_too_few_offers/.test(document.getElementById("lvConvStat").textContent || ""), null, { timeout: 5000 });
    const stat = await page.textContent("#lvConvStat");
    assert.match(stat, /Horizon code: tx_failed/);
    assert.match(stat, /Operation: op_too_few_offers/);
    assert.match(stat, /liquidity|path|slippage/i);
    assert.match(stat, /failed when submitted/);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("shows Horizon result codes when adding a USDC trustline fails", async () => {
    const { bridge } = convertBridge({
      trust: false,
      trustFail: {
        result_codes: { transaction: "tx_failed", operations: ["op_no_trust"] },
        detail: "The transaction failed when submitted to the stellar network.",
        error: "tx_failed",
      },
    });
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge, horizonTrust: false });
    await unlockLive(page);
    await page.waitForFunction(() => document.getElementById("lvConvTrust") && !document.getElementById("lvConvTrust").hidden, null, { timeout: 5000 });
    await page.click("#lvConvTrustPreview");
    await page.waitForFunction(() => document.getElementById("lvConvTrustGo") && !document.getElementById("lvConvTrustGo").hidden, null, { timeout: 5000 });
    await page.click("#lvConvTrustGo");
    await page.waitForFunction(() => /op_no_trust/.test(document.getElementById("lvConvStat").textContent || ""), null, { timeout: 5000 });
    const stat = await page.textContent("#lvConvStat");
    assert.match(stat, /Horizon code: tx_failed/);
    assert.match(stat, /trustline/i);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("switches the top-left balance between Live and Demo, hides sign-in when signed in, and collapses a funded deposit QR", async () => {
    const { page, seen } = await open("?mode=live", { xlm: "2.0000007", usdc: "9.98215546" });
    await page.waitForFunction(() => document.body.classList.contains("live-session"));
    assert.equal(await page.textContent("#acctTitle"), "Live account");
    assert.notEqual((await page.textContent("#balNum")).trim(), "$10,000.00");
    assert.match(await page.textContent("#acctVlabel"), /not the \$10,000 virtual account/i);
    assert.doesNotMatch(await page.textContent("#startSess"), /demo session/i);
    assert.match(await page.textContent("#startSess"), /Set up live trading/);
    await page.waitForFunction(() => window.AlphaHiveKeySession && typeof AlphaHiveKeySession.generateAccount === "function", null, { timeout: 15000 });
    const addr = await page.evaluate(() => { const g = AlphaHiveKeySession.generateAccount({ network: "testnet" }); AlphaHiveKeySession.createAccount({ address: g.address, secret: g.secret, network: "testnet" }); return g.address; });
    await page.waitForFunction(() => document.getElementById("balNum").textContent === "$10.48", null, { timeout: 10000 });
    assert.match(await page.textContent("#acctAssets"), /2\.0000007 XLM/);
    assert.match(await page.textContent("#acctAssets"), /9\.9821555 USDC/);
    assert.match(await page.textContent("#acctAssets"), /USDC × \$1/);
    assert.match(await page.textContent("#stellarUsd"), /\$10\.48/);
    assert.match(await page.textContent("#stellarUsdParts"), /USDC × \$1/);
    assert.doesNotMatch(await page.textContent("#stellarUsd"), /\$6\.56/);
    assert.equal(await page.isVisible("#stellarConnect"), false);
    assert.equal(await page.isVisible("#hiveAccountBtn"), false);
    assert.equal(await page.isVisible("#stellarDisconnect"), true);
    assert.equal(await page.isVisible("#stellarSwitch"), true);
    assert.equal(await page.isVisible("#fundToggle"), true);
    assert.equal(await page.isVisible("#fundBody"), false);
    assert.match(await page.textContent("#fundToggle"), /Add funds \/ Show deposit address/);
    assert.equal(await page.getAttribute("#fundToggle", "aria-expanded"), "false");
    await page.click("#fundToggle");
    assert.equal(await page.isVisible("#fundBody"), true);
    assert.equal(await page.textContent("#fundAddr"), addr);
    assert.match(await page.textContent("#fundToggle"), /Hide deposit address/);
    assert.equal(await page.getAttribute("#fundToggle", "aria-expanded"), "true");
    await page.click("#stellarSwitch");
    assert.equal(await page.isVisible("#hiveAccountOverlay"), true);
    await page.click("#hiveAccountCancel");
    await page.click("#modeSession");
    await page.waitForFunction(() => !document.body.classList.contains("live-session") && document.body.classList.contains("session-mode"));
    assert.equal(await page.textContent("#acctTitle"), "Virtual account");
    assert.equal((await page.textContent("#balNum")).trim(), "$10,000.00");
    assert.equal(await page.textContent("#startSess"), "▶ Run demo session");
    assert.equal(await page.isDisabled("#startSess"), false);
    assert.equal(await page.isVisible("#livePrimaryNote"), false);
    await page.click("#modeLive");
    await page.waitForFunction(() => document.getElementById("balNum").textContent === "$10.48" && document.getElementById("acctTitle").textContent === "Live account", null, { timeout: 10000 });
    assert.doesNotMatch(await page.textContent("#startSess"), /demo session/i);
    assert.match(await page.textContent("#livePrimaryNote"), /browser wallet/);
    assert.match(await page.textContent("#livePrimaryNote"), /bridge bot/);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("leads the live primary button into unlock and arm, and offers Run live session only once armed", async () => {
    const posts = [];
    let armed = false;
    const BOT = "GBLGEMGXQ7EXAMPLEBOTACCOUNTAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".slice(0, 56).replace(/[^A-Z2-7]/g, "A");
    const bridge = (route, u) => {
      const j = (o) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
      if (route.request().method() === "POST") posts.push(u.pathname);
      if (u.pathname === "/setup/status") return j({ ok: true, passphrase_set: true, bot_account: { public_key: BOT, network: "testnet" }, stellar_network: "testnet", session_idle_seconds: 900 });
      if (u.pathname === "/unlock") return j({ token: "t", expires_in: 900 });
      if (u.pathname === "/session") return j({ bot_account: { public_key: BOT }, stellar_network: "testnet", stellar_testnet_armed: armed, stellar_armed: false });
      if (u.pathname === "/stellar/account") return j({ funded: true, xlm: "2.0000007", usdc: "9.98215546" });
      if (u.pathname === "/stellar/orders") return j({ mode: "OFF", network: "testnet", orders: [], fills: [], open_offers: [], positions: [] });
      if (u.pathname === "/stellar/mode") return j({ ok: true });
      return j({});
    };
    const { page, seen } = await open("?mode=live", { base: "http://127.0.0.1:8642/terminal/", bridge, xlm: "2.0000007", usdc: "9.98215546" });
    await page.waitForFunction(() => /Bridge bot account/.test(document.getElementById("lvAcct").textContent), null, { timeout: 10000 });
    assert.equal(await page.textContent("#startSess"), "Unlock live session");
    assert.doesNotMatch(await page.textContent("#startSess"), /demo session/i);
    assert.match(await page.textContent("#livePrimaryNote"), /bridge bot/);
    await page.click("#startSess");
    assert.equal(await page.isVisible("#unlockOverlay"), true);
    await page.fill("#unlockPass", "pass");
    await page.click("#unlockGo");
    await page.waitForFunction(() => document.getElementById("startSess").textContent === "Go to arm live session", null, { timeout: 5000 });
    assert.equal(await page.inputValue("#liveConfirm"), "");
    await page.click("#startSess");
    await page.waitForFunction(() => document.activeElement && (document.activeElement.id === "liveArmBox" || document.activeElement.id === "liveConfirm"));
    assert.equal(await page.inputValue("#liveConfirm"), "");
    assert.equal(posts.includes("/stellar/mode"), false);
    armed = true;
    await page.evaluate(() => window.G6_AUTH.refreshFund());
    await page.waitForFunction(() => document.getElementById("startSess").textContent === "▶ Run live session", null, { timeout: 5000 });
    assert.equal(await page.isDisabled("#startSess"), false);
    assert.equal(await page.textContent("#lvRunBtn"), "▶ Run live session");
    assert.equal(await page.inputValue("#liveConfirm"), "");
    assert.equal(posts.includes("/stellar/mode"), false);
    assert.deepEqual(seen.errors, []);
    await page.close();
  });

  it("fits a phone screen without sideways scrolling in the live view", async () => {
    const { page, seen } = await open("?mode=live", { width: 390 });
    await page.waitForFunction(() => document.body.classList.contains("live-session"));
    const over = await page.evaluate(() => { const v = document.getElementById("liveView"); return v.scrollWidth - v.clientWidth; });
    assert.ok(over <= 1, "live view overflows by " + over + "px");
    assert.deepEqual(seen.errors, []);
    await page.close();
  });
});
