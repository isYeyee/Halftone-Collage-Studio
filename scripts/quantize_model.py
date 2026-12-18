"""Build the browser cutout model: DETR ResNet-50 panoptic, weight-only int8, split into parts.

    pip install onnx numpy
    python scripts/quantize_model.py path/to/model.onnx public/models

Source (Apache-2.0): https://huggingface.co/Xenova/detr-resnet-50-panoptic (onnx/model.onnx)

The stock `model_quantized.onnx` also rounds activations, which ruins the large
building masks. Here only the weights are int8 (per channel) and activations stay
float32: same ~44 MB size, near full-precision masks. Parts stay below 25 MB so
static hosts with a per-file limit (e.g. Cloudflare Pages) accept them.
"""
import json
import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

NAME, PART = "detr-panoptic-int8", 16 * 1024 * 1024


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


def main(src, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    data = quantize(onnx.load(src)).SerializeToString()
    parts = []
    for i in range(0, len(data), PART):
        p = out / f"{NAME}.part{i // PART}.bin"
        p.write_bytes(data[i:i + PART])
        parts.append(p.name)
    (out / "manifest.json").write_text(json.dumps({"name": NAME, "version": 1, "bytes": len(data), "parts": parts}, indent=2))
    print(f"{len(data) / 1e6:.1f} MB in {len(parts)} parts")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
