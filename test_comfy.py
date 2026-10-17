from copy import deepcopy
import json
from pathlib import Path

import pytest

import comfy_diff as c

ROOT = Path(__file__).parent / "examples"


def api(**kwargs):
    return {"2": {"class_type": "KSampler", "inputs": kwargs}}


def editor():
    return {"nodes": [{"id": 7, "type": "Input"}, {"id": 2, "type": "Sampler"}],
            "links": [[89, 7, 0, 2, 0, "MODEL"]]}


def test_layout():
    a = editor()
    b = deepcopy(a)
    b["nodes"].reverse()
    b["nodes"][0].update(pos=[42, 19], size=[92, 110], color="#05b")
    b["links"][0][0] = 900
    assert c.compare(a, b) == []
