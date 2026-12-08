import * as THREE from 'three';

export interface SimulationParams {
  lightPos: { x: number; y: number; z: number };
  flashlightOn: boolean;
  autoAim: boolean;
  manualYaw: number;   // radians offset when autoAim is false
  manualPitch: number; // radians offset when autoAim is false
  beamAngleDeg: number; // half-cone angle in degrees (12..42)
  waterLevel: number;   // 0..1 fraction of cylindrical body
  refractiveIndex: number; // 1.00 (air) .. 1.65 (flint glass)
  showRays: boolean;
  showRuler: boolean;
  showScreen: boolean;
  bottleStyle: 'clear' | 'frosted' | 'opaque';
}

export interface OpticsMetrics {
  distanceToBottleCm: number;
  horizontalDistCm: number;
  lightHeightCm: number;
  beamElevationDeg: number;
  shadowLengthCm: number;
  shadowInfiniteOnFloor: boolean;
  shadowWidthAt15Cm: number;
  shadowAngularWidthDeg: number;
  focalLengthCm: number;
  causticFocusDistCm: number;
  waterHeightCm: number;
  hitsBottle: boolean;
}

export interface RayTraceResult {
  incidentPositions: Float32Array;
  internalPositions: Float32Array;
  refractedPositions: Float32Array;
  shadowEdgePositions: Float32Array;
  impactPoints: Float32Array;
  incidentCount: number;
  internalCount: number;
  refractedCount: number;
  shadowEdgeCount: number;
  impactCount: number;
}

// Scene scale: 1 Three.js unit = 10 cm
export const UNIT_TO_CM = 10;
export const BOTTLE_RADIUS = 0.40;       // 4.0 cm radius (8.0 cm diameter)
export const BOTTLE_CYL_HEIGHT = 1.66;   // 16.6 cm cylindrical body
export const BOTTLE_TOTAL_HEIGHT = 2.34; // 23.4 cm total with neck & cap
export const BOTTLE_AIM_Y = 0.92;        // 9.2 cm mid-water target
export const SCREEN_Z = -3.65;           // 36.5 cm behind bottle center
export const BENCH_HALF_W = 6.2;
export const BENCH_HALF_D = 4.4;

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpVecC = new THREE.Vector3();

/**
 * Compute flashlight forward direction vector from current state.
 */
export function computeLightDirection(
  lightPos: { x: number; y: number; z: number },
  autoAim: boolean,
  manualYaw: number,
  manualPitch: number,
  target: THREE.Vector3
): THREE.Vector3 {
  if (autoAim) {
    target.set(-lightPos.x, BOTTLE_AIM_Y - lightPos.y, -lightPos.z);
    if (target.lengthSq() < 1e-6) {
      target.set(0, 0, -1);
    } else {
      target.normalize();
    }
    return target;
  }

  // Base direction toward bottle center + user yaw/pitch offset
  const baseYaw = Math.atan2(-lightPos.x, -lightPos.z);
  const basePitch = Math.atan2(
    BOTTLE_AIM_Y - lightPos.y,
    Math.hypot(lightPos.x, lightPos.z)
  );
  const yaw = baseYaw + manualYaw;
  const pitch = THREE.MathUtils.clamp(basePitch + manualPitch, -1.25, 0.85);
  const cosP = Math.cos(pitch);
  target.set(Math.sin(yaw) * cosP, Math.sin(pitch), Math.cos(yaw) * cosP).normalize();
  return target;
}

/**
 * Compute real-time shadow geometry and optical lens metrics in centimeters.
 */
