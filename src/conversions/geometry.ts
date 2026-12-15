import {
  Arc,
  Bezier,
  Box,
  Capsule,
  Circle,
  Cone,
  Cylinder,
  Ellipse,
  Frame,
  GaussianSplats,
  Hyperbola,
  Line,
  Parabola,
  Plane,
  Point,
  Pointcloud,
  Polygon,
  Polyline,
  Projection,
  Quaternion,
  Reflection,
  Rotation,
  Scale,
  Shear,
  Sphere,
  SpzSplats,
  Torus,
  Transformation,
  Translation,
  Vector,
} from "@gramaziokohler/compas-pb-ts";

import * as THREE from "three";

/**
 * Build a THREE.Matrix4 transformation from a COMPAS Frame.
 *
 * The function reads the frame origin (`frame.point`) and local axes
 * (`frame.xaxis`, `frame.yaxis`), computes a right-handed `z` axis using
 * the cross product, and constructs a matrix with that orthonormal basis
 * and the position.
 *
 * @param frame - COMPAS Frame containing point and axis vectors
 * @returns A THREE.Matrix4 that maps coordinates from the frame's local
 *          space into world coordinates
 */
function buildTransformationFromFrame(frame: Frame): THREE.Matrix4 {
  const position = new THREE.Vector3(
    frame.point!.x,
    frame.point!.y,
    frame.point!.z,
  );
  const xaxis = new THREE.Vector3(
    frame.xaxis!.x,
    frame.xaxis!.y,
    frame.xaxis!.z,
  );
  const yaxis = new THREE.Vector3(
    frame.yaxis!.x,
    frame.yaxis!.y,
    frame.yaxis!.z,
  );
  const zaxis = new THREE.Vector3().crossVectors(xaxis, yaxis);

  const matrix = new THREE.Matrix4();
  matrix.makeBasis(xaxis, yaxis, zaxis);
  matrix.setPosition(position);
  return matrix;
}

/**
 * Build a THREE.Matrix4 from a COMPAS flat 16-element matrix.
 *
 * This replaces five byte-identical copies of the same conversion. It
 * reproduces their exact element ordering, which transposes the input:
 * `THREE.Matrix4.set` takes its arguments in row-major order, and these
 * conversions feed it the input's columns.
 *
 * TODO(release 7B): confirm the intended ordering against a Python-generated
 * `Transformation` fixture before any of these values becomes a public
 * conversion utility. All callers are currently rejected as non-renderable by
 * `convertToThreeJSGeometry`, so the ordering is unreachable from the viewer.
 *
 * @param elements - flat 16-element COMPAS matrix
 * @returns A THREE.Matrix4 built with the historical element ordering
 * @throws Error when the matrix does not contain exactly 16 finite numbers
 */
function matrixFromElements(elements: readonly number[]): THREE.Matrix4 {
  if (elements.length !== 16) {
    throw new Error(
      `A COMPAS transformation matrix must have 16 elements, received ${elements.length}`,
    );
  }
  elements.forEach((value, index) => {
    if (!Number.isFinite(value)) {
      throw new Error(
        `A COMPAS transformation matrix must contain finite numbers, element ${index} is ${value}`,
      );
    }
  });

  const at = (index: number): number => elements[index] as number;
  const matrix = new THREE.Matrix4();
  // prettier-ignore
  matrix.set(
        at(0), at(4), at(8), at(12),
        at(1), at(5), at(9), at(13),
        at(2), at(6), at(10), at(14),
        at(3), at(7), at(11), at(15),
    );
  return matrix;
}

/**
 * Build a THREE.Matrix4 from a COMPAS 4x4 row-major matrix, as produced by
 * `compas.geometry.Transformation.matrix` and the `apply_transform`
 * viewer command's `matrix` field.
 *
 * Deliberately not shared with `matrixFromElements` above: that function
 * consumes a different (flat, `compas_pb`-decoded) wire shape and applies an
 * extra transpose whose ordering its own docstring flags as unverified.
 * `THREE.Matrix4.set()` already takes its arguments in row-major order, so a
 * row-major COMPAS matrix needs no reordering at all - this is also the
 * exact inverse of the row-major nested list `ViewerRuntime.sendObjectTransform`
 * already builds from a THREE.Matrix4 for the opposite (frontend -> backend)
 * direction, so the round trip is verified by construction.
 *
 * @param rows - 4x4 row-major matrix
 * @returns A THREE.Matrix4 representing the same matrix
 */
