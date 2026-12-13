"""Write each Blender-modelled object's committed mesh for the course.

Usage, from the repository root (the object contract is in blender/README.md):

    BLENDER=~/.local/opt/blender-5.2.5-linux-x64/blender
    $BLENDER -b --factory-startup --python-exit-code 1 --python blender/export.py
    $BLENDER ... --python blender/export.py -- --check      # fail if a mesh is stale
    $BLENDER ... --python blender/export.py -- sack ladder  # only these
"""

from __future__ import annotations

import argparse
import importlib
import json
import pathlib
import sys

import bpy

ROOT = pathlib.Path(__file__).resolve().parent
OBJECTS = ROOT / "objects"
OUT = ROOT.parent / "src" / "game" / "course" / "model-meshes"
MAX_STAND_IN = 160

sys.path.insert(0, str(ROOT))
from objects import _kit  # noqa: E402


def make(module_name: str):
    """Builds, bakes, and cuts an object, and packs its mesh file's data."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    module = importlib.import_module(f"objects.{module_name}")
    model: _kit.Model = module.build()
    ground = _kit.bake_ao(model)
    _kit.cull_hidden(model, ground)
    half_height = model.size[1] / 2
    for part in model.parts:
        if part.finish.piece not in ("mineral", "coat"):
            raise ValueError(f"{model.name}: {part.object.name} has no piece {part.finish.piece!r}")
    pieces = {}
    for piece in ("mineral", "coat"):
        parts = [p for p in model.parts if p.finish.piece == piece]
        if parts:
            pieces[piece] = _kit.pack_piece(parts, half_height)
    stand_in = _kit.pack_stand_in(model.stand_in, half_height)
    data = {
        "model": model.name,
        "size": list(model.size),
        "triangles": sum(len(p["indices"]) // 3 for p in pieces.values()),
        "pieces": pieces,
        "standIn": stand_in,
    }
    return model, data


def build(module_name: str):
    model, data = make(module_name)
    pieces, stand_in = data["pieces"], data["standIn"]
    triangles = sum(len(p["indices"]) // 3 for p in pieces.values())
    stand_in_triangles = len(stand_in["indices"]) // 3
    if triangles > model.cap:
        counts = ", ".join(f"{p.object.name} {sum(len(f.vertices) - 2 for f in p.object.data.polygons)}" for p in model.parts)
        print(f"{model.name}: {counts}", file=sys.stderr)
        raise ValueError(f"{model.name}: {triangles} triangles (max {model.cap})")
    if stand_in_triangles > MAX_STAND_IN:
        raise ValueError(f"{model.name}: stand-in has {stand_in_triangles} triangles (max {MAX_STAND_IN})")
    half = [round(s / 2 * _kit.POSITION) for s in model.size]
    for label, positions in [(k, p["positions"]) for k, p in pieces.items()] + [("standIn", stand_in["positions"])]:
        for i, c in enumerate(positions):
            if abs(c) > half[i % 3]:
                raise ValueError(f"{model.name}: {label} vertex {i // 3} outside its box ({positions[i - i % 3:i - i % 3 + 3]})")
    text = json.dumps(data, separators=(",", ":")) + "\n"
    return OUT / f"{model.name}.json", text, triangles, stand_in_triangles


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="fail on a stale mesh")
    parser.add_argument("names", nargs="*", help="modules to build (default all)")
    args = parser.parse_args(argv)
    # Modules named with a leading underscore are shared helpers, not objects.
    names = args.names or sorted(p.stem for p in OBJECTS.glob("*.py") if not p.stem.startswith("_"))
    stale = []
    for name in names:
        path, text, triangles, stand_in = build(name.replace("-", "_"))
        if args.check:
            if not path.exists() or path.read_text() != text:
                stale.append(path.name)
            continue
        OUT.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        print(f"{path.name}: {triangles} triangles, stand-in {stand_in}, {len(text)} bytes")
    if stale:
        print("stale model meshes: " + ", ".join(stale), file=sys.stderr)
        return 1
    if args.check:
        print(f"{len(names)} model meshes up to date")
    return 0


if __name__ == "__main__":
    code = main()
    if code:
        raise SystemExit(code)
