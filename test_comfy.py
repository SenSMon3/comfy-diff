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


def test_links():
    b = editor()
    b["links"] = [{"origin_id": "7", "origin_slot": "0",
                   "target_id": 2, "target_slot": 0}]
    assert c.compare(editor(), b) == []


def test_mode():
    b = editor()
    b["nodes"][1]["mode"] = 4
    assert c.compare(editor(), b) == [
        {"node": "2", "kind": "value", "field": "mode", "old": 0, "new": 4}]


@pytest.mark.parametrize("values,key", [([0, 1], "widget[1]"), ({"steps": 7}, "widget.steps")])
def test_widgets(values, key):
    b = editor()
    b["nodes"][0]["widgets_values"] = values
    assert key in [row["field"] for row in c.compare(editor(), b)]


def test_missing():
    diff = c.compare(api(a=0, b=None), api(a=False, c=None))
    assert len(diff) == 3
    assert "new" not in diff[1] and "old" not in diff[2]
    assert "null → ∅" in c.describe(diff[1])


def test_ignore():
    assert c.compare(api(seed=12), api(seed=13), ["seed"]) == []
    diff = c.compare(api(seed=["3", 0]), api(seed=["3", 1]), ["seed"])
    assert [row["kind"] for row in diff] == ["wire"]


def test_unlike_exports():
    with pytest.raises(ValueError, match="same format"):
        c.compare(editor(), api(steps=15))
    assert not c.compare(api(steps=1), {"prompt": api(steps=1), "client_id": "x"})


def test_broken_target():
    b = editor()
    b["links"] *= 2
    with pytest.raises(ValueError, match="two sources"):
        c.parse(b)
    b["nodes"].pop()
    with pytest.raises(ValueError, match="target"):
        c.parse(b)


def test_missing_source():
    nodes = c.parse(api(model=["8", 0]))[1]
    assert c.problems(nodes, {}) == [
        "2: unregistered KSampler", "2.model: missing source 8"]


def test_replaced_type():
    b = api(unknown=True)
    b["2"]["class_type"] = "Other"
    diff = c.compare(api(seed=2), b)
    assert len(diff) == 1 and diff[0]["kind"] == "type"


def test_collisions(tmp_path):
    b = editor()
    b["nodes"].append({"id": "7", "type": "C"})
    with pytest.raises(ValueError, match="duplicate node"):
        c.parse(b)
    path = tmp_path / "dupe.json"
    path.write_text('{"n":1,"n":2}')
    with pytest.raises(ValueError, match="duplicate JSON"):
        c.load(path)


def test_without_values():
    changes = c.compare(api(text="tea"), api(text="milk"))
    report = c.without_values(changes)
    assert c.describe(report[0]) == "2.text [value] changed"
    assert "milk" not in json.dumps(report)
    assert changes[0]["old"] == "tea"


def test_order():
    assert c.ordered(["10", "1", "a", "02", "2"]) == ["1", "02", "2", "10", "a"]
    with pytest.raises(ValueError):
        c.node_id(True)
    with pytest.raises(ValueError):
        c.port(-1)


def test_cli(capsys):
    args = [str(ROOT / "before.json"), str(ROOT / "after.json")]
    assert c.main([*args, "--json"]) == 1
    data = json.loads(capsys.readouterr().out)
    assert [r["field"] for r in data["changes"]] == ["seed", "steps", "model"]
    assert not data["warnings"]
    assert c.main([args[0], args[0]]) == 0


def test_reverse():
    a, b = c.load(ROOT / "before.json"), c.load(ROOT / "after.json")
    direct = c.compare(a, b)
    reverse = c.compare(b, a)
    assert len(direct) == len(reverse) > 0
    for x, y in zip(direct, reverse, strict=True):
        assert x["old"] == y["new"] and x["new"] == y["old"]
