import { GaussianSplats } from "@gramaziokohler/compas-pb-ts";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { convertToThreeJSGeometry, GAUSSIAN_SPLATS } from "../src/conversions";

// Spark needs WebGL and WebAssembly; record what the converter asks of it instead.
const created: { fileBytes: Uint8Array; fileType: string }[] = [];
vi.mock("@sparkjsdev/spark", () => {
  class SplatMesh extends THREE.Object3D {
    constructor(options: { fileBytes: Uint8Array; fileType: string }) {
      super();
      created.push(options);
    }
  }
  return { SplatMesh, SplatFileType: { SPZ: "spz" } };
});

describe("Gaussian splats", () => {
  it("become a group that receives a Spark splat mesh built from the SPZ bytes", async () => {
    const spz = new Uint8Array([0x1f, 0x8b, 1, 2, 3]);
    const splats = new GaussianSplats({ guid: "g", name: "scan", spz });

    const group = convertToThreeJSGeometry(splats);

    expect(group).toBeInstanceOf(THREE.Group);
    expect(group.name).toBe("scan");
    expect(group.userData[GAUSSIAN_SPLATS]).toBe(true);
    await vi.waitFor(() => expect(group.children).toHaveLength(1));
    const options = created.at(-1)!;
    expect(options.fileType).toBe("spz");
    expect(Array.from(options.fileBytes)).toEqual(Array.from(spz));
    // Spark gets its own copy of the bytes.
    expect(options.fileBytes).not.toBe(splats.spz);
  });
});