export function matrix4FromRowMajor(
  rows: readonly (readonly number[])[],
): THREE.Matrix4 {
  const at = (row: number, col: number): number => {
    const value = rows[row]?.[col];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(
        `A COMPAS row-major matrix must be 4x4 finite numbers, [${row}][${col}] is ${value}`,
      );
    }
    return value;
  };
  const matrix = new THREE.Matrix4();
  matrix.set(
    at(0, 0),
    at(0, 1),
    at(0, 2),
    at(0, 3),
    at(1, 0),
    at(1, 1),
    at(1, 2),
    at(1, 3),
    at(2, 0),
    at(2, 1),
    at(2, 2),
    at(2, 3),
    at(3, 0),
    at(3, 1),
    at(3, 2),
    at(3, 3),
  );
  return matrix;
}

/**
 * Read a COMPAS point list into a flat Float32Array of positions.
 *
 * @param points - ordered COMPAS points
 * @returns Flat `[x, y, z, ...]` positions suitable for a BufferAttribute
 */
function positionsFromPoints(points: readonly Point[]): Float32Array {
  const positions = new Float32Array(points.length * 3);
  points.forEach((point, index) => {
    positions[index * 3] = point.x;
    positions[index * 3 + 1] = point.y;
    positions[index * 3 + 2] = point.z;
  });
  return positions;
}

/**
 * Convert a COMPAS Arc to a THREE.Line.
 *
 * Samples the arc between its start and end angle, measured in the plane of
 * its circle's frame from the frame's x-axis, like COMPAS does.
 *
 * @param arc - COMPAS Arc protobuf object
 * @param segments - number of segments for a full circle; an arc uses its share
 * @returns A THREE.Line along the arc
 */
export function arcToThreeJS(arc: Arc, segments = 64): THREE.Line {
  const circle = arc.circle!;
  const frame = circle.frame!;
  const origin = new THREE.Vector3(
    frame.point!.x,
    frame.point!.y,
    frame.point!.z,
  );
  const xaxis = new THREE.Vector3(
    frame.xaxis!.x,
    frame.xaxis!.y,
    frame.xaxis!.z,
  ).normalize();
  const yaxis = new THREE.Vector3(
    frame.yaxis!.x,
    frame.yaxis!.y,
    frame.yaxis!.z,
  ).normalize();
  const sweep = arc.endAngle - arc.startAngle;
  const count = Math.max(
    2,
    Math.ceil((Math.abs(sweep) / (2 * Math.PI)) * segments),
  );
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= count; i++) {
    const angle = arc.startAngle + (sweep * i) / count;
    points.push(
      origin
        .clone()
        .addScaledVector(xaxis, circle.radius * Math.cos(angle))
        .addScaledVector(yaxis, circle.radius * Math.sin(angle)),
    );
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  return new THREE.Line(
    geometry,
    new THREE.LineBasicMaterial({ color: 0x000000 }),
  );
}

/**
 * Convert a COMPAS Bezier curve to a THREE.js representation.
 *
 * NOTE: This function is currently unimplemented and will throw. The intended
 * implementation should convert control points into a THREE.Curve (e.g.
 * THREE.CubicBezierCurve3 or a custom curve) and return a THREE.Line or
 * tubular mesh approximating the curve.
 *
 * @param bezier - COMPAS Bezier protobuf object
 * @returns A THREE object representing the Bezier curve
 */
export function bezierToThreeJS(_bezier: Bezier) {
  throw new Error("Method not implemented.");
}

/**
 * Convert a COMPAS Box to a THREE.Mesh.
 *
 * The box size is read from `box.xsize`, `box.ysize`, `box.zsize` and the
 * box is positioned and oriented according to `box.frame` using
 * buildTransformationFromFrame.
 *
 * @param box - COMPAS Box protobuf object
 * @returns A THREE.Mesh containing a BoxGeometry transformed into world space
 */
