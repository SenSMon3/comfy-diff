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


@dataclass
class Node:
    kind: str
    params: dict = field(default_factory=dict)
    wires: dict = field(default_factory=dict)


def insert(nodes, key, kind):
    name = node_id(key)
    if name in nodes:
        raise ValueError(f"duplicate node {name}")
    if not isinstance(kind, str) or not kind:
        raise ValueError(f"node {name} has no type")
    nodes[name] = Node(kind)
    return nodes[name]


def api_nodes(prompt):
    nodes = {}
    for key, data in prompt.items():
        if not isinstance(data, dict) or not isinstance(data.get("inputs"), dict):
            raise ValueError(f"invalid API node {key}")
        node = insert(nodes, key, data.get("class_type"))
        for name, value in data["inputs"].items():
            reference = (
                isinstance(value, list) and len(value) == 2
                and isinstance(value[0], str) and type(value[1]) is int
            )
            if reference:
                node.wires[name] = (node_id(value[0]), port(value[1]))
            else:
                node.params[name] = value
    return nodes


def editor_nodes(records):
    nodes = {}
    for entry in records:
        if not isinstance(entry, dict):
            raise ValueError("invalid editor node")
        node = insert(nodes, entry.get("id"), entry.get("type"))
        values = entry.get("widgets_values", [])
        if isinstance(values, list):
            node.params = {f"widget[{i}]": v for i, v in enumerate(values)}
        elif isinstance(values, dict):
            node.params = {"widget." + k: v for k, v in values.items()}
        else:
            raise ValueError("unexpected widget values")
        node.params["mode"] = entry.get("mode", 0)
    return nodes


def wire(record):
    if isinstance(record, list) and len(record) >= 5:
        _, src, out, dst, slot = record[:5]
    elif isinstance(record, dict):
        src, out = record.get("origin_id"), record.get("origin_slot")
        dst, slot = record.get("target_id"), record.get("target_slot")
    else:
        raise ValueError("invalid link")
    return node_id(src), port(out), node_id(dst), port(slot)


def attach(nodes, records):
    for link in records:
        src, output, dst, slot = wire(link)
        if dst not in nodes:
            raise ValueError(f"link target {dst} is missing")
        pin = f"input[{slot}]"
        if pin in nodes[dst].wires:
            raise ValueError(f"two sources connected to {dst}.{pin}")
        nodes[dst].wires[pin] = (src, output)


def parse(obj):
    if isinstance(obj.get("nodes"), list):
        nodes = editor_nodes(obj["nodes"])
        links = obj.get("links", [])
        if not isinstance(links, list):
            raise ValueError("expected a list of links")
        attach(nodes, links)
        return "editor", nodes
    wrapped = obj.get("prompt")
    if isinstance(wrapped, dict) and not isinstance(wrapped.get("class_type"), str):
        obj = wrapped
    return "api", api_nodes(obj)


def ordered(keys):
    def key(x):
        return (0, int(x), x) if x.isascii() and x.isdecimal() else (1, 0, x)
    return sorted(keys, key=key)


def node_changes(old, new):
    for ident in ordered(old.keys() | new.keys()):
        a = old[ident].kind if ident in old else None
        b = new[ident].kind if ident in new else None
        if a != b:
            yield {"node": ident, "kind": "type", "field": "class", "old": a, "new": b}


def fields(ident, kind, old, new, ignore=()):
    for key in sorted(old.keys() | new.keys()):
        if key in ignore:
            continue
        if key in old and key in new:
            left, right = (json.dumps(d[key], sort_keys=True, allow_nan=False) for d in (old, new))
            if left == right:
                continue
        row = {"node": ident, "kind": kind, "field": key}
        if key in old:
            row["old"] = old[key]
        if key in new:
            row["new"] = new[key]
        yield row


def compare(left, right, ignore=()):
    old_format, old = parse(left)
    new_format, new = parse(right)
    if new_format != old_format:
        raise ValueError("export both sides in the same format")
    result = list(node_changes(old, new))
    for key in ordered(old.keys() & new.keys()):
        a, b = old[key], new[key]
        if a.kind != b.kind:
            continue
        result.extend(fields(key, "value", a.params, b.params, ignore))
        result.extend(fields(key, "wire", a.wires, b.wires))
    return result


def problems(nodes, registered=None):
    messages = []
    for key in ordered(nodes):
        node = nodes[key]
        if registered is not None and node.kind not in registered:
            messages.append(f"{key}: unregistered {node.kind}")
        for pin, (src, _) in sorted(node.wires.items()):
            if src not in nodes:
                messages.append(f"{key}.{pin}: missing source {src}")
    return messages


def without_values(changes):
    return [
        {k: v for k, v in row.items() if k not in ("old", "new")}
        if row["kind"] == "value" else row.copy()
        for row in changes
    ]


def describe(row):
    def show(side):
        if side not in row:
            return "∅"
        return json.dumps(row[side], ensure_ascii=False, sort_keys=True, allow_nan=False)

    prefix = f"{row['node']}.{row['field']} [{row['kind']}]"
    if not ({"old", "new"} & row.keys()):
        return prefix + " changed"
    return f"{prefix} {show('old')} → {show('new')}"


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("before", type=Path)
    cli.add_argument("after", type=Path)
    cli.add_argument("--registered", type=Path, help="saved object_info JSON")
    cli.add_argument("--ignore", action="append", default=[], metavar="PARAMETER")
    cli.add_argument("--hide-values", action="store_true")
    cli.add_argument("--json", action="store_true")
    opts = cli.parse_args(argv)
    try:
        before, after = load(opts.before), load(opts.after)
        changes = compare(before, after, opts.ignore)
        if opts.hide_values:
            changes = without_values(changes)
        available = load(opts.registered) if opts.registered else None
        warnings = problems(parse(after)[1], available)
        if opts.json:
            print(json.dumps({"changes": changes, "warnings": warnings},
                             ensure_ascii=False, indent=2, allow_nan=False))
        else:
            for row in changes:
                print(describe(row))
            for warning in warnings:
                print("! " + warning)
            if not (changes or warnings):
                print("No changes")
        return int(bool(changes or warnings))
    except (OSError, ValueError, RecursionError) as exc:
        cli.error(str(exc))


if __name__ == "__main__":
    raise SystemExit(main())
