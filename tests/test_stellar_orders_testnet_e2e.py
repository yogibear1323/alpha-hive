"""REAL testnet end-to-end for the Live session order desk. Opt-in: ALPHA_HIVE_TESTNET_E2E=1.

Friendbot funds a throwaway bot keypair generated in memory; its secret goes only into a
temporary bridge .env inside pytest's tmp dir (deleted with it) and is never printed.
Flow: trustline -> convert some XLM to USDC -> arm testnet -> Queen LONG (market) fills ->
limit offer rests -> cancel -> another offer -> kill switch cancels it and disarms.
Never touches mainnet: the settings are pinned to STELLAR_NETWORK=testnet and asserted.

Run: ALPHA_HIVE_TESTNET_E2E=1 python -m pytest -q -s tests/test_stellar_orders_testnet_e2e.py
"""
from __future__ import annotations

import os
import sys
import time
from decimal import Decimal
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from stellar_sdk import Keypair

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from bridge.server import create_app  # noqa: E402
from bridge.settings import load_settings  # noqa: E402

pytestmark = pytest.mark.skipif(os.environ.get("ALPHA_HIVE_TESTNET_E2E") != "1",
                                reason="set ALPHA_HIVE_TESTNET_E2E=1 to run the real testnet e2e")

TOKEN = "e2e-bridge-token-0123456789"
PASS = "e2e-testnet-passphrase"


def _ok(r, what):
    assert r.status_code == 200, f"{what}: {r.status_code} {r.text[:400]}"
    return r.json()


