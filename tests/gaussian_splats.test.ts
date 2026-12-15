import { GaussianSplats, SpzSplats } from "@gramaziokohler/compas-pb-ts";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  convertToThreeJSGeometry,
  GAUSSIAN_SPLATS,
  gaussianSplatsToPly,
} from "../src/conversions";

// Spark needs WebGL and WebAssembly; record what the converter asks of it instead.
type SplatMeshOptions = {
  fileBytes: Uint8Array;
  fileType: string;
  extSplats?: boolean;
};
const created: SplatMeshOptions[] = [];
vi.mock("@sparkjsdev/spark", () => {
  class SplatMesh extends THREE.Object3D {
    constructor(options: SplatMeshOptions) {
      super();
      created.push(options);
    }
  }
  return { SplatMesh, SplatFileType: { SPZ: "spz", PLY: "ply" } };
});

function readPly(bytes: Uint8Array) {
  const text = new TextDecoder().decode(bytes);
  const headerEnd = text.indexOf("end_header\n") + "end_header\n".length;
  const header = text.slice(0, headerEnd);
  const properties = [...header.matchAll(/property float (\w+)/g)].map(
    (match) => match[1]!,
  );
  const count = Number(/element vertex (\d+)/.exec(header)![1]);
  const view = new DataView(bytes.buffer, bytes.byteOffset + headerEnd);
  const vertex = (index: number) =>
    Object.fromEntries(
      properties.map((property, column) => [
        property,
        view.getFloat32((index * properties.length + column) * 4, true),
      ]),
    );
  return { header, properties, count, vertex };
}

function splats(degree: number, positions: number[]): GaussianSplats {
  const count = positions.length / 3;
  const coefficients = (degree + 1) ** 2;
  return new GaussianSplats({
    guid: "g",
    name: "scan",
    degree,
    positions,
    scales: Array.from({ length: 3 * count }, () => 0.5),
    rotations: Array.from({ length: count }, () => [1, 0, 0, 0]).flat(),
    opacities: Array.from({ length: count }, () => 0.75),
    sh: Array.from({ length: 3 * coefficients * count }, (_, i) => i / 100),
  });
}

describe("SPZ splats", () => {
  it("become a group that receives a Spark splat mesh built from the SPZ bytes", async () => {
    const spz = new Uint8Array([0x1f, 0x8b, 1, 2, 3]);
    const input = new SpzSplats({ guid: "g", name: "scan", data: spz });

    const group = convertToThreeJSGeometry(input);

    expect(group).toBeInstanceOf(THREE.Group);
    expect(group.name).toBe("scan");
    expect(group.userData[GAUSSIAN_SPLATS]).toBe(true);
    await vi.waitFor(() => expect(group.children).toHaveLength(1));
    const options = created.at(-1)!;
    expect(options.fileType).toBe("spz");
    expect(options.extSplats).toBe(false);
    expect(Array.from(options.fileBytes)).toEqual(Array.from(spz));
    // Spark gets its own copy of the bytes.
    expect(options.fileBytes).not.toBe(input.spz);
  });
});

describe("Gaussian splats", () => {
  it("become a group at the center of the splats that receives a PLY splat mesh", async () => {
    const input = splats(1, [2600000, 1200000, 500, 2600010, 1200020, 510]);

    const group = convertToThreeJSGeometry(input);

    expect(group.name).toBe("scan");
    expect(group.userData[GAUSSIAN_SPLATS]).toBe(true);
    expect(group.position.toArray()).toEqual([2600005, 1200010, 505]);
    await vi.waitFor(() => expect(group.children).toHaveLength(1));
    const options = created.at(-1)!;
    expect(options.fileType).toBe("ply");
    // Spark keeps the positions as 32-bit floats.
    expect(options.extSplats).toBe(true);
    const ply = readPly(options.fileBytes);
    expect(ply.count).toBe(2);
    // Positions relative to the group keep their precision as 32-bit floats.
    expect(ply.vertex(1)).toMatchObject({ x: 5, y: 10, z: 5 });
  });

  it("are written in the layout of 3D Gaussian splatting", () => {
    const ply = readPly(
      gaussianSplatsToPly(splats(1, [1, 2, 3]), new THREE.Vector3()),
    );
    expect(
      ply.header.startsWith("ply\nformat binary_little_endian 1.0\n"),
    ).toBe(true);
    expect(ply.properties).toHaveLength(3 + 3 + 9 + 1 + 3 + 4);
    const vertex = ply.vertex(0);
    expect(vertex).toMatchObject({ x: 1, y: 2, z: 3, rot_0: 1, rot_1: 0 });
    expect(vertex.opacity).toBeCloseTo(Math.log(0.75 / 0.25), 6);
    expect(vertex.scale_0).toBeCloseTo(Math.log(0.5), 6);
    // f_dc is the first coefficient; f_rest holds all coefficients of red, then green, then blue.
    expect(vertex.f_dc_1).toBeCloseTo(0.01, 6);
    expect(vertex.f_rest_0).toBeCloseTo(0.03, 6);
    expect(vertex.f_rest_1).toBeCloseTo(0.06, 6);
    expect(vertex.f_rest_3).toBeCloseTo(0.04, 6);
  });

  it("drop spherical harmonics above degree 3, which Spark does not render", () => {
    const ply = readPly(
      gaussianSplatsToPly(splats(4, [0, 0, 0]), new THREE.Vector3()),
    );
    expect(
      ply.properties.filter((name) => name.startsWith("f_rest_")),
    ).toHaveLength(45);
  });
});