export function boxToThreeJS(box: Box) {
  // geometry of the box
  const box_geometry = new THREE.BoxGeometry(box.xsize, box.ysize, box.zsize);
  // create transformation matrix from the frame
  const matrix = buildTransformationFromFrame(box.frame!);
  const boxMesh = new THREE.Mesh(box_geometry);
  // apply the matrix to the geometry
  boxMesh.applyMatrix4(matrix);
  return boxMesh;
}

/**
 * Convert a COMPAS Capsule to a THREE.Mesh.
 *
 * The resulting mesh uses THREE.CapsuleGeometry and is transformed by the
 * capsule's frame. `capSegments` and `radialSegments` control resolution.
 *
 * @param capsule - COMPAS Capsule protobuf object
 * @param capSegments - number of segments for the spherical caps
 * @param radialSegments - number of radial segments around the capsule
 * @returns A THREE.Mesh representing the capsule
 */
export function capsuleToThreeJS(
  capsule: Capsule,
  capSegments: number,
  radialSegments: number,
) {
  const capsuleGeometry = new THREE.CapsuleGeometry(
    capsule.radius,
    capsule.height,
    capSegments,
    radialSegments,
  );
  // three.js builds it along Y; COMPAS's axis is its frame's Z
  capsuleGeometry.rotateX(Math.PI / 2);
  const capsuleMesh = new THREE.Mesh(capsuleGeometry);
  const transformationMatrix = buildTransformationFromFrame(capsule.frame!);
  capsuleMesh.applyMatrix4(transformationMatrix);
  return capsuleMesh;
}

/**
 * Convert a COMPAS Circle to a THREE.Mesh.
 *
 * The function creates a THREE.CircleGeometry with the provided radius and
 * radial segmentation, then transforms it by the circle's frame.
 *
 * @param circle - COMPAS Circle protobuf object
 * @param radialSegments - number of segments used to approximate the circle
 * @returns A THREE.Mesh representing the circle in world space
 */
export function circleToThreeJS(circle: Circle, radialSegments: number) {
  const circleGeometry = new THREE.CircleGeometry(
    circle.radius,
    radialSegments,
  );
  const matrix = buildTransformationFromFrame(circle.frame!);

  const circleMesh = new THREE.Mesh(circleGeometry);
  circleMesh.applyMatrix4(matrix);
  return circleMesh;
}

/**
 * Convert a COMPAS Cone to a THREE.Mesh.
 *
 * The cone is created with THREE.ConeGeometry and transformed using the
 * cone's frame.
 *
 * @param cone - COMPAS Cone protobuf object
 * @param radialSegments - number of radial segments for the cone geometry
 * @returns A THREE.Mesh representing the cone
 */
export function coneToThreeJS(cone: Cone, radialSegments: number) {
  const coneGeometry = new THREE.ConeGeometry(
    cone.radius,
    cone.height,
    radialSegments,
  );
  // three.js builds it centered along Y; COMPAS's stands on its frame, apex along Z
  coneGeometry.rotateX(Math.PI / 2);
  coneGeometry.translate(0, 0, cone.height / 2);
  const coneMesh = new THREE.Mesh(coneGeometry);
  const transformationMatrix = buildTransformationFromFrame(cone.frame!);
  coneMesh.applyMatrix4(transformationMatrix);
  return coneMesh;
}

/**
 * Convert a COMPAS Cylinder to a THREE.Mesh.
 *
 * The cylinder is created with identical top/bottom radii from
 * `cylinder.radius` and transformed by the cylinder's frame.
 *
 * @param cylinder - COMPAS Cylinder protobuf object
 * @param radialSegments - number of radial segments used to approximate the
 *                         circular cross-section
 * @returns A THREE.Mesh representing the cylinder
 */
export function cylinderToThreeJS(cylinder: Cylinder, radialSegments: number) {
  const cylinder_geometry = new THREE.CylinderGeometry(
    cylinder.radius,
    cylinder.radius,
    cylinder.height,
    radialSegments,
  );
  // three.js builds it along Y; COMPAS's axis is its frame's Z
  cylinder_geometry.rotateX(Math.PI / 2);
  const cylinderMesh = new THREE.Mesh(cylinder_geometry);
  // transform geometry to the correct position
  const transform = buildTransformationFromFrame(cylinder.frame);
  cylinderMesh.applyMatrix4(transform);
  return cylinderMesh;
}