def test_live_session_orders_on_testnet(tmp_path):
    bot = Keypair.random()
    fb = httpx.get("https://friendbot.stellar.org", params={"addr": bot.public_key}, timeout=60)
    assert fb.status_code == 200, "friendbot failed"
    dotenv = tmp_path / ".env"
    dotenv.write_text(f"BRIDGE_TOKEN={TOKEN}\n", encoding="utf-8")
    s = load_settings({"BRIDGE_TOKEN": TOKEN, "BRIDGE_STATE_DIR": str(tmp_path / "state"),
                       "TRADELOCKER_EMAIL": "e2e@example.com", "TRADELOCKER_PASSWORD": "x",
                       "TRADELOCKER_SERVER": "demo", "STELLAR_NETWORK": "testnet", "ALPHA_HIVE_ALLOW_LIVE": "0",
                       "STELLAR_BOT_PUBLIC_KEY": bot.public_key, "STELLAR_BOT_SECRET": bot.secret},
                      dotenv_path=dotenv)
    assert s.stellar_network == "testnet" and not s.allow_live
    c = TestClient(create_app(s))
    _ok(c.post("/setup/passphrase", json={"passphrase": PASS}), "passphrase")
    h = {"X-Session-Token": _ok(c.post("/unlock", json={"passphrase": PASS}), "unlock")["token"]}
    log = []

    def note(label, d):
        txh = d.get("tx_hash") or ((d.get("result") or {}).get("hash") if isinstance(d.get("result"), dict) else None)
        log.append((label, txh))
        print(f"  {label}: {txh}")

    print(f"\n  bot account (testnet, throwaway): {bot.public_key}")
    tl = _ok(c.post("/stellar/trustline", json={"signer": "bot", "confirm": True}, headers=h), "trustline")
    assert tl["submitted"] is True
    note("USDC trustline", tl)
    cv = _ok(c.post("/stellar/convert", json={"direction": "xlm_to_usdc", "send_amount": "150", "slippage_pct": 1.0,
                                              "confirm": True, "signer": "bot"}, headers=h), "convert")
    assert cv["submitted"] is True
    note("convert 150 XLM -> USDC", cv)

    # Not armed yet: a Queen signal is preview only.
    snap = _ok(c.get("/stellar/orders", headers=h), "snapshot")
    ask = snap["prices"]["ask"]
    assert ask and ask > 0
    order = {"symbol": "XLM-USDC", "side": "buy", "entry_ref": ask, "stop": round(ask * 0.97, 7),
             "target": round(ask * 1.06, 7), "risk_pct": 0.1, "risk": {"status": "approve"},
             "queen": {"call": "LONG"}, "client_ref": "e2e-round-1", "slippage_pct": 1.0}
    pv = _ok(c.post("/stellar/orders", json={**order, "entry": ask, "balance": 50}, headers=h), "preview")
    assert pv["preview"] is True and pv["submitted"] is False

    _ok(c.post("/stellar/mode", json={"mode": "TESTNET"}, headers=h), "arm testnet")
    m = _ok(c.post("/stellar/orders", json=order, headers=h), "market order")
    print(f"  market plan: {m['plan']['units']} XLM, ${m['plan']['notional_usd']}")
    assert m["submitted"] is True and m["order"]["status"] == "filled", m
    assert m["plan"]["notional_usd"] <= 25
    note("Queen LONG market buy (pathPaymentStrictSend)", m["order"])

    lim = {**order, "order_type": "limit", "limit_price": round(ask * 0.5, 7), "client_ref": "e2e-limit-1"}
    lo = _ok(c.post("/stellar/orders", json=lim, headers=h), "limit order")
    assert lo["order"]["status"] == "open" and lo["order"]["offer_id"], lo
    note(f"limit buy rests (offer {lo['order']['offer_id']})", lo["order"])
    snap = _ok(c.get("/stellar/orders", headers=h), "snapshot")
    assert any(int(o["id"]) == int(lo["order"]["offer_id"]) for o in snap["open_offers"])
    cx = _ok(c.post(f"/stellar/orders/{lo['order']['id']}/cancel", headers=h), "cancel")
    assert cx["ok"] and cx["cancelled"] == [lo["order"]["offer_id"]]
    note("cancel offer", cx)
    time.sleep(1)
    snap = _ok(c.get("/stellar/orders", headers=h), "snapshot")
    assert snap["open_offers"] == []
    assert next(o for o in snap["orders"] if o["id"] == lo["order"]["id"])["status"] == "cancelled"

    lo2 = _ok(c.post("/stellar/orders", json={**lim, "client_ref": "e2e-limit-2"}, headers=h), "limit order 2")
    assert lo2["order"]["status"] == "open"
    note(f"limit buy rests (offer {lo2['order']['offer_id']})", lo2["order"])
    k = _ok(c.post("/stellar/kill", json={"reason": "e2e"}, headers=h), "kill")
    assert k["kill_switch"] and k["disarmed"] and k["cancel"]["cancelled"] == [lo2["order"]["offer_id"]]
    note("kill switch cancel-all", k["cancel"])
    sess = _ok(c.get("/session", headers=h), "session")
    assert sess["stellar_testnet_armed"] is False
    assert c.post("/stellar/mode", json={"mode": "TESTNET"}, headers=h).status_code == 423
    blocked = c.post("/stellar/orders", json=order, headers=h)
    assert blocked.status_code == 403   # preview path refuses while the kill switch is latched
    snap = _ok(c.get("/stellar/orders", headers=h), "snapshot")
    assert snap["open_offers"] == [] and snap["kill_switch"] is True
    print(f"  daily: loss ${snap['daily']['loss_usd']} of ${snap['daily']['limit_usd']} · pnl {snap['pnl']}")
    assert bot.secret not in str(snap) and bot.secret not in (s.state_dir / "orders.jsonl").read_text()


# ---------------------------------------------------------------- automatic exits on testnet
HORIZON_TESTNET = "https://horizon-testnet.stellar.org"


def _book():
    from bridge.stellar_dex import usdc_issuer
    r = httpx.get(HORIZON_TESTNET + "/order_book", params={
        "selling_asset_type": "native", "buying_asset_type": "credit_alphanum4", "buying_asset_code": "USDC",
        "buying_asset_issuer": usdc_issuer("testnet"), "limit": 20}, timeout=20).json()
    return r


