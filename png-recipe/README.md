# PNG Recipe

[Compare two PNGs in your browser](https://sensmon3.github.io/comfy-diff/)

Drop in two original images from ComfyUI or Stable Diffusion WebUI. The first view shows only the settings that changed. Switch to **全部** to see every field the page could read.

![Four differences between the two sample sets of generation settings](preview.png)

The landscapes illustrate the built-in example. Your own images stay in the browser. The exported JSON omits filenames and positive and negative prompts. Model and LoRA names are included.

## What survives in the file?

- **ComfyUI** — Starting at each `KSampler` or `KSamplerAdvanced` in `prompt`, the reader follows the connections back to models, LoRAs and text encoders. Multiple samplers are matched by node ID. If only the editor `workflow` remains, the page shows a node count.
- **WebUI** — The reader splits `parameters` into the prompt, negative prompt and settings line beginning with `Steps`. Quoted model names can contain commas.
- **PNG** — The reader handles `tEXt`, `zTXt` and `iTXt` chunks. Integer seeds retain their original digits even beyond JavaScript's safe integer range. Dimensions come from the PNG header.

A messaging app may strip the metadata when it resizes a picture. In that case you may see only the dimensions. Some custom nodes also leave gaps.

## Run offline

Open `index.html` next to `recipe.js`, `ui.js` and `style.css`. For a single file, use Node.js 22 or newer in this directory and pick an unused output name.

~~~sh
node bundle.js PNG-Recipe.html
node --test test.js
~~~

Each image can be up to 48 MiB with up to 4 MiB of decoded text. Images over 16,777,216 pixels skip the preview but still get a metadata check. Compressed text requires a browser with `DecompressionStream`.

Tests build one-pixel PNGs in memory to check Unicode, long seeds, compressed chunks, corrupt checksums and repeated metadata.

[PNG text chunks](https://www.w3.org/TR/png-3/#11textinfo) · [ComfyUI image saving](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) · [WebUI image metadata](https://github.com/AUTOMATIC1111/stable-diffusion-webui/blob/master/modules/images.py)
