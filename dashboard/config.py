"""Paths are independent of the shell's working directory."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
DATA_DIR = ROOT / "data"
DEMO_BOOK = "预占示例.xlsx"
HOST = "127.0.0.1"
PORT = 8766
ADDRESS = f"{HOST}:{PORT}"
ORIGIN = f"http://{ADDRESS}"