/**
 * Convert a COMPAS Ellipse to a THREE.js representation.
 *
 * NOTE: This function is currently unimplemented and will throw. The
 * implementation should construct an elliptical curve (sampled line or
 * thin mesh) using ellipse.radii and ellipse.frame.
 *
 * @param ellipse - COMPAS Ellipse protobuf object
 * @param radialSegments - segment count for sampling the ellipse
 * @returns A THREE object representing the ellipse
 */
export function ellipseToThreeJS(_ellipse: Ellipse, _radialSegments: number) {
  throw Error("Method not implemented.");
}

/**
 * Create a THREE.AxesHelper positioned and oriented to match a COMPAS Frame.
 *
 * The helper draws unit-length axes colored X=red, Y=green, Z=blue and is
 * transformed to the frame using buildTransformationFromFrame.
 *
 * @param frame - COMPAS Frame to visualize
 * @returns THREE.AxesHelper placed at the frame's origin and orientation
 */
export function frameToThreeJS(frame: Frame): THREE.AxesHelper {
  const axesHelper = new THREE.AxesHelper(1);
  axesHelper.setColors(
    new THREE.Color(0xff0000),
    new THREE.Color(0x00ff00),
    new THREE.Color(0x0000ff),
  );
  const transformationMatrix = buildTransformationFromFrame(frame);
  axesHelper.applyMatrix4(transformationMatrix);

  return axesHelper;
}

/**
 * Convert a COMPAS Hyperbola to a THREE.Line representation.
 *
 * NOTE: This function is currently unimplemented and will throw. The
 * implementation should sample both branches of the hyperbola and return a
 * THREE.Line or group of lines representing the curve.
 *
 * @param hyperbola - COMPAS Hyperbola protobuf object
 * @returns A THREE.Line representing the hyperbola
 */
export function hyperbolaToThreeJS(_hyperbola: Hyperbola): THREE.Line {
  throw Error("Method not implemented.");
}

/**
 * Convert a COMPAS Line to a THREE.Line.
 *
 * The function builds a BufferGeometry from the start and end points and
 * returns a THREE.Line using a basic line material.
 *
 * @param line - COMPAS Line protobuf object with `start` and `end` points
 * @returns THREE.Line for rendering the line segment
 */
export function lineToThreeJS(line: Line): THREE.Line {
  const start_point = new THREE.Vector3(
    line.start!.x,
    line.start!.y,
    line.start!.z,
  );
  const end_point = new THREE.Vector3(line.end!.x, line.end!.y, line.end!.z);
  const geometry = new THREE.BufferGeometry().setFromPoints([
    start_point,
    end_point,
  ]);
  const material = new THREE.LineBasicMaterial({ color: 0x0000ff });
  return new THREE.Line(geometry, material);
}

/**
 * Convert a COMPAS Parabola to a THREE.Line representation.
 *
 * NOTE: This function is currently unimplemented and will throw. The
 * implementation should sample the parabola curve and return a THREE.Line.
 *
 * @param parabola - COMPAS Parabola protobuf object
 * @returns A THREE.Line representing the parabola
 */
export function parabolaToThreeJS(_parabola: Parabola): THREE.Line {
  throw Error("Method not implemented.");
}

/**
 * Convert a COMPAS Plane to a THREE.PlaneHelper for visualization.
 *
 * The helper is created from the plane normal and translated to the plane
 * point. `size` controls the helper size.
 *
 * @param plane - COMPAS Plane protobuf object
 * @returns THREE.PlaneHelper visualizing the plane
 */
export function planeToThreeJS(plane: Plane): THREE.Mesh {
  const point = new THREE.Vector3(plane.point.x, plane.point.y, plane.point.z);
  const normal = new THREE.Vector3(
    plane.normal.x,
    plane.normal.y,
    plane.normal.z,
  );
  const planeGeometry = new THREE.PlaneGeometry(1, 1);
  const planeMaterial = new THREE.MeshBasicMaterial({
    color: 0xff00ff,
    side: THREE.DoubleSide,
  });
  const planeMesh = new THREE.Mesh(planeGeometry, planeMaterial);
  // Position at point
  planeMesh.position.copy(point);
  // Orient the plane so its normal matches your normal
  const quaternion = new THREE.Quaternion();
  quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  planeMesh.quaternion.copy(quaternion);
  return planeMesh;
}

