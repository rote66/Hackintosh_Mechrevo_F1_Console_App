"""Compatibility entry point for the single full-package release review."""
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
result = subprocess.run(
    [sys.executable, str(root / "tests" / "review-release.py"), *sys.argv[1:]],
)
sys.exit(result.returncode)
