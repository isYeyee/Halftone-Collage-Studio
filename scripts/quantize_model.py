"""Build the browser cutout model: DETR ResNet-50 panoptic, weight-only int8, in two stages.

    pip install onnx numpy
    python scripts/quantize_model.py path/to/model.onnx public/models

Source (Apache-2.0): https://huggingface.co/Xenova/detr-resnet-50-panoptic (onnx/model.onnx)

Quantizing: the stock `model_quantized.onnx` also rounds activations, which ruins the large
building masks. Here only the weights are int8 (per channel) and activations stay float32:
same ~44 MB size, near full-precision masks.

Splitting: the original graph draws masks for all 100 object queries in one batch, which needs
1.5-2.4 GB and makes phone browsers kill the tab. `find` runs the network up to the object list;
`mask` draws the mask of a single query. Running `mask` only for the objects that were found gives
the same masks in about 0.3 GB.

Parts stay below 25 MB so static hosts with a per-file limit (e.g. Cloudflare Pages) accept them.
"""
import json
import sys
from pathlib import Path

import numpy as np
import onnx
import onnx.utils
from onnx import TensorProto, helper, numpy_helper

NAME, VERSION, PART = "detr-panoptic-int8", 2, 16 * 1024 * 1024

# Tensors handed from `find` to `mask`, with the names the web worker uses.
QUERY = "/decoder/layernorm/Add_1_output_0"
MASK = "/mask_head/out_lay/Conv_output_0"
SHARED = {
    "/Reshape_2_output_0": "memory",
    "/Not_output_0": "padding",
    "/input_projection/Conv_output_0": "src",
    "/mask_head/adapter1/Conv_output_0": "feat1",
    "/mask_head/adapter2/Conv_output_0": "feat2",
    "/mask_head/adapter3/Conv_output_0": "feat3",
}


def quantize(model):
    if model.opset_import[0].version < 13:
        model = onnx.version_converter.convert_version(model, 13)
    g, inits, nodes = model.graph, [], []
    for t in g.initializer:
        a = numpy_helper.to_array(t)
        if t.data_type != TensorProto.FLOAT or a.size < 4096 or a.ndim < 2:
            inits.append(t)
            continue
        axis = 1 if a.ndim == 2 else 0
        scale = np.maximum(np.abs(a).max(tuple(i for i in range(a.ndim) if i != axis)), 1e-12) / 127
        shape = [1] * a.ndim
        shape[axis] = -1
        q = np.clip(np.round(a / scale.reshape(shape)), -127, 127).astype(np.int8)
        n = t.name
        inits += [numpy_helper.from_array(q, n + "_q"),
                  numpy_helper.from_array(scale.astype(np.float32), n + "_s"),
                  numpy_helper.from_array(np.zeros(len(scale), np.int8), n + "_z")]
        nodes.append(helper.make_node("DequantizeLinear", [n + "_q", n + "_s", n + "_z"], [n], name=n + "_dq", axis=axis))
    old = list(g.node)
    del g.initializer[:], g.node[:]
    g.initializer.extend(inits)
    g.node.extend(nodes + old)
    return model


def split(model):
    x = onnx.utils.Extractor(onnx.shape_inference.infer_shapes(model))
    find = x.extract_model(["pixel_values", "pixel_mask"], ["logits", QUERY, *SHARED])
    mask = x.extract_model([QUERY, *SHARED], [MASK])
    # The mask head repeats the image features once per query: 100 times, now once.
    for node in mask.graph.node:
        if node.op_type == "Constant":
            a = numpy_helper.to_array(node.attribute[0].t)
            if a.size and (a == 100).any():
                node.attribute[0].t.CopyFrom(numpy_helper.from_array(np.where(a == 100, 1, a).astype(a.dtype)))
    names = {QUERY: "query", MASK: "mask", **SHARED}
    for g in (find.graph, mask.graph):
        del g.value_info[:]
        for node in g.node:
            for io in (node.input, node.output):
                for i, name in enumerate(io):
                    io[i] = names.get(name, name)
        for v in (*g.input, *g.output):
            v.name = names.get(v.name, v.name)
            for d in v.type.tensor_type.shape.dim:
                d.Clear()
    return {"find": find, "mask": mask}


def main(src, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    manifest = {"name": NAME, "version": VERSION}
    for stage, model in split(quantize(onnx.load(src))).items():
        data = model.SerializeToString()
        parts = []
        for i in range(0, len(data), PART):
            p = out / f"{NAME}-{stage}.part{i // PART}.bin"
            p.write_bytes(data[i:i + PART])
            parts.append(p.name)
        manifest[stage] = {"bytes": len(data), "parts": parts}
        print(f"{stage}: {len(data) / 1e6:.1f} MB in {len(parts)} part(s)")
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