def _helper_account():
    """Second throwaway testnet account that can move the testnet book (test money only)."""
    from stellar_sdk import Asset, Network, Server, TransactionBuilder
    from bridge.stellar_dex import usdc_issuer
    kp = Keypair.random()
    assert httpx.get("https://friendbot.stellar.org", params={"addr": kp.public_key}, timeout=60).status_code == 200
    server = Server(HORIZON_TESTNET)
    usdc = Asset("USDC", usdc_issuer("testnet"))
    acc = server.load_account(kp.public_key)
    tx = (TransactionBuilder(acc, Network.TESTNET_NETWORK_PASSPHRASE, base_fee=100)
          .append_change_trust_op(usdc)
          .append_path_payment_strict_send_op(kp.public_key, Asset.native(), "300", usdc, "1", [])
          .set_timeout(60).build())
    tx.sign(kp)
    server.submit_transaction(tx)
    return kp, server, usdc


def _helper_bid(kp, server, usdc, level, xlm_amount):
    from stellar_sdk import Asset, Network, TransactionBuilder
    acc = server.load_account(kp.public_key)
    tx = (TransactionBuilder(acc, Network.TESTNET_NETWORK_PASSPHRASE, base_fee=100)
          .append_manage_buy_offer_op(selling=usdc, buying=Asset.native(), amount=f"{xlm_amount:.7f}",
                                      price=f"{level:.7f}")
          .set_timeout(60).build())
    tx.sign(kp)
    return server.submit_transaction(tx)["hash"]


def _helper_cleanup(kp, server):
    from stellar_sdk import Asset, Network, TransactionBuilder
    offers = httpx.get(f"{HORIZON_TESTNET}/accounts/{kp.public_key}/offers", timeout=20).json()["_embedded"]["records"]
    if not offers:
        return
    acc = server.load_account(kp.public_key)
    b = TransactionBuilder(acc, Network.TESTNET_NETWORK_PASSPHRASE, base_fee=100)
    for o in offers:
        sel = Asset.native() if o["selling"]["asset_type"] == "native" else Asset(o["selling"]["asset_code"], o["selling"]["asset_issuer"])
        buy = Asset.native() if o["buying"]["asset_type"] == "native" else Asset(o["buying"]["asset_code"], o["buying"]["asset_issuer"])
        b.append_manage_sell_offer_op(selling=sel, buying=buy, amount="0", price=o["price"], offer_id=int(o["id"]))
    tx = b.set_timeout(60).build()
    tx.sign(kp)
    server.submit_transaction(tx)