/**
 * Convert a COMPAS Point to a THREE.Points object.
 *
 * Produces a single vertex point rendered with THREE.PointsMaterial.
 *
 * @param point - COMPAS Point protobuf containing x,y,z
 * @returns THREE.Points containing a single point
 */
export function pointToThreeJS(point: Point): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array([point.x, point.y, point.z]);
  geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  const material = new THREE.PointsMaterial({ size: 0.2, color: 0x0000ff });
  return new THREE.Points(geometry, material);
}

/** `userData` key marking the group that holds Gaussian splats. */
export const GAUSSIAN_SPLATS = "compasGaussianSplats";

type SplatFileKind = "ply" | "spz";

/**
 * Return a THREE.Group that receives a Spark `SplatMesh` read from a splat file.
 *
 * Spark, which renders the splats, is loaded on first use, so scenes without
 * splats don't download it. The group is returned at once and receives the
 * `SplatMesh` when Spark has loaded; the viewer adds the `SparkRenderer` that
 * draws it.
 */
function splatFileToGroup(
  name: string,
  fileBytes: Uint8Array,
  kind: SplatFileKind,
): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.userData[GAUSSIAN_SPLATS] = true;
  void import("@sparkjsdev/spark")
    .then(({ SplatMesh, SplatFileType }) => {
      const fileType = kind === "ply" ? SplatFileType.PLY : SplatFileType.SPZ;
      // Spark packs positions as 16-bit floats unless asked for its extended encoding,
      // which would undo the exact positions GaussianSplats carry. SPZ positions are
      // 24-bit fixed point and fit the packed encoding.
      const extSplats = kind === "ply";
      group.add(new SplatMesh({ fileBytes, fileType, extSplats }));
    })
    .catch((error: unknown) => {
      console.error("Could not load the Gaussian splats.", error);
    });
  return group;
}

/** The highest degree of spherical harmonics Spark renders. */
const SPARK_MAX_SH_DEGREE = 3;

/**
 * Write Gaussian splats as a binary PLY file in the layout of 3D Gaussian
 * splatting, relative to `origin`.
 *
 * Positions become 32-bit floats, so they are written relative to an origin
 * near the splats to keep their precision for georeferenced coordinates.
 * Scales are written as natural logarithms and opacities as logits, and
 * spherical harmonics above degree 3, which Spark does not render, are dropped.
 *
 * @param splats - COMPAS GaussianSplats with their attributes as flat arrays
 * @param origin - The point the positions are written relative to
 * @returns The bytes of the PLY file
 */
export function gaussianSplatsToPly(
  splats: GaussianSplats,
  origin: THREE.Vector3,
): Uint8Array {
  const count = splats.count;
  const coefficients = (splats.degree + 1) ** 2;
  const degree = Math.min(splats.degree, SPARK_MAX_SH_DEGREE);
  const rest = (degree + 1) ** 2 - 1;
  const properties = [
    "x",
    "y",
    "z",
    "f_dc_0",
    "f_dc_1",
    "f_dc_2",
    ...Array.from({ length: 3 * rest }, (_, i) => `f_rest_${i}`),
    "opacity",
    "scale_0",
    "scale_1",
    "scale_2",
    "rot_0",
    "rot_1",
    "rot_2",
    "rot_3",
  ];
  const header = new TextEncoder().encode(
    [
      "ply",
      "format binary_little_endian 1.0",
      `element vertex ${count}`,
      ...properties.map((property) => `property float ${property}`),
      "end_header",
      "",
    ].join("\n"),
  );
  const stride = properties.length * 4;
  const bytes = new Uint8Array(header.length + count * stride);
  bytes.set(header);
  const view = new DataView(bytes.buffer, header.length);
  const { positions, scales, rotations, opacities, sh } = splats;
  const offset = [origin.x, origin.y, origin.z];

  for (let i = 0; i < count; i++) {
    let byte = i * stride;
    const write = (value: number) => {
      view.setFloat32(byte, value, true);
      byte += 4;
    };
    for (let axis = 0; axis < 3; axis++) {
      write(positions[3 * i + axis]! - offset[axis]!);
    }
    const shStart = i * coefficients * 3;
    for (let channel = 0; channel < 3; channel++) {
      write(sh[shStart + channel]!);
    }
    // The reference layout stores all coefficients of a color channel together.
    for (let channel = 0; channel < 3; channel++) {
      for (let coefficient = 1; coefficient <= rest; coefficient++) {
        write(sh[shStart + coefficient * 3 + channel]!);
      }
    }
    const opacity = Math.min(Math.max(opacities[i]!, 1e-7), 1 - 1e-7);
    write(Math.log(opacity / (1 - opacity)));
    for (let axis = 0; axis < 3; axis++) {
      write(Math.log(scales[3 * i + axis]!));
    }
    for (let component = 0; component < 4; component++) {
      write(rotations[4 * i + component]!);
    }
  }
  return bytes;
}

