import type { PluginViewer } from "../../src/library/plugins";

interface E2EPoint {
  x: number;
  y: number;
  z: number;
}

declare global {
  interface Window {
    __e2e: {
      viewer: PluginViewer | null;
      errors: string[];
      bounds(): { guid: string; min: E2EPoint; max: E2EPoint }[];
      vertices(): { guid: string; vertices: E2EPoint[] }[];
    };
  }
}

import { expect, test } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { createServer } from "node:net";

const external = process.env.COMPAS_E2E_URL;
let backend = external ?? "";
const python = process.env.COMPAS_PYTHON;
let server: ChildProcess | undefined;
let cases: string[] = [];
const errors: string[] = [];

test.describe.configure({ mode: "serial" });
test.skip(
  !external && !python,
  "Set COMPAS_PYTHON or COMPAS_E2E_URL for real backend integration",
);

test.beforeAll(async ({ request }) => {
  test.setTimeout(60_000);
  if (!external) {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((resolve, reject) =>
      probe.close((error) => (error ? reject(error) : resolve())),
    );
    backend = `http://127.0.0.1:${port}`;
    server = spawn(
      python!,
      [
        path.resolve(
          import.meta.dirname,
          "../../../compas_threejs/tests/browser_backend.py",
        ),
      ],
      {
        env: { ...process.env, COMPAS_E2E_PORT: new URL(backend).port },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    server.stdout?.on("data", () => {});
    server.stderr?.on("data", (data) => errors.push(String(data)));
  }
  await expect
    .poll(
      async () => {
        if (server?.exitCode != null) throw new Error(errors.join("\n"));
        try {
          return (await request.get(`${backend}/e2e/cases`)).ok();
        } catch {
          return false;
        }
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  cases = (await (await request.get(`${backend}/e2e/cases`)).json()).cases;
});
test.afterAll(async () => {
  server?.kill("SIGINT");
});

const names = [
  "Point",
  "Vector",
  "Frame",
  "Plane",
  "Line",
  "Polyline",
  "Polygon",
  "Pointcloud",
  "Arc",
  "Circle",
  "Ellipse",
  "Bezier",
  "LineCurve",
  "Hyperbola",
  "Parabola",
  "Box",
  "Sphere",
  "Cone",
  "Cylinder",
  "Capsule",
  "Torus",
  "Polyhedron",
  "PolygonalSurface",
  "PlanarRegion",
  "PlanarSurface",
  "SphericalSurface",
  "CylindricalSurface",
  "ConicalSurface",
  "ToroidalSurface",
  "Mesh",
  "Brep",
  "ExternalBrep",
  "NurbsCurve",
  "NurbsSurface",
];

for (const name of names) {
  test(`${name}: Python → protobuf → WebSocket → WebGL`, async ({
    page,
    request,
  }, testInfo) => {
    test.skip(
      !cases.includes(name),
      "Requires a backend that constructs this geometry",
    );
    const browserErrors: string[] = [];
    page.on("pageerror", (error) => browserErrors.push(error.message));
    await request.post(`${backend}/e2e/clear`);
    const port = new URL(backend).port;
    await page.goto(`/tests/browser/fixtures/compas3.html?port=${port}`);
    await expect
      .poll(() => page.evaluate(() => Boolean(window.__e2e?.viewer)))
      .toBe(true);
    const loaded = await request.post(`${backend}/e2e/load/${name}`);
    expect(loaded.ok(), await loaded.text()).toBe(true);
    await expect
      .poll(() => page.evaluate(() => window.__e2e.bounds().length))
      .toBe(1);
    const data = await page.evaluate(() => {
      return {
        vertices: window.__e2e.vertices(),
        bounds: window.__e2e.bounds(),
        errors: window.__e2e.errors,
        webgl: Boolean(window.__e2e.viewer?.three.canvas.getContext("webgl2")),
      };
    });
    expect(data.errors).toEqual([]);
    expect(browserErrors).toEqual([]);
    expect(data.webgl).toBe(true);
    expect(data.vertices.length).toBeGreaterThan(0);
    expect(
      data.vertices.flatMap((entry) => entry.vertices).length,
    ).toBeGreaterThan(0);
    for (const entry of data.vertices)
      for (const vertex of entry.vertices)
        expect(
          Object.values(vertex).every((value) => Number.isFinite(value)),
        ).toBe(true);
    const rendered = await page
      .locator("canvas")
      .screenshot({ path: testInfo.outputPath(`${name}.png`) });
    await request.post(`${backend}/e2e/clear`);
    await expect
      .poll(() => page.evaluate(() => window.__e2e.bounds().length))
      .toBe(0);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const empty = await page.locator("canvas").screenshot();
    expect(
      rendered.equals(empty),
      "Geometry must change the actual canvas pixels",
    ).toBe(false);
  });
}

for (const name of ["Box", "PolygonalSurface", "Brep", "ExternalBrep"]) {
  test(`${name}: transform, reconnect replay, callback, and remove`, async ({
    page,
    request,
  }) => {
    test.skip(!cases.includes(name));
    await request.post(`${backend}/e2e/load/${name}`);
    const url = `/tests/browser/fixtures/compas3.html?port=${new URL(backend).port}`;
    await page.goto(url);
    await expect
      .poll(() =>
        page.evaluate(
          () => (window.__e2e?.viewer ? window.__e2e.bounds() : []).length ?? 0,
        ),
      )
      .toBe(1);
    const before = await page.evaluate(() => window.__e2e.bounds()[0]);
    if (!before) throw new Error("Expected rendered object bounds");
    await request.post(`${backend}/e2e/transform`);
    await expect
      .poll(() =>
        page.evaluate(() => window.__e2e.bounds().map((b) => b.min.x)),
      )
      .toEqual([before.min.x + 3]);
    await page.reload();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window.__e2e?.viewer ? window.__e2e.bounds() : []).map(
              (b) => b.min.x,
            ) ?? [],
        ),
      )
      .toEqual([before.min.x + 3]);
    // Exercise the same browser-to-Python message emitted by a gizmo drag.
    await page.evaluate(() => {
      const guid = window.__e2e.bounds()[0]?.guid;
      if (!guid) throw new Error("Expected a rendered object");
      window.__e2e.viewer?.objects.commitTransform(guid, [
        [1, 0, 0, 2],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ]);
    });
    await expect
      .poll(() =>
        page.evaluate(() => window.__e2e.bounds().map((b) => b.min.x)),
      )
      .toEqual([before.min.x + 5]);
    await page.reload();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window.__e2e?.viewer ? window.__e2e.bounds() : []).map(
              (b) => b.min.x,
            ) ?? [],
        ),
      )
      .toEqual([before.min.x + 5]);
    await page.evaluate(() =>
      window.__e2e.viewer
        ?.channel("e2e")
        .send("probe", "browser-reached-python"),
    );
    await expect
      .poll(
        async () =>
          (await (await request.get(`${backend}/e2e/state`)).json()).callbacks,
      )
      .toContain("browser-reached-python");
    await request.post(`${backend}/e2e/clear`);
    await expect
      .poll(() => page.evaluate(() => window.__e2e.bounds().length))
      .toBe(0);
  });
}
