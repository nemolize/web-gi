"""Flatten Bitterli's Mitsuba 3 White Room scene into an untextured OBJ and MTL."""

import argparse
import math
from pathlib import Path
import xml.etree.ElementTree as ET


FLAT_ALBEDO = {
    "Apple": (0.40, 0.16, 0.04),
    "BlackMarble": (0.04, 0.04, 0.04),
    "BlackRaughtIron": (0.10, 0.10, 0.10),
    "Books": (0.21, 0.16, 0.12),
    "BushLogo": (0.50, 0.50, 0.50),
    "CandleHolders": (0.12, 0.12, 0.12),
    "Carpet": (0.39, 0.35, 0.30),
    "CeilingLampshade": (0.78, 0.74, 0.67),
    "ChromeHandle": (0.50, 0.50, 0.50),
    "Cushion": (0.32, 0.39, 0.13),
    "Cushion1": (0.29, 0.18, 0.31),
    "Cushion3": (0.43, 0.31, 0.24),
    "DrawerHandles": (0.50, 0.50, 0.50),
    "DullSteel": (0.40, 0.40, 0.40),
    "Floor": (0.43, 0.29, 0.17),
    "LampshaderOuter": (0.59, 0.48, 0.40),
    "LargePicture": (0.44, 0.44, 0.44),
    "Picture": (0.36, 0.27, 0.21),
    "RadiatorKnobOuter": (0.35, 0.35, 0.35),
    "RadioDialBack": (0.50, 0.28, 0.09),
    "RadioDialLine": (0.60, 0.60, 0.60),
    "RadioDialRed": (0.47, 0.15, 0.06),
    "RadioEdges": (0.50, 0.50, 0.50),
    "SmallPictureA": (0.44, 0.41, 0.38),
    "SmallPictureB": (0.44, 0.41, 0.38),
    "SmallPictureC": (0.44, 0.41, 0.38),
    "SmallPictureD": (0.44, 0.41, 0.38),
    "Steel": (0.47, 0.47, 0.47),
    "TvBevel": (0.02, 0.02, 0.02),
    "TvScreen": (0.035, 0.035, 0.035),
}


def albedo(bsdf):
    for rgb in bsdf.iter("rgb"):
        if rgb.get("name") in ("reflectance", "diffuse_reflectance"):
            return tuple(map(float, rgb.attrib["value"].split(",")))
    return FLAT_ALBEDO[bsdf.attrib["id"].removesuffix("BSDF")]


def geometry(shape, source_dir):
    kind = shape.attrib["type"]
    if kind == "rectangle":
        return [(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [
            (1, 2, 3),
            (1, 3, 4),
        ]
    if kind != "obj":
        raise ValueError(f"Unsupported shape: {kind}")
    filename = shape.find("string[@name='filename']").attrib["value"]
    vertices = []
    faces = []
    with (source_dir / filename).open() as obj:
        for line in obj:
            if line.startswith("v "):
                vertices.append(tuple(map(float, line.split()[1:])))
            elif line.startswith("f "):
                face = tuple(int(corner.split("/")[0]) for corner in line.split()[1:])
                if len(face) != 3 or any(i < 1 or i > len(vertices) for i in face):
                    raise ValueError(f"Expected indexed triangles in {filename}: {line}")
                faces.append(face)
    return vertices, faces


def matrix(transform):
    if len(transform) != 1 or transform[0].tag != "matrix":
        raise ValueError("Expected a single Mitsuba matrix transform")
    values = tuple(map(float, transform[0].attrib["value"].split()))
    if len(values) != 16 or values[12:] != (0, 0, 0, 1):
        raise ValueError("Expected a row-major affine matrix")
    return values


def transform_point(vertex, transform):
    x, y, z = vertex
    return tuple(
        transform[i] * x + transform[i + 1] * y + transform[i + 2] * z + transform[i + 3]
        for i in (0, 4, 8)
    )


def convert(source, output):
    scene = ET.parse(source).getroot()
    camera = matrix(scene.find("sensor/transform[@name='to_world']"))
    length = math.hypot(camera[2], camera[10])
    back_x, back_z = -camera[2] / length, -camera[10] / length
    output.parent.mkdir(parents=True, exist_ok=True)
    mtl_path = output.with_suffix(".mtl")
    with output.open("w", newline="\n") as obj, mtl_path.open("w", newline="\n") as mtl:
        obj.write(f"mtllib {mtl_path.name}\n")
        offset = 0
        used = set()
        for shape in scene.findall("shape"):
            if shape.find("emitter") is not None:
                continue
            material = shape.find("ref").attrib["id"]
            if material == "RadioGlassBSDF":
                continue
            if material not in used:
                bsdf = scene.find(f"bsdf[@id='{material}']")
                r, g, b = albedo(bsdf)
                mtl.write(f"newmtl {material}\nKd {r} {g} {b}\n")
                used.add(material)
            obj.write(f"usemtl {material}\n")
            vertices, faces = geometry(shape, source.parent)
            transform = matrix(shape.find("transform[@name='to_world']"))
            for vertex in vertices:
                x, y, z = transform_point(vertex, transform)
                x, y, z = x - camera[3], y - camera[7], z - camera[11]
                # Align the source camera's horizontal view with the default view.
                vx = 0.5 + 0.25 * (back_z * x - back_x * z)
                vy = 0.5 + 0.25 * y
                vz = 2.0 + 0.25 * (back_x * x + back_z * z)
                obj.write(f"v {vx:.9f} {vy:.9f} {vz:.9f}\n")
            for a, b, c in faces:
                obj.write(f"f {offset + a} {offset + b} {offset + c}\n")
            offset += len(vertices)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Path to scene_v3.xml")
    parser.add_argument("output", type=Path, help="Path to the intermediate OBJ")
    args = parser.parse_args()
    convert(args.source, args.output)