export function computeOpticsMetrics(params: SimulationParams): OpticsMetrics {
  const { lightPos, waterLevel, refractiveIndex, beamAngleDeg, autoAim, manualYaw, manualPitch } =
    params;

  const horizDist = Math.hypot(lightPos.x, lightPos.z);
  const dist3D = Math.hypot(lightPos.x, lightPos.y - BOTTLE_AIM_Y, lightPos.z);
  const beamElevationDeg = THREE.MathUtils.radToDeg(
    Math.atan2(lightPos.y - BOTTLE_AIM_Y, Math.max(horizDist, 0.001))
  );

  const dir = computeLightDirection(lightPos, autoAim, manualYaw, manualPitch, _tmpVecA);
  const toBottle = _tmpVecB.set(-lightPos.x, BOTTLE_AIM_Y - lightPos.y, -lightPos.z).normalize();
  const angleToBottle = Math.acos(THREE.MathUtils.clamp(dir.dot(toBottle), -1, 1));
  const bottleHalfAngle = Math.asin(Math.min(0.99, BOTTLE_RADIUS / Math.max(horizDist, 0.45)));
  const hitsBottle =
    params.flashlightOn &&
    angleToBottle <= THREE.MathUtils.degToRad(beamAngleDeg) + bottleHalfAngle;

  // Shadow length on the bench floor (y = 0) cast by the top of the bottle
  let shadowLengthUnits = 0;
  let shadowInfiniteOnFloor = false;
  if (lightPos.y > BOTTLE_TOTAL_HEIGHT + 0.05) {
    shadowLengthUnits = (BOTTLE_TOTAL_HEIGHT * horizDist) / (lightPos.y - BOTTLE_TOTAL_HEIGHT);
    shadowLengthUnits = Math.min(shadowLengthUnits, 25);
  } else {
    shadowInfiniteOnFloor = true;
    // Measure length up to bench edge or screen
    shadowLengthUnits = params.showScreen && lightPos.z > SCREEN_Z ? Math.abs(SCREEN_Z) : 5.5;
  }

  // Shadow angular width and physical width at 15 cm (1.5 units) behind bottle center
  const shadowAngularWidthDeg = THREE.MathUtils.radToDeg(2 * bottleHalfAngle);
  const sampleBehind = 1.5;
  const shadowWidthUnits =
    2 * BOTTLE_RADIUS * ((horizDist + sampleBehind) / Math.max(horizDist, BOTTLE_RADIUS + 0.05));

  // Cylindrical thick-lens paraxial focal length: f = n*R / (2*(n - 1))
  const effectiveN = params.bottleStyle === 'opaque' ? 1.0 : refractiveIndex;
  const focalUnits =
    effectiveN > 1.01 ? (effectiveN * BOTTLE_RADIUS) / (2 * (effectiveN - 1)) : Infinity;

  // Image / caustic focus distance from bottle center: 1/s_i = 1/f - 1/d
  let causticFocusUnits = Infinity;
  if (Number.isFinite(focalUnits)) {
    const invSi = 1 / focalUnits - 1 / Math.max(horizDist, BOTTLE_RADIUS + 0.1);
    causticFocusUnits = invSi > 0.01 ? 1 / invSi : Infinity;
  }

  return {
    distanceToBottleCm: dist3D * UNIT_TO_CM,
    horizontalDistCm: horizDist * UNIT_TO_CM,
    lightHeightCm: lightPos.y * UNIT_TO_CM,
    beamElevationDeg,
    shadowLengthCm: shadowLengthUnits * UNIT_TO_CM,
    shadowInfiniteOnFloor,
    shadowWidthAt15Cm: shadowWidthUnits * UNIT_TO_CM,
    shadowAngularWidthDeg,
    focalLengthCm: Number.isFinite(focalUnits) ? focalUnits * UNIT_TO_CM : Infinity,
    causticFocusDistCm: Number.isFinite(causticFocusUnits)
      ? causticFocusUnits * UNIT_TO_CM
      : Infinity,
    waterHeightCm: waterLevel * BOTTLE_CYL_HEIGHT * UNIT_TO_CM,
    hitsBottle,
  };
}

function refractVector(
  incident: THREE.Vector3,
  normal: THREE.Vector3,
  eta: number,
  out: THREE.Vector3
): boolean {
  const cosI = -incident.dot(normal);
  const sin2T = eta * eta * (1 - cosI * cosI);
  if (sin2T > 1.0) {
    return false; // Total internal reflection
  }
  const cosT = Math.sqrt(1 - sin2T);
  out.copy(incident).multiplyScalar(eta).addScaledVector(normal, eta * cosI - cosT).normalize();
  return true;
}

/**
 * Intersect ray (orig, dir) with vertical cylinder x^2 + z^2 = R^2 in XZ.
 * Returns smaller positive t (entry) or larger positive t (exit).
 */
function intersectCylinderXZ(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  radius: number,
  wantSecondHit: boolean
): number | null {
  const a = dx * dx + dz * dz;
  if (a < 1e-8) return null;
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  if (wantSecondHit) {
    return t2 > 1e-4 ? t2 : null;
  }
  if (t1 > 1e-4) return t1;
  if (t2 > 1e-4) return t2;
  return null;
}