/**
 * Convert COMPAS Gaussian splats to a THREE.Group that holds a Spark `SplatMesh`.
 *
 * The splats arrive as exact arrays and are handed to Spark as a PLY file. The
 * group is placed at the center of the bounding box of the splats, and the PLY
 * holds the positions relative to it, so georeferenced splats keep their
 * precision on the GPU.
 *
 * @param splats - COMPAS GaussianSplats with their attributes as flat arrays
 * @returns THREE.Group that will contain the splats
 */
export function gaussianSplatsToThreeJS(splats: GaussianSplats): THREE.Group {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  const { positions } = splats;
  for (let i = 0; i < splats.count; i++) {
    box.expandByPoint(
      point.set(
        positions[3 * i]!,
        positions[3 * i + 1]!,
        positions[3 * i + 2]!,
      ),
    );
  }
  const origin = box.isEmpty() ? new THREE.Vector3() : box.getCenter(point);
  const group = splatFileToGroup(
    splats.name,
    gaussianSplatsToPly(splats, origin),
    "ply",
  );
  group.position.copy(origin);
  return group;
}

/**
 * Convert COMPAS SPZ splats to a THREE.Group that holds a Spark `SplatMesh`.
 *
 * The SPZ file goes to Spark unchanged.
 *
 * @param splats - COMPAS SpzSplats carrying the bytes of an SPZ file
 * @returns THREE.Group that will contain the splats
 */
export function spzSplatsToThreeJS(splats: SpzSplats): THREE.Group {
  // Spark may hand the buffer to a worker, so give it its own copy.
  return splatFileToGroup(splats.name, splats.spz.slice(), "spz");
}

/**
 * Convert a COMPAS Pointcloud to a THREE.Points object.
 *
 * The point positions are copied into a BufferAttribute and rendered using a
 * PointsMaterial.
 *
 * @param pointcloud - COMPAS Pointcloud protobuf with an array of points
 * @returns THREE.Points containing the pointcloud
 */
export function pointcloudToThreeJS(pointcloud: Pointcloud): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  const positions = positionsFromPoints(pointcloud.points);
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ size: 0.2, color: 0xff00ff });
  const points = new THREE.Points(geometry, material);
  return points;
}

/**
 * Convert a COMPAS Polygon to a filled THREE.Mesh with its outline as a child
 * THREE.LineLoop.
 *
 * The face is triangulated with three.js's earcut (`ShapeUtils`) in the
 * polygon's own plane, found with Newell's method, so concave polygons fill
 * correctly. A horizontal polygon's face always points up, whichever way its
 * points run, so it's visible from above.
 *
 * @param polygon - COMPAS Polygon protobuf object
 * @returns THREE.Mesh representing the filled polygon
 */
export function polygonToThreeJS(polygon: Polygon): THREE.Mesh {
  let points = polygon.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const first = points[0];
  const last = points[points.length - 1];
  // A closing point repeating the first one isn't a vertex of its own.
  if (points.length > 3 && first && last && first.distanceTo(last) < 1e-9) {
    points = points.slice(0, -1);
  }

  const normal = new THREE.Vector3();
  points.forEach((current, i) => {
    const next = points[(i + 1) % points.length]!;
    normal.x += (current.y - next.y) * (current.z + next.z);
    normal.y += (current.z - next.z) * (current.x + next.x);
    normal.z += (current.x - next.x) * (current.y + next.y);
  });
  if (normal.lengthSq() < 1e-18) normal.set(0, 0, 1);
  normal.normalize();
  if (normal.z < -1e-6) {
    points = [...points].reverse();
    normal.negate();
  }

  // Any in-plane basis works for triangulating.
  const u = new THREE.Vector3()
    .crossVectors(
      Math.abs(normal.z) < 0.9
        ? new THREE.Vector3(0, 0, 1)
        : new THREE.Vector3(1, 0, 0),
      normal,
    )
    .normalize();
  const v = new THREE.Vector3().crossVectors(normal, u);
  const contour = points.map((p) => new THREE.Vector2(p.dot(u), p.dot(v)));
  const triangles = THREE.ShapeUtils.triangulateShape(contour, []);

  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  geometry.setIndex(triangles.flat());
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry);

  const outline = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: 0x000000 }),
  );
  mesh.add(outline);
  return mesh;
}

