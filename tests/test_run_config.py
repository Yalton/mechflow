"""Repo test harness for the self-contained container run config (run.toml).

An unattended container job reads run.toml from a clean clone and runs the full
lifecycle (install -> build -> verify) without stalling. These checks assert
that the config is present, well-formed, and self-contained. They live in the
top-level tests/ folder and run with `pytest -q` from the repo root.
"""
from __future__ import annotations

import tomllib
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
RUN_TOML = REPO_ROOT / "run.toml"


def test_run_toml_present() -> None:
    assert RUN_TOML.exists(), "run.toml missing from the repo root"


def test_run_toml_parses() -> None:
    with RUN_TOML.open("rb") as f:
        data = tomllib.load(f)
    assert isinstance(data, dict), "run.toml top level must be a table"


def test_run_toml_has_full_lifecycle() -> None:
    with RUN_TOML.open("rb") as f:
        data = tomllib.load(f)
    for section in ("install", "build", "verify"):
        assert section in data, f"run.toml must document the {section} step"


def test_verify_command_is_repo_relative() -> None:
    with RUN_TOML.open("rb") as f:
        data = tomllib.load(f)
    cmd = str(data["verify"].get("command", ""))
    # A portable verify command runs from the repo root regardless of working
    # directory; it must not pin the authoring machine's absolute home path.
    assert "/home/" not in cmd and "/Users/" not in cmd, \
        "verify command should be repo-relative, not an absolute host path"


def test_verify_command_installs_its_own_dependencies() -> None:
    with RUN_TOML.open("rb") as f:
        data = tomllib.load(f)
    cmd = str(data["verify"].get("command", ""))
    # In a clean clone node_modules is absent; the verify command must install
    # from the lockfile so tests pass without a separate setup step.
    assert "pnpm install" in cmd, \
        "verify command must install deps from the lockfile for a clean clone"
