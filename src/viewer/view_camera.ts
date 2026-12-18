import * as THREE from "three";

/** How the camera projects the scene: with perspective, or parallel (a plan, an elevation). */
export type Projection = "perspective" | "orthographic";

/**
 * The viewer's one camera, for both projections. It stays a `PerspectiveCamera` - so whoever
 * holds it (the controls, plugins' tools, the renderer) keeps the same object - but while
 * `orthographic` it projects in parallel and says so: `isOrthographicCamera`, with `left`,
 * `right`, `top` and `bottom`, which is what three.js reads to pick, light, pan and zoom an
 * orthographic camera (the wheel then changes `zoom`, not the distance).
 *
 * Switching keeps what is seen: the parallel view is as large as the perspective one was
 * at the target, and back, the camera moves to the distance that shows what the zoom did.
 */
export class ViewCamera extends THREE.PerspectiveCamera {
  projection: Projection = "perspective";
  /** The parallel view's half height at zoom 1, and its other sides (with the aspect). */
  top = 1;
  bottom = -1;
  left = -1;
  right = 1;

  /** Switches to `projection`, keeping the view: `distance` is the camera's to its target. */
  setProjection(projection: Projection, distance: number): void {
    if (projection === this.projection) return;
    const flags = this as unknown as {
      isPerspectiveCamera: boolean;
      isOrthographicCamera: boolean;
    };
    if (projection === "orthographic") {
      const half = Math.max(distance, 1e-3) * Math.tan(THREE.MathUtils.degToRad(this.fov) / 2);
      this.top = half;
      this.bottom = -half;
      this.zoom = 1;
    } else {
      this.zoom = 1;
    }
    this.projection = projection;
    flags.isPerspectiveCamera = projection === "perspective";
    flags.isOrthographicCamera = projection === "orthographic";
    this.updateProjectionMatrix();
  }

  /** The distance, in perspective, that shows as much as this parallel view: for switching back. */
  perspectiveDistance(): number {
    return this.top / this.zoom / Math.tan(THREE.MathUtils.degToRad(this.fov) / 2);
  }

  /** World units per screen pixel at `depth` from the camera, for a viewport `height` px high. */
  unitsPerPixel(depth: number, height: number): number {
    if (this.projection === "orthographic") return (this.top - this.bottom) / this.zoom / height;
    return (2 * depth * Math.tan(THREE.MathUtils.degToRad(this.fov) / 2)) / (this.zoom * height);
  }

  override updateProjectionMatrix(): void {
    // Also called by the constructor, before this class's fields exist: perspective then.
    if (this.projection !== "orthographic") {
      super.updateProjectionMatrix();
      return;
    }
    this.right = this.top * this.aspect;
    this.left = -this.right;
    const halfWidth = this.right / this.zoom;
    const halfHeight = this.top / this.zoom;
    this.projectionMatrix.makeOrthographic(-halfWidth, halfWidth, halfHeight, -halfHeight, this.near, this.far);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}