/**
 * Convert a COMPAS Polyline to a THREE.Line.
 *
 * Copies the polyline point coordinates into a BufferGeometry and returns a
 * THREE.Line with a simple black line material.
 *
 * @param polyline - COMPAS Polyline protobuf containing an ordered list of points
 * @returns THREE.Line representing the polyline
 */
export function polylineToThreeJS(polyline: Polyline): THREE.Line {
  const geometry = new THREE.BufferGeometry();
  const positions = positionsFromPoints(polyline.points);
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({ color: 0x000000 });
  const line = new THREE.Line(geometry, material);
  return line;
}

/**
 * Convert a COMPAS Projection matrix (flattened 4x4) to a THREE.Matrix4.
 *
 * The function reads the matrix elements in row-major order from
 * `projection.matrix` and sets them on a new THREE.Matrix4 instance. The
 * ordering matches THREE.Matrix4.set which expects column-major ordering,
 * so the values are re-arranged accordingly.
 *
 * @param projection - COMPAS Projection with a flat 16-element matrix array
 * @returns THREE.Matrix4 with the projection matrix
 */
export function projectionToThreeJS(projection: Projection): THREE.Matrix4 {
  return matrixFromElements(projection.matrix);
}

/**
 * Convert a COMPAS Quaternion to a THREE.Quaternion.
 *
 * NOTE: This function is currently unimplemented and will throw. The
 * implementation should map quaternion components (x,y,z,w) to a
 * THREE.Quaternion and return it.
 *
 * @param quaternion - COMPAS Quaternion protobuf object
 * @returns THREE.Quaternion corresponding to the COMPAS quaternion
 */
export function quaternionToThreeJS(_quaternion: Quaternion): THREE.Quaternion {
  throw new Error("Not implemented");
}

/**
 * Convert a COMPAS Reflection matrix to a THREE.Matrix4.
 *
 * Reads the 16-element flattened matrix from the reflection object and sets
 * it on a THREE.Matrix4. The ordering is adjusted to match THREE's expected
 * column-major layout.
 *
 * @param reflection - COMPAS Reflection with a flat 16-element matrix
 * @returns THREE.Matrix4 representing the reflection transform
 */
export function reflectionToThreeJS(reflection: Reflection): THREE.Matrix4 {
  return matrixFromElements(reflection.matrix);
}

/**
 * Convert a COMPAS Rotation into a THREE.Matrix4.
 *
 * NOTE: This function is currently unimplemented and will throw. The
 * implementation should extract the rotation matrix or quaternion from the
 * Rotation object and return a THREE.Matrix4.
 *
 * @param rotation - COMPAS Rotation protobuf object
 * @returns THREE.Matrix4 representing the rotation
 */
export function rotationToThreeJS(_rotation: Rotation): THREE.Matrix4 {
  throw new Error("Not implemented");
}

/**
 * Convert a COMPAS Scale matrix to a THREE.Matrix4.
 *
 * Reads the flattened 16-element matrix and sets it on a THREE.Matrix4,
 * accounting for THREE's column-major memory layout.
 *
 * @param scale - COMPAS Scale with a 16-element matrix array
 * @returns THREE.Matrix4 representing the scale transform
 */
export function scaleToThreeJS(scale: Scale): THREE.Matrix4 {
  return matrixFromElements(scale.matrix);
}

/**
 * Convert a COMPAS Shear matrix to a THREE.Matrix4.
 *
 * Reads the flattened 16-element matrix and sets it on a THREE.Matrix4.
 *
 * @param shear - COMPAS Shear with a 16-element matrix array
 * @returns THREE.Matrix4 representing the shear transform
 */
