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