function intersectBenchOrScreen(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  showScreen: boolean,
  out: THREE.Vector3
): boolean {
  let bestT = Infinity;

  // Floor plane y = 0
  if (dir.y < -1e-4) {
    const tFloor = -origin.y / dir.y;
    if (tFloor > 1e-4) {
      const fx = origin.x + dir.x * tFloor;
      const fz = origin.z + dir.z * tFloor;
      if (Math.abs(fx) <= BENCH_HALF_W && Math.abs(fz) <= BENCH_HALF_D) {
        bestT = tFloor;
      }
    }
  }

  // Projection screen at z = SCREEN_Z
  if (showScreen && dir.z < -1e-4 && origin.z > SCREEN_Z) {
    const tScreen = (SCREEN_Z - origin.z) / dir.z;
    if (tScreen > 1e-4 && tScreen < bestT) {
      const sx = origin.x + dir.x * tScreen;
      const sy = origin.y + dir.y * tScreen;
      if (Math.abs(sx) <= 5.1 && sy >= 0 && sy <= 3.65) {
        bestT = tScreen;
      }
    }
  }

  if (!Number.isFinite(bestT)) {
    // Extend 5.5 units into air if ray misses bench/screen
    out.copy(origin).addScaledVector(dir, 4.5);
    return false;
  }

  out.copy(origin).addScaledVector(dir, bestT);
  return true;
}

const MAX_INCIDENT = 96;
const MAX_INTERNAL = 64;
const MAX_REFRACTED = 64;
const MAX_SHADOW_EDGES = 12;
const MAX_IMPACTS = 64;

/**
 * Reusable pre-allocated ray tracer so zero GC occurs during interactive dragging.
 */
export class OpticalRayTracer {
  public readonly result: RayTraceResult = {
    incidentPositions: new Float32Array(MAX_INCIDENT * 6),
    internalPositions: new Float32Array(MAX_INTERNAL * 6),
    refractedPositions: new Float32Array(MAX_REFRACTED * 6),
    shadowEdgePositions: new Float32Array(MAX_SHADOW_EDGES * 6),
    impactPoints: new Float32Array(MAX_IMPACTS * 3),
    incidentCount: 0,
    internalCount: 0,
    refractedCount: 0,
    shadowEdgeCount: 0,
    impactCount: 0,
  };

  private readonly _origin = new THREE.Vector3();
  private readonly _beamDir = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _pEnter = new THREE.Vector3();
  private readonly _nEnter = new THREE.Vector3();
  private readonly _dirInternal = new THREE.Vector3();
  private readonly _pExit = new THREE.Vector3();
  private readonly _nExit = new THREE.Vector3();
  private readonly _dirExit = new THREE.Vector3();
  private readonly _pImpact = new THREE.Vector3();

