"""The local web app serves the same terminal page as GitHub Pages at /terminal/,
so the Live session tab can reach the bridge from 127.0.0.1."""
import pytest

flask = pytest.importorskip("flask")

from web.app import app  # noqa: E402


@pytest.fixture()
def client():
    app.config["TESTING"] = True
    return app.test_client()


def test_terminal_page_served(client):
    r = client.get("/terminal/")
    assert r.status_code == 200
    body = r.get_data(as_text=True)
    assert 'id="liveView"' in body and 'vendor/live-view.js' in body
    assert 'vendor/live-convert.js' in body
    assert 'vendor/live-wizard.js' in body
    assert 'id="liveWizard"' in body
    assert 'id="wizSkip"' in body and 'id="wizOpen"' in body


def test_terminal_redirect_keeps_query(client):
    r = client.get("/terminal?mode=live")
    assert r.status_code in (301, 302, 308)
    assert r.headers["Location"].endswith("/terminal/?mode=live")


def test_terminal_vendor_scripts(client):
    assert client.get("/terminal/vendor/live-view.js").status_code == 200
    assert client.get("/terminal/vendor/live-convert.js").status_code == 200
    assert client.get("/terminal/vendor/live-wizard.js").status_code == 200
    assert client.get("/terminal/vendor/../index.html").status_code == 404
    assert client.get("/terminal/vendor/nope.js").status_code == 404
