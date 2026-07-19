"""Compare ComfyUI API prompts or editor workflows without running either graph."""

from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import json
from pathlib import Path


def load(path):
    def unique(items):
        obj = {}
        for name, value in items:
            if name in obj:
                raise ValueError("duplicate JSON key")
            obj[name] = value
        return obj

    obj = json.loads(Path(path).read_text("utf-8-sig"), object_pairs_hook=unique)
    if not isinstance(obj, dict):
        raise ValueError("expected a JSON object")
    return obj


def node_id(raw):
    if type(raw) not in (int, str) or not str(raw).strip():
        raise ValueError("invalid node id")
    return str(raw)


def port(raw):
    if type(raw) is int and raw >= 0:
        return raw
    if isinstance(raw, str) and raw.isascii() and raw.isdecimal():
        return int(raw)
    raise ValueError("expected a nonnegative port index")