def test_automatic_exits_and_kill_flatten_on_testnet(tmp_path):
    bot = Keypair.random()
    assert httpx.get("https://friendbot.stellar.org", params={"addr": bot.public_key}, timeout=60).status_code == 200
    dotenv = tmp_path / ".env"
    dotenv.write_text(f"BRIDGE_TOKEN={TOKEN}\n", encoding="utf-8")
    s = load_settings({"BRIDGE_TOKEN": TOKEN, "BRIDGE_STATE_DIR": str(tmp_path / "state"),
                       "TRADELOCKER_EMAIL": "e2e@example.com", "TRADELOCKER_PASSWORD": "x",
                       "TRADELOCKER_SERVER": "demo", "STELLAR_NETWORK": "testnet", "ALPHA_HIVE_ALLOW_LIVE": "0",
                       "STELLAR_EXIT_POLL_SECONDS": "3",
                       "STELLAR_BOT_PUBLIC_KEY": bot.public_key, "STELLAR_BOT_SECRET": bot.secret},
                      dotenv_path=dotenv)
    assert s.stellar_network == "testnet" and not s.allow_live
    helper = None
    with TestClient(create_app(s)) as c:     # context manager -> the background exit monitor runs
        _ok(c.post("/setup/passphrase", json={"passphrase": PASS}), "passphrase")
        h = {"X-Session-Token": _ok(c.post("/unlock", json={"passphrase": PASS}), "unlock")["token"]}
        print(f"\n  bot account (testnet, throwaway): {bot.public_key}")
        print("  trustline:", _ok(c.post("/stellar/trustline", json={"signer": "bot", "confirm": True}, headers=h), "tl")["result"]["hash"])
        print("  convert:", _ok(c.post("/stellar/convert", json={"direction": "xlm_to_usdc", "send_amount": "150",
                                                               "slippage_pct": 1.0, "confirm": True, "signer": "bot"},
                                       headers=h), "convert")["result"]["hash"])
        _ok(c.post("/stellar/mode", json={"mode": "TESTNET"}, headers=h), "arm")

        def wait_exit(order_id, reason, timeout=60):
            t0 = time.time()
            while time.time() - t0 < timeout:
                snap = _ok(c.get("/stellar/orders", headers=h), "snapshot")
                p = next((x for x in snap["positions"] if x["order_id"] == order_id), None)
                if p and p["status"] == "closed":
                    assert p["exit_reason"] == reason, p
                    return p, snap
                time.sleep(2)
            raise AssertionError(f"no {reason} exit within {timeout}s: {p}")

        def entry(stop, target, ref):
            body = {"symbol": "XLM-USDC", "side": "buy", "entry_ref": ref, "stop": round(stop, 7),
                    "target": round(target, 7), "risk_pct": 0.5, "risk": {"status": "approve"},
                    "queen": {"call": "LONG"}, "slippage_pct": 1.0}
            o = _ok(c.post("/stellar/orders", json=body, headers=h), "entry")["order"]
            assert o["status"] == "filled", o
            return o

        # 1. STOP: a stop between bid and ask is already hit at the bid -> the monitor sells.
        px = _ok(c.get("/stellar/orders", headers=h), "snap")["prices"]
        bid, ask = px["bid"], px["ask"]
        a = entry(bid + (ask - bid) / 2, ask * 1.08, ask)
        print(f"  A entry (stop {round(bid + (ask - bid) / 2, 7)}): {a['tx_hash']}")
        pa, _ = wait_exit(a["id"], "stop")
        print(f"  A stop exit @ {pa['exit_price']}: {pa['exit_tx']}")

        # 2. TARGET: target just above the ask; a helper account then bids above it on the testnet book.
        px = _ok(c.get("/stellar/orders", headers=h), "snap")["prices"]
        bid, ask = px["bid"], px["ask"]
        target = ask * 1.004
        b = entry(bid * 0.9, target, ask)
        print(f"  B entry (target {round(target, 7)}): {b['tx_hash']}")
        level = ask * 1.02
        below = sum(float(x["amount"]) for x in _book()["asks"] if float(x["price"]) <= level)
        helper = _helper_account()
        print("  helper bid moves the testnet book:", _helper_bid(*helper, level, below + 30))
        pb, _ = wait_exit(b["id"], "target")
        print(f"  B target exit @ {pb['exit_price']}: {pb['exit_tx']}")

        # 3. KILL: a fresh position (stop below the new bid) plus a resting offer; kill flattens both.
        px = _ok(c.get("/stellar/orders", headers=h), "snap")["prices"]
        bid, ask = px["bid"], px["ask"]
        k_entry = entry(bid * 0.9, ask * 1.2, ask)
        print(f"  C entry: {k_entry['tx_hash']}")
        k = _ok(c.post("/stellar/kill", json={"reason": "e2e"}, headers=h), "kill")
        assert k["kill_switch"] and k["disarmed"] and k["flatten"]["ok"], k
        print(f"  kill flatten sold {k['flatten']['sold_xlm']} XLM: {k['flatten']['order']['tx_hash']}")
        snap = _ok(c.get("/stellar/orders", headers=h), "snap")
        pc = next(x for x in snap["positions"] if x["order_id"] == k_entry["id"])
        assert pc["status"] == "closed" and pc["exit_reason"] == "kill_switch"
        assert snap["pnl"]["net_xlm"] == 0 and snap["open_offers"] == []
        assert c.post("/stellar/mode", json={"mode": "TESTNET"}, headers=h).status_code == 423
        print(f"  pnl {snap['pnl']}  drawdown {snap['drawdown']}  daily loss ${snap['daily']['loss_usd']}")
        assert bot.secret not in str(snap) and bot.secret not in (s.state_dir / "orders.jsonl").read_text()
    if helper:
        _helper_cleanup(helper[0], helper[1])
