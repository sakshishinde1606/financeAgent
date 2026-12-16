import sys
from pathlib import Path

import pytest

ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import main  # noqa: E402


@pytest.fixture(autouse=True)
def block_yfinance_network(monkeypatch):
    def _blocked(*args, **kwargs):
        raise AssertionError("Tests must not make yfinance network calls")

    monkeypatch.setattr(main.yf, "Ticker", _blocked)