  public trace(params: SimulationParams): RayTraceResult {
    const r = this.result;
    r.incidentCount = 0;
    r.internalCount = 0;
    r.refractedCount = 0;
    r.shadowEdgeCount = 0;
    r.impactCount = 0;

    if (!params.flashlightOn || !params.showRays) {
      return r;
    }

    this._origin.set(params.lightPos.x, params.lightPos.y, params.lightPos.z);
    computeLightDirection(
      params.lightPos,
      params.autoAim,
      params.manualYaw,
      params.manualPitch,
      this._beamDir
    );

    // Offset origin slightly forward to the flashlight front lens (~0.42 units)
    const lensOrigin = _tmpVecC.copy(this._origin).addScaledVector(this._beamDir, 0.42);

    // Construct orthonormal basis around beam axis
    const worldUp = _tmpVecA.set(0, 1, 0);
    if (Math.abs(this._beamDir.dot(worldUp)) > 0.96) {
      worldUp.set(0, 0, 1);
    }
    this._right.crossVectors(this._beamDir, worldUp).normalize();
    this._up.crossVectors(this._right, this._beamDir).normalize();

    const horizDist = Math.hypot(lensOrigin.x, lensOrigin.z);
    const bottleHalfAngle = Math.asin(
      Math.min(0.98, BOTTLE_RADIUS / Math.max(horizDist, BOTTLE_RADIUS + 0.05))
    );
    const beamMaxAngle = THREE.MathUtils.degToRad(params.beamAngleDeg);
    const waterH = params.waterLevel * BOTTLE_CYL_HEIGHT;
    const isOpaque = params.bottleStyle === 'opaque';
    const waterN = isOpaque ? 1.0 : params.refractiveIndex;

    // 1. Trace horizontal fan of rays across 2 vertical tiers (lower water & upper water/air)
    const tierHeights = [
      Math.max(0.28, Math.min(waterH * 0.55, 0.85)),
      waterH > 0.25 && waterH < 1.35 ? Math.min(1.52, waterH + 0.32) : 1.35,
    ];
    const horizontalSamples = 13;

    for (let tIdx = 0; tIdx < tierHeights.length; tIdx++) {
      const targetY = tierHeights[tIdx];
      for (let i = 0; i < horizontalSamples; i++) {
        const u = (i / (horizontalSamples - 1)) * 2 - 1; // -1 .. +1
        // Aim slightly wider than bottle silhouette so 2 outer rays graze/miss the bottle
        const lateralOffset = u * BOTTLE_RADIUS * 1.15;
        const perpX = -lensOrigin.z / Math.max(horizDist, 0.001);
        const perpZ = lensOrigin.x / Math.max(horizDist, 0.001);

        this._rayDir
          .set(perpX * lateralOffset - lensOrigin.x, targetY - lensOrigin.y, perpZ * lateralOffset - lensOrigin.z)
          .normalize();

        // Check if ray is inside flashlight cone
        if (this._rayDir.dot(this._beamDir) < Math.cos(beamMaxAngle + 0.04)) {
          continue;
        }

        const tHit = intersectCylinderXZ(
          lensOrigin.x,
          lensOrigin.z,
          this._rayDir.x,
          this._rayDir.z,
          BOTTLE_RADIUS,
          false
        );

        if (tHit !== null) {
          this._pEnter.copy(lensOrigin).addScaledVector(this._rayDir, tHit);

          if (this._pEnter.y > 0.02 && this._pEnter.y <= BOTTLE_CYL_HEIGHT) {
            // Incident segment stops at bottle entry
            if (r.incidentCount < MAX_INCIDENT) {
              const idx = r.incidentCount * 6;
              r.incidentPositions[idx] = lensOrigin.x;
              r.incidentPositions[idx + 1] = lensOrigin.y;
              r.incidentPositions[idx + 2] = lensOrigin.z;
              r.incidentPositions[idx + 3] = this._pEnter.x;
              r.incidentPositions[idx + 4] = this._pEnter.y;
              r.incidentPositions[idx + 5] = this._pEnter.z;
              r.incidentCount++;
            }

            if (isOpaque) {
              continue; // Blocked by opaque bottle
            }

            const inWater = this._pEnter.y <= waterH;
            const mediumN = inWater ? waterN : 1.02;

            // Outward normal at entry
            this._nEnter.set(this._pEnter.x, 0, this._pEnter.z).normalize();
            const refractedIn = refractVector(
              this._rayDir,
              this._nEnter,
              1.0 / mediumN,
              this._dirInternal
            );

            if (!refractedIn) continue;

            const tExit = intersectCylinderXZ(
              this._pEnter.x,
              this._pEnter.z,
              this._dirInternal.x,
              this._dirInternal.z,
              BOTTLE_RADIUS,
              true
            );

            if (tExit !== null) {
              this._pExit.copy(this._pEnter).addScaledVector(this._dirInternal, tExit);

              if (r.internalCount < MAX_INTERNAL) {
                const idx = r.internalCount * 6;
                r.internalPositions[idx] = this._pEnter.x;
                r.internalPositions[idx + 1] = this._pEnter.y;
                r.internalPositions[idx + 2] = this._pEnter.z;
                r.internalPositions[idx + 3] = this._pExit.x;
                r.internalPositions[idx + 4] = this._pExit.y;
                r.internalPositions[idx + 5] = this._pExit.z;
                r.internalCount++;
              }

              // Normal pointing INTO the cylinder for exit refraction (medium -> air)
              this._nExit.set(-this._pExit.x, 0, -this._pExit.z).normalize();
              const refractedOut = refractVector(
                this._dirInternal,
                this._nExit,
                mediumN,
                this._dirExit
              );

              if (refractedOut) {
                const hitSurface = intersectBenchOrScreen(
                  this._pExit,
                  this._dirExit,
                  params.showScreen,
                  this._pImpact
                );

                if (r.refractedCount < MAX_REFRACTED) {
                  const idx = r.refractedCount * 6;
                  r.refractedPositions[idx] = this._pExit.x;
                  r.refractedPositions[idx + 1] = this._pExit.y;
                  r.refractedPositions[idx + 2] = this._pExit.z;
                  r.refractedPositions[idx + 3] = this._pImpact.x;
                  r.refractedPositions[idx + 4] = this._pImpact.y;
                  r.refractedPositions[idx + 5] = this._pImpact.z;
                  r.refractedCount++;
                }

                if (hitSurface && r.impactCount < MAX_IMPACTS) {
                  const idx = r.impactCount * 3;
                  r.impactPoints[idx] = this._pImpact.x;
                  r.impactPoints[idx + 1] = this._pImpact.y + 0.008;
                  r.impactPoints[idx + 2] = this._pImpact.z;
                  r.impactCount++;
                }
              }
            }
            continue;
          }
        }

        // Ray missed cylinder (outer grazing beam): show straight path to bench/screen
        intersectBenchOrScreen(lensOrigin, this._rayDir, params.showScreen, this._pImpact);
        if (r.shadowEdgeCount < MAX_SHADOW_EDGES) {
          const idx = r.shadowEdgeCount * 6;
          r.shadowEdgePositions[idx] = lensOrigin.x;
          r.shadowEdgePositions[idx + 1] = lensOrigin.y;
          r.shadowEdgePositions[idx + 2] = lensOrigin.z;
          r.shadowEdgePositions[idx + 3] = this._pImpact.x;
          r.shadowEdgePositions[idx + 4] = this._pImpact.y;
          r.shadowEdgePositions[idx + 5] = this._pImpact.z;
          r.shadowEdgeCount++;
        }
      }
    }

    // 2. Top-of-bottle shadow boundary ray (illustrates shadow length geometry!)
    this._rayDir.set(-lensOrigin.x, BOTTLE_TOTAL_HEIGHT - lensOrigin.y, -lensOrigin.z).normalize();
    if (this._rayDir.dot(this._beamDir) >= Math.cos(beamMaxAngle + 0.15)) {
      intersectBenchOrScreen(lensOrigin, this._rayDir, params.showScreen, this._pImpact);
      if (r.shadowEdgeCount < MAX_SHADOW_EDGES) {
        const idx = r.shadowEdgeCount * 6;
        r.shadowEdgePositions[idx] = lensOrigin.x;
        r.shadowEdgePositions[idx + 1] = lensOrigin.y;
        r.shadowEdgePositions[idx + 2] = lensOrigin.z;
        r.shadowEdgePositions[idx + 3] = this._pImpact.x;
        r.shadowEdgePositions[idx + 4] = this._pImpact.y;
        r.shadowEdgePositions[idx + 5] = this._pImpact.z;
        r.shadowEdgeCount++;
      }
    }

    // 3. Left/Right tangent silhouette rays (illustrates shadow width geometry!)
    for (const side of [-1, 1]) {
      const tangentAngle = bottleHalfAngle * side;
      const baseAngle = Math.atan2(-lensOrigin.z, -lensOrigin.x);
      const ang = baseAngle + tangentAngle;
      const distToTangent = Math.sqrt(Math.max(0.01, horizDist * horizDist - BOTTLE_RADIUS * BOTTLE_RADIUS));
      const tx = lensOrigin.x + Math.cos(ang) * distToTangent;
      const tz = lensOrigin.z + Math.sin(ang) * distToTangent;
      this._rayDir.set(tx - lensOrigin.x, 0.7 - lensOrigin.y, tz - lensOrigin.z).normalize();
      if (this._rayDir.dot(this._beamDir) >= Math.cos(beamMaxAngle + 0.12)) {
        intersectBenchOrScreen(lensOrigin, this._rayDir, params.showScreen, this._pImpact);
        if (r.shadowEdgeCount < MAX_SHADOW_EDGES) {
          const idx = r.shadowEdgeCount * 6;
          r.shadowEdgePositions[idx] = lensOrigin.x;
          r.shadowEdgePositions[idx + 1] = lensOrigin.y;
          r.shadowEdgePositions[idx + 2] = lensOrigin.z;
          r.shadowEdgePositions[idx + 3] = this._pImpact.x;
          r.shadowEdgePositions[idx + 4] = this._pImpact.y;
          r.shadowEdgePositions[idx + 5] = this._pImpact.z;
          r.shadowEdgeCount++;
        }
      }
    }

    return r;
  }
}
