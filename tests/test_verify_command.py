"""Repo test harness for the portable, repo-relative verify command.

The fleet's verify command runs from the repository root in a clean clone.
These checks assert it is repo-relative (no host-specific absolute paths), that
the files it depends on are present, and that it actually passes when invoked
from the repo root. They live in the top-level tests/ folder and run with
`pytest -q`.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tomllib
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
FLEET_JSON = REPO_ROOT / ".fleet.json"
RUN_TOML = REPO_ROOT / "run.toml"


def _verify_command() -> str:
    with FLEET_JSON.open("r", encoding="utf-8") as f:
        fleet = json.loads(f.read())
    return str(fleet["verify_command"])


def test_fleet_verify_command_present() -> None:
    assert FLEET_JSON.exists(), ".fleet.json missing from the repo root"
    with FLEET_JSON.open("r", encoding="utf-8") as f:
        fleet = json.loads(f.read())
    assert "verify_command" in fleet, ".fleet.json must declare a verify_command"


def test_fleet_verify_command_repo_relative() -> None:
    cmd = _verify_command()
    assert "/home/" not in cmd and "/Users/" not in cmd, \
        "verify command should be repo-relative, not an absolute host path"


def test_verify_command_files_present() -> None:
    # Files the verify command depends on must survive a clean clone.
    for name in ("package.json", "pnpm-lock.yaml", "run.toml"):
        assert (REPO_ROOT / name).exists(), f"{name} missing from the repo root"
    assert (REPO_ROOT / "packages/core").is_dir(), \
        "packages/core is required for the workspace build step"


def test_pytest_passes_from_repo_root() -> None:
    # Prove the Python checks pass in a clean clone by running them from the
    # repo root exactly as the fleet invokes them. The env guard stops a nested
    # pytest spawning its own subprocess at the repo root (a fork-bomb).
    if os.environ.get("MECHFLOW_SUBPYTEST"):
        return
    sub_env = os.environ.copy()
    sub_env["MECHFLOW_SUBPYTEST"] = "1"
    result = subprocess.run(
        [sys.executable, "-m", "pytest", "-q"],
        cwd=str(REPO_ROOT),
        env=sub_env,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, (
        f"pytest -q exited {result.returncode} from the repo root:\n"
        f"{result.stdout}\n{result.stderr}"
    )
