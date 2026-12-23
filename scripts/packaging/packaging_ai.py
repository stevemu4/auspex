"""Private offline Chinese-CLIP photo index. No network or user-controlled paths."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from tokenizers import Tokenizer

FILES = {
    "model_quantized.onnx": "a2c2849329eafb24100acec5a9421a39f8cb445296444c5c98855b69e5e7a751",
    "tokenizer.json": "7dfbf1966ebf99d471c3796e9b457329d2b2182b817e144f1e904b957745c839",
}
# Relative visual placement in this photo collection, not an absolute aesthetic or commercial judgment.
# De-biased rubric: removes co-branding ("联名") and minimalism ("简洁") biases so non-IP and rich-illustration packaging are evaluated fairly.
ROOT = Path(__file__).resolve().parent

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

TEXT_DIGEST = "8ba0bc932efb6de0e012fe4a5b279b8b21799ac820f485706440884d6cc7dc19"

def extract_text():
    import onnx
    original = ROOT / "model_quantized.onnx"
    if digest(original) != FILES[original.name]:
        raise ValueError("model checksum mismatch")
    with tempfile.TemporaryDirectory(dir=ROOT) as folder:
        target = Path(folder) / "text.onnx"
        onnx.utils.extract_model(str(original), str(target), ["input_ids", "attention_mask"],
                                 ["text_embeds"], infer_shapes=False)
        if digest(target) != TEXT_DIGEST:
            raise ValueError("unexpected text model")
        os.replace(target, ROOT / "text.onnx")

def load(text_only=False):
    model_file = "text.onnx" if text_only else "model_quantized.onnx"
    files = {"tokenizer.json": FILES["tokenizer.json"], model_file: TEXT_DIGEST if text_only else FILES[model_file]}
    for name, fingerprint in files.items():
        if digest(ROOT / name) != fingerprint:
            raise ValueError("model checksum mismatch")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    if text_only:
        options.intra_op_num_threads = 1
        options.enable_cpu_mem_arena = False
    model = ort.InferenceSession(str(ROOT / model_file), options, providers=["CPUExecutionProvider"])
    tok = Tokenizer.from_file(str(ROOT / "tokenizer.json"))
    tok.enable_truncation(max_length=52)
    tok.enable_padding()
    return model, tok

def encode(runtime, labels, pixels=None):
    model, tok = runtime
    batch = tok.encode_batch(labels)
    if pixels is None and len(model.get_inputs()) == 2:
        return model.run(["text_embeds"], {
            "input_ids": np.asarray([t.ids for t in batch], dtype=np.int64),
            "attention_mask": np.asarray([t.attention_mask for t in batch], dtype=np.int64),
        })[0], None
    if pixels is None:
        pixels = np.zeros((1, 3, 224, 224), dtype=np.float32)
    return model.run(["text_embeds", "image_embeds"], {
        "input_ids": np.asarray([t.ids for t in batch], dtype=np.int64),
        "attention_mask": np.asarray([t.attention_mask for t in batch], dtype=np.int64),
        "pixel_values": pixels,
    })

def palette(image):
    # Foreground-weighted HSV histogram with border attenuation to suppress studio/table backgrounds.
    arr = np.asarray(image.convert("HSV"), dtype=np.float32)
    h, s, v = np.moveaxis(arr, -1, 0)
    h *= 360 / 255
    yy, xx = np.mgrid[-1:1:h.shape[0]*1j, -1:1:h.shape[1]*1j]
    r2 = xx * xx + yy * yy
    weights = np.where(r2 > 1.1, 0.25, 1.0 - r2 * 0.35)
    vivid = (s >= 42) & (v >= 65)
    # Closed 315-345 deg magenta gap by folding vivid magenta into pink bin.
    pink = (((h >= 305) | (h < 12)) & (v >= 165) & (s >= 26) & (s <= 180)) | (vivid & (h >= 315) & (h < 345))
    bins = [pink, vivid & ((h >= 345) | (h < 13)) & ~pink,
            vivid & (h >= 13) & (h < 40), vivid & (h >= 40) & (h < 68),
            vivid & (h >= 68) & (h < 175), vivid & (h >= 175) & (h < 255),
            vivid & (h >= 255) & (h < 315), v < 52, (v > 222) & (s < 26)]
    denom = float(np.sum(weights)) or 1.0
    return [int(round(float(np.sum(weights * b)) / denom * 1000)) for b in bins]

def preprocess(path, palettes):
    with Image.open(path) as image:
        if image.width * image.height > 25000000:
            raise ValueError("oversized image")
        image = ImageOps.exif_transpose(image).convert("RGB")
        # Preserve aspect ratio via neutral-padded letterbox so tall cups & bags are not squashed.
        image = ImageOps.pad(image, (224, 224), method=Image.Resampling.BICUBIC, color=(245, 243, 238))
        palettes.append(palette(image))
        rgb = np.asarray(image) / 255.0
        return ((rgb - [0.48145466, 0.4578275, 0.40821073]) / [0.26862954, 0.26130258, 0.27577711]).transpose(2, 0, 1).astype(np.float32)

def build(site):
    spec = json.loads((site / "lib/packaging/spec.json").read_text())
    if spec["preprocess"] != "rgb-exif-pad224-bicubic-hsv-center-v1":
        raise ValueError("unexpected preprocessing profile")
    RUBRIC, STYLES = spec["rubric"], spec["styles"]
    root = site / "lib/merch"
    items = json.loads((root / "catalog.json").read_text())["rows"]
    photos = json.loads((root / "photos.json").read_text())
    pairs = {}
    for r in items:
        if r["kind"] == "主题包材" or r["form"] in spec["forms"]:
            pairs.setdefault((r["brand"], r["caseId"], r["name"]), set()).add(r.get("archiveCaseId"))
    def direct(p):
        for name in p["itemNames"]:
            for key in pairs.get((p["brand"], p["caseId"], name), ()):
                if not key or not p.get("archiveCaseId") or key == p["archiveCaseId"]:
                    return True
        return False
    ids = sorted({p["id"] for p in photos if direct(p)})
    if not ids or not all(re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", key) for key in ids):
        raise ValueError("invalid or empty photo list")
    runtime = load()
    prompts = [s for pair in RUBRIC for s in pair] + [s + "风格的饮品包装" for s in STYLES]
    text, _ = encode(runtime, prompts)
    features = []
    palettes = []
    for start in range(0, len(ids), 6):
        paths = [site / "merch-assets/full" / (key + ".webp") for key in ids[start:start + 6]]
        _, representations = encode(runtime, ["饮品包装"], np.stack([preprocess(p, palettes) for p in paths]))
        features.extend(representations)
        if start % 60 == 0:
            print(start, "/", len(ids), flush=True)
    matrix = np.stack(features)
    if not np.all(np.isfinite(matrix)) or not np.allclose(np.linalg.norm(matrix,axis=1), 1, atol=1e-3):
        raise ValueError("invalid features")
    similarities = matrix @ text.T
    margins = similarities[:, :6:2] - similarities[:, 1:6:2]
    # Scaled percentile ranks with ties assigned to the middle of their group.
    percentiles = []
    for column in margins.T:
        ref = np.sort(column)
        percentiles.append((np.searchsorted(ref, column) + np.searchsorted(ref, column, side="right")) / (2 * len(ref)))
    fingerprint = hashlib.sha256(json.dumps(
        [spec, [[p["id"],p["caseId"],p["brand"],p["itemNames"],p.get("archiveCaseId")] for p in photos],
         [[r["rowId"],r["caseId"],r["brand"],r["kind"],r["form"],r["name"],r.get("archiveCaseId")] for r in items]],
        separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
    entries = {}
    for i, key in enumerate(ids):
        style_scores = similarities[i, 6:]
        order = np.argsort(style_scores)[::-1]
        entry = {
            "palette": palettes[i],
            "vector": np.round(matrix[i] * 10000).astype(int).tolist(),
            "visual": [int(round(100 * p[i])) for p in percentiles],
            "style": STYLES[int(order[0])],
        }
        if len(order) > 1 and float(style_scores[order[0]] - style_scores[order[1]]) < 0.035:
            entry["secondaryStyle"] = STYLES[int(order[1])]
        entries[key] = entry
    with tempfile.NamedTemporaryFile(mode="w",dir=ROOT,delete=False) as out:
        json.dump({"model": spec["schema"], "fingerprint":fingerprint,"entries": entries}, out, ensure_ascii=False, separators=(",",":"),allow_nan=False)
    os.replace(out.name, ROOT / "index.json")
    print(len(entries), "indexed")

if __name__ == "__main__":
    os.umask(0o077)
    if len(sys.argv)==3 and sys.argv[1]=="build":
        build(Path(sys.argv[2]))
    elif sys.argv[1:]==["extract-text"]:
        extract_text()
    elif sys.argv[1:]==["query"]:
        q=sys.stdin.read(161).strip()
        if not 1<=len(q)<=160:
            raise ValueError("invalid query")
        text,_=encode(load((ROOT / "text.onnx").is_file()), [q, q+"的茶饮包装设计"])
        v=text.mean(axis=0)
        print(json.dumps((v/np.linalg.norm(v)).tolist(),allow_nan=False))
    else:
        raise SystemExit("use build SITE, extract-text or query")
