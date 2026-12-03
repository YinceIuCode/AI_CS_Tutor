#!/usr/bin/env bash

set -e

if [ ! -d ".venv" ]; then
  python3 -m venv .venv
  .venv/bin/python -m pip install --upgrade pip
  .venv/bin/pip install -e ".[dev]"
fi

.venv/bin/python -m ruff check --fix
