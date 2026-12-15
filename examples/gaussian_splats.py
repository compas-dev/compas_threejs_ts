"""Write Gaussian splats as a compas_pb message of exact arrays for `gaussian_splats.html`.

The splats are stood upright in Python, from the Y-up frame of SPZ files to Z-up.
Exact arrays are about ten times larger than SPZ, so the spherical harmonics can be
truncated to a lower degree.

Usage:

    python examples/gaussian_splats.py racoonfamily.spz examples/data/raccoons.pb --degree 1

Then open `/examples/gaussian_splats.html?pb=data/raccoons.pb&upright=0` with the
camera options this script prints.

With `--swiss`, the splats are moved to Swiss (LV95) coordinates. The message keeps
them exact, but Spark transforms splats to world coordinates as 32-bit floats on the
GPU, so it renders them quantized to about 25 cm until the viewer renders large
coordinates relative to the camera.
"""

import argparse
import math

import numpy
from compas.geometry import GaussianSplats, Rotation, Translation
from compas_pb import pb_dump_bts

# ETH Zurich, Hönggerberg campus, in LV95 metres.
ORIGIN = (2679250.0, 1251800.0, 520.0)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", help="an SPZ or 3DGS PLY file")
    parser.add_argument("target", help="the compas_pb message to write")
    parser.add_argument("--degree", type=int, help="truncate the spherical harmonics to this degree")
    parser.add_argument("--swiss", action="store_true", help="move the splats to Swiss (LV95) coordinates")
    args = parser.parse_args()

    if args.source.endswith(".ply"):
        splats = GaussianSplats.from_ply(args.source)
    else:
        splats = GaussianSplats.from_spz(args.source)
    splats.name = "raccoons"

    if args.degree is not None and args.degree < splats.degree:
        coefficients = (args.degree + 1) ** 2
        splats = GaussianSplats(
            positions=splats.positions,
            scales=splats.scales,
            rotations=splats.rotations,
            opacities=splats.opacities,
            sh=splats.sh[:, :coefficients],
            antialiased=splats.antialiased,
            name=splats.name,
        )

    origin = ORIGIN if args.swiss else (0.0, 0.0, 0.0)
    upright = Rotation.from_axis_and_angle([1, 0, 0], math.pi / 2)
    splats.transform(Translation.from_vector(origin) * upright)

    data = pb_dump_bts(splats)
    with open(args.target, "wb") as f:
        f.write(data)

    target = numpy.array(origin) + [0.06, 0.94, -0.6]
    camera = numpy.array(origin) + [0.5, -1.2, -0.5]
    print(f"{len(splats)} splats of degree {splats.degree}: {len(data) / 1e6:.1f} MB")
    print("?camera={}&target={}".format(*(",".join(f"{v:.2f}" for v in p) for p in (camera, target))))


if __name__ == "__main__":
    main()