export function shearToThreeJS(shear: Shear): THREE.Matrix4 {
  return matrixFromElements(shear.matrix);
}

/**
 * Convert a COMPAS Sphere to a THREE.Mesh.
 *
 * Creates a THREE.SphereGeometry using the sphere radius and applies the
 * sphere frame transformation.
 *
 * @param sphere - COMPAS Sphere protobuf object
 * @param widthSegments - horizontal segment count for the sphere geometry
 * @param heightSegments - vertical segment count for the sphere geometry
 * @returns THREE.Mesh representing the sphere
 */
export function sphereToThreeJS(
  sphere: Sphere,
  widthSegments: number = 64,
  heightSegments: number = 64,
): THREE.Mesh {
  const sphereGeometry = new THREE.SphereGeometry(
    sphere.radius,
    widthSegments,
    heightSegments,
  );
  const sphereMesh = new THREE.Mesh(sphereGeometry);
  const transformationMatrix = buildTransformationFromFrame(sphere.frame!);
  sphereMesh.applyMatrix4(transformationMatrix);
  return sphereMesh;
}

/**
 * Convert a COMPAS Torus to a THREE.Mesh.
 *
 * Uses THREE.TorusGeometry with the supplied pipe/axis radii and applies the
 * torus frame transform.
 *
 * @param torus - COMPAS Torus protobuf object
 * @param segmentsTubular - number of tubular segments (default: 64)
 * @param segmentsRadial - number of radial segments (default: 64)
 * @returns THREE.Mesh representing the torus
 */
export function torusToThreeJS(
  torus: Torus,
  segmentsTubular: number = 64,
  segmentsRadial: number = 64,
): THREE.Mesh {
  const torusGeometry = new THREE.TorusGeometry(
    torus.radiusAxis,
    torus.radiusPipe,
    segmentsTubular,
    segmentsRadial,
  );
  const torusMesh = new THREE.Mesh(torusGeometry);
  const transformationMatrix = buildTransformationFromFrame(torus.frame!);
  torusMesh.applyMatrix4(transformationMatrix);
  return torusMesh;
}

/**
 * Convert a COMPAS Transformation (flat 16-element matrix) to a THREE.Matrix4.
 *
 * The function reorders the input array to match THREE.Matrix4's column-major
 * ordering and returns the resulting matrix.
 *
 * @param transformation - COMPAS Transformation with a flat 16-element matrix
 * @returns THREE.Matrix4 representing the transformation
 */
export function transformationToThreeJS(
  transformation: Transformation,
): THREE.Matrix4 {
  return matrixFromElements(transformation.matrix);
}

/**
 * Convert a COMPAS Translation object to a THREE.Vector3.
 *
 * NOTE: This function is currently unimplemented and will throw. The
 * implementation should read the translation vector components and return a
 * THREE.Vector3.
 *
 * @param translation - COMPAS Translation protobuf object
 * @returns THREE.Vector3 representing the translation
 */
export function translationToThreeJS(_translation: Translation): THREE.Vector3 {
  throw new Error("translationToThreeJS not implemented");
}

/**
 * Create a THREE.ArrowHelper visualizing a COMPAS Vector.
 *
 * The arrow helper uses the vector components as direction and length. An
 * optional origin Point can be provided; otherwise the arrow is placed at the
 * world origin.
 *
 * @param sphere - COMPAS Vector with x,y,z components
 * @param origin - optional COMPAS Point specifying the arrow origin
 * @returns THREE.ArrowHelper representing the vector
 */
export function vectorToThreeJS(
  sphere: Vector,
  origin?: Point,
): THREE.ArrowHelper {
  const direction: THREE.Vector3 = new THREE.Vector3(
    sphere.x,
    sphere.y,
    sphere.z,
  );
  const length = direction.length();
  direction.normalize();
  let vectorOrigin: THREE.Vector3;
  if (origin) {
    vectorOrigin = new THREE.Vector3(origin.x, origin.y, origin.z);
  } else {
    vectorOrigin = new THREE.Vector3(0, 0, 0);
  }

  const arrowHelper = new THREE.ArrowHelper(
    direction,
    vectorOrigin,
    length,
    0xff0000,
  );
  arrowHelper.setDirection(direction);
  return arrowHelper;
}
