# comfy-diff

Compare two ComfyUI workflows. See which inputs changed and which cables moved, even if someone rearranged the whole canvas.

~~~sh
python comfy_diff.py examples/before.json examples/after.json
~~~

~~~text
8.seed [value] 17 → 23
8.steps [value] 20 → 28
8.model [wire] ["1", 0] → ["2", 0]
~~~

Node 8 now takes its model from node 2. The output slot is still 0. Pass `--ignore seed` to skip changes to the random seed.

Only have the rendered images? [Open PNG Recipe](https://sensmon3.github.io/comfy-diff/) to compare the metadata in two PNGs. The [source and offline instructions](https://github.com/SenSMon3/comfy-diff/tree/png-recipe/png-recipe) live on the `png-recipe` branch.

## Check for missing nodes

Save a copy of your ComfyUI `object_info` response or try the [sample registry](examples/registered.json).

~~~sh
python comfy_diff.py examples/before.json examples/after.json --registered examples/registered.json --json
~~~

The sample registry has no entry for `LocalAdapter`. The report flags `2: unregistered LocalAdapter` without importing custom nodes or connecting to ComfyUI.

## What counts as a change?

- Use two API exports or two editor workflows. API inputs have names. Editor widgets often have only an index such as `widget[0]`.
- Node IDs determine identity. Renumbering looks like a removal and an addition. Position, size and color are ignored.
- An API input shaped like `["1", 0]` is treated as a connection. A custom node that takes a literal pair in that format can confuse the comparison.
- `--hide-values` omits the old and new parameter values. Node names, IDs, field names and wiring remain visible.

Python 3.10+ with the standard library is enough. Exit codes are 0 for a match, 1 for changes or warnings, and 2 for invalid input. Install pytest to run `python -m pytest -q`.

[Workflow format](https://docs.comfy.org/specs/workflow_json) · [ComfyUI API example](https://github.com/Comfy-Org/ComfyUI/blob/master/script_examples/basic_api_example.py)
