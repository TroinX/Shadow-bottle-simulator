import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BENCH_HALF_D,
  BENCH_HALF_W,
  BOTTLE_AIM_Y,
  BOTTLE_CYL_HEIGHT,
  BOTTLE_RADIUS,
  BOTTLE_TOTAL_HEIGHT,
  OpticalRayTracer,
  SCREEN_Z,
  SimulationParams,
  computeLightDirection,
  computeOpticsMetrics,
} from '../physics/optics';
import { CausticUniforms, createOpticalReceiverMaterial } from './causticMaterial';
import {
  BottleRig,
  FlashlightRig,
  createBenchAndScreen,
  createBottleGroup,
  createFlashlightGroup,
} from './models';
import {
  createContactShadowTexture,
  createOpticalBenchTexture,
  createProjectionScreenTexture,
} from './textures';

export type CameraPresetId = 'three-quarter' | 'side' | 'top' | 'screen';

interface CameraPreset {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  'three-quarter': {
    pos: new THREE.Vector3(4.3, 3.35, 5.1),
    target: new THREE.Vector3(-0.2, 0.95, -0.5),
  },
  side: {
    pos: new THREE.Vector3(6.8, 1.85, 0.2),
    target: new THREE.Vector3(0.0, 1.0, -0.4),
  },
  top: {
    pos: new THREE.Vector3(0.0, 8.2, 1.2),
    target: new THREE.Vector3(0.0, 0.0, -0.6),
  },
  screen: {
    pos: new THREE.Vector3(1.6, 2.2, 5.8),
    target: new THREE.Vector3(0.0, 1.2, -2.2),
  },
};

// Reusable module-level math scratchpads (zero GC in loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _dragPlane = new THREE.Plane();
const _dragHit = new THREE.Vector3();
const _mouseNDC = new THREE.Vector2();

export interface SceneCallbacks {
  onLightPosChange: (pos: { x: number; y: number; z: number }) => void;
  onDragStateChange: (mode: 'none' | 'body' | 'height') => void;
  onContextLost: (lost: boolean) => void;
}

export class OpticsSceneManager {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private bottleRig: BottleRig;
  private flashlightRig: FlashlightRig;
  private spotLight: THREE.SpotLight;
  private beamConeMesh: THREE.Mesh;
  private beamConeMat: THREE.ShaderMaterial;
  private screenGroup: THREE.Group;

  private sharedUniforms: CausticUniforms;
  private rayTracer = new OpticalRayTracer();

  // 3D Ray Visualizer meshes
  private raysGroup: THREE.Group;
  private incidentLine: THREE.LineSegments;
  private internalLine: THREE.LineSegments;
  private refractedLine: THREE.LineSegments;
  private shadowEdgeLine: THREE.LineSegments;
  private impactDots: THREE.InstancedMesh;

  // 3D Shadow Dimension Ruler
  private rulerGroup: THREE.Group;
  private rulerLengthLine: THREE.Line;
  private rulerWidthLine: THREE.Line;

  // Interaction & Animation state
  private raycaster = new THREE.Raycaster();
  private dragMode: 'none' | 'body' | 'height' = 'none';
  private dragPlaneMode: 'xz' | 'y' = 'xz';
  private dragOffset = new THREE.Vector3();
  private params: SimulationParams;

  private lightTargetPos: THREE.Vector3 | null = null;
  private camTargetPos: THREE.Vector3 | null = null;
  private camTargetLook: THREE.Vector3 | null = null;

  private clock = new THREE.Clock();
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private disposed = false;

  private disposables: Array<{ dispose: () => void }> = [];

  constructor(
    container: HTMLElement,
    initialParams: SimulationParams,
    callbacks: SceneCallbacks
  ) {
    this.container = container;
    this.params = { ...initialParams, lightPos: { ...initialParams.lightPos } };
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090d14);
    this.scene.fog = new THREE.FogExp2(0x090d14, 0.042);

    const aspect = (container.clientWidth || 1280) / Math.max(1, container.clientHeight || 720);
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 60);
    this.camera.position.copy(CAMERA_PRESETS['three-quarter'].pos);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(CAMERA_PRESETS['three-quarter'].target);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 2.6;
    this.controls.maxDistance = 14.5;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minPolarAngle = 0.12;
    this.controls.update();

    // Studio Environment Map (PMREM + RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.54;
    this.disposables.push(envTex);
    pmrem.dispose();

    // Three-point studio lab lighting (dimmer room fill so bold flashlight & shadows pop)
    const hemiLight = new THREE.HemisphereLight(0x9ec5ef, 0x0f1520, 0.19);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 0.16);
    keyLight.position.set(5, 8, 4);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.24);
    rimLight.position.set(-4, 5, -5);
    this.scene.add(rimLight);

    // Flashlight SpotLight (bold intensity for unmistakable light pool & shadow contrast)
    this.spotLight = new THREE.SpotLight(0xfff7e6, 9.5, 24, Math.PI / 6, 0.34, 1.15);
    this.spotLight.castShadow = !this.isSoftwareGl;
    this.spotLight.shadow.mapSize.set(2048, 2048);
    this.spotLight.shadow.camera.near = 0.4;
    this.spotLight.shadow.camera.far = 18;
    this.spotLight.shadow.bias = -0.0004;
    this.spotLight.shadow.normalBias = 0.015;
    this.scene.add(this.spotLight);
    this.scene.add(this.spotLight.target);

    // Shared caustic shader uniforms
    this.sharedUniforms = {
      uLightPos: { value: new THREE.Vector3() },
      uLightDir: { value: new THREE.Vector3(0, 0, -1) },
      uBeamAngle: { value: THREE.MathUtils.degToRad(initialParams.beamAngleDeg) },
      uFlashlightOn: { value: initialParams.flashlightOn ? 1.0 : 0.0 },
      uBottleRadius: { value: BOTTLE_RADIUS },
      uBottleCylHeight: { value: BOTTLE_CYL_HEIGHT },
      uBottleTotalHeight: { value: BOTTLE_TOTAL_HEIGHT },
      uWaterLevel: { value: initialParams.waterLevel },
      uRefractiveIndex: { value: initialParams.refractiveIndex },
      uBottleStyle: { value: 0.0 },
    };

    // Procedural Textures & Optical Receiver Materials
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const benchTex = createOpticalBenchTexture(maxAniso);
    const screenTex = createProjectionScreenTexture(maxAniso);
    const contactTex = createContactShadowTexture();
    this.disposables.push(benchTex, screenTex, contactTex);

    const benchMat = createOpticalReceiverMaterial(
      {
        map: benchTex,
        roughness: 0.78,
        metalness: 0.14,
      },
      this.sharedUniforms
    );
    const screenMat = createOpticalReceiverMaterial(
      {
        map: screenTex,
        roughness: 0.88,
        metalness: 0.04,
      },
      this.sharedUniforms
    );
    this.disposables.push(benchMat, screenMat);

    const { envGroup, screenGroup } = createBenchAndScreen(benchMat, screenMat);
    this.screenGroup = screenGroup;
    this.scene.add(envGroup);

    // Water Bottle Assembly
    this.bottleRig = createBottleGroup(this.isSoftwareGl, contactTex);
    this.scene.add(this.bottleRig.group);

    // Graspable Flashlight Assembly
    this.flashlightRig = createFlashlightGroup();
    this.scene.add(this.flashlightRig.group);

    // Volumetric Beam Cone attached to flashlight headPivot
    const coneGeo = new THREE.CylinderGeometry(0.17, 1.0, 1.0, 40, 1, true);
    coneGeo.translate(0, -0.5, 0);
    coneGeo.rotateX(-Math.PI / 2); // Base at z=0, expands toward +Z
    this.beamConeMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xfff4d4) },
        uOpacity: { value: 0.26 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vec3 viewDir = normalize(vViewPos);
          float fresnel = abs(dot(viewDir, normalize(vNormalView)));
          float edgeFade = pow(fresnel, 1.45);
          float lengthFade = smoothstep(0.0, 0.92, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
          float alpha = edgeFade * lengthFade * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.beamConeMesh = new THREE.Mesh(coneGeo, this.beamConeMat);
    this.beamConeMesh.position.z = 0.42;
    this.beamConeMesh.renderOrder = 5;
    this.flashlightRig.headPivot.add(this.beamConeMesh);

    // 3D Snell Ray Visualizer
    this.raysGroup = new THREE.Group();
    this.scene.add(this.raysGroup);

    this.incidentLine = this.createRayLines(
      this.rayTracer.result.incidentPositions,
      0xfcd34d,
      0.85
    );
    this.internalLine = this.createRayLines(
      this.rayTracer.result.internalPositions,
      0x38bdf8,
      0.95
    );
    this.refractedLine = this.createRayLines(
      this.rayTracer.result.refractedPositions,
      0x7dd3fc,
      0.92
    );
    this.shadowEdgeLine = this.createRayLines(
      this.rayTracer.result.shadowEdgePositions,
      0xfb923c,
      0.55
    );
    this.raysGroup.add(
      this.incidentLine,
      this.internalLine,
      this.refractedLine,
      this.shadowEdgeLine
    );

    const dotGeo = new THREE.SphereGeometry(0.032, 10, 10);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.9,
    });
    this.impactDots = new THREE.InstancedMesh(dotGeo, dotMat, 64);
    this.impactDots.frustumCulled = false;
    this.impactDots.count = 0;
    this.raysGroup.add(this.impactDots);

    // 3D Dynamic Shadow Ruler Callipers on bench surface
    this.rulerGroup = new THREE.Group();
    this.scene.add(this.rulerGroup);

    const lenGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.016, 0),
      new THREE.Vector3(0, 0.016, -2),
    ]);
    const lenMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85 });
    this.rulerLengthLine = new THREE.Line(lenGeo, lenMat);
    this.rulerGroup.add(this.rulerLengthLine);

    const widGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.5, 0.016, -1.5),
      new THREE.Vector3(0.5, 0.016, -1.5),
    ]);
    const widMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
    this.rulerWidthLine = new THREE.Line(widGeo, widMat);
    this.rulerGroup.add(this.rulerWidthLine);

    // Pre-compile shaders on GPU for zero first-drag stutter
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.applyParams(this.params);
    this.requestRender();
  }

  private createRayLines(buffer: Float32Array, color: number, opacity: number): THREE.LineSegments {
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(buffer, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    geo.setDrawRange(0, 0);
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const line = new THREE.LineSegments(geo, mat);
    line.frustumCulled = false;
    line.renderOrder = 6;
    return line;
  }

  private bindEvents() {
    const canvas = this.renderer.domElement;

    this.controls.addEventListener('change', () => {
      this.requestRender();
    });
    this.controls.addEventListener('start', () => {
      // User manual orbit cancels scripted camera transition
      this.camTargetPos = null;
      this.camTargetLook = null;
    });

    canvas.addEventListener('pointerdown', this.onPointerDown, { capture: true });
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('resize', this.onResize);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private updateMouseNDC(event: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _mouseNDC.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    _mouseNDC.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pickFlashlightHandle(event: PointerEvent): 'none' | 'body' | 'height' {
    this.updateMouseNDC(event);
    this.raycaster.layers.set(1);
    this.raycaster.setFromCamera(_mouseNDC, this.camera);
    const hits = this.raycaster.intersectObjects(
      [this.flashlightRig.heightHitboxMesh, this.flashlightRig.hitboxMesh],
      false
    );
    if (hits.length === 0) return 'none';
    const role = hits[0].object.userData.dragRole;
    return role === 'height' ? 'height' : 'body';
  }

  private activePointerId: number | null = null;

  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const hitRole = this.pickFlashlightHandle(event);
    if (hitRole === 'none') return;

    // Prevent OrbitControls from capturing this touch/mouse gesture
    event.stopImmediatePropagation();
    event.preventDefault();
    this.activePointerId = event.pointerId;
    try {
      this.renderer.domElement.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture unsupported
    }

    // Determine drag mode: height handle, Shift key, or explicit Y mode
    const effectiveMode: 'body' | 'height' =
      hitRole === 'height' || event.shiftKey || this.dragPlaneMode === 'y'
        ? 'height'
        : 'body';

    this.dragMode = effectiveMode;
    this.lightTargetPos = null;
    this.controls.enabled = false;
    this.flashlightRig.setDragging(effectiveMode);
    this.callbacks.onDragStateChange(effectiveMode);
    this.renderer.domElement.style.cursor = effectiveMode === 'height' ? 'ns-resize' : 'grabbing';

    const cur = this.flashlightRig.group.position;
    if (effectiveMode === 'body') {
      // Horizontal drag plane at flashlight's current Y height
      _dragPlane.set(_up, -cur.y);
    } else {
      // Vertical plane facing camera through flashlight position
      _vA.copy(this.camera.position).sub(cur);
      _vA.y = 0;
      if (_vA.lengthSq() < 1e-4) _vA.set(0, 0, 1);
      _vA.normalize();
      _dragPlane.setFromNormalAndCoplanarPoint(_vA, cur);
    }

    this.updateMouseNDC(event);
    this.raycaster.setFromCamera(_mouseNDC, this.camera);
    if (this.raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
      this.dragOffset.copy(cur).sub(_dragHit);
    } else {
      this.dragOffset.set(0, 0, 0);
    }

    this.requestRender();
  };

  private onPointerMove = (event: PointerEvent) => {
    if (this.dragMode === 'none') {
      // Hover feedback when pointer is over the canvas
      if (event.target === this.renderer.domElement) {
        const hover = this.pickFlashlightHandle(event);
        this.flashlightRig.setHovered(hover);
        if (hover === 'height') {
          this.renderer.domElement.style.cursor = 'ns-resize';
        } else if (hover === 'body') {
          this.renderer.domElement.style.cursor =
            this.dragPlaneMode === 'y' ? 'ns-resize' : 'grab';
        } else {
          this.renderer.domElement.style.cursor = 'default';
        }
        this.requestRender();
      }
      return;
    }

    this.updateMouseNDC(event);
    this.raycaster.setFromCamera(_mouseNDC, this.camera);
    if (!this.raycaster.ray.intersectPlane(_dragPlane, _dragHit)) return;

    _dragHit.add(this.dragOffset);

    let nx = this.params.lightPos.x;
    let ny = this.params.lightPos.y;
    let nz = this.params.lightPos.z;

    if (this.dragMode === 'body') {
      nx = THREE.MathUtils.clamp(_dragHit.x, -BENCH_HALF_W + 0.7, BENCH_HALF_W - 0.7);
      const minZ = this.params.showScreen ? SCREEN_Z + 0.65 : -BENCH_HALF_D + 0.7;
      nz = THREE.MathUtils.clamp(_dragHit.z, minZ, BENCH_HALF_D - 0.55);

      // Keep flashlight outside safety collision radius around bottle
      const distSq = nx * nx + nz * nz;
      const minDist = 0.92;
      if (distSq < minDist * minDist) {
        const d = Math.sqrt(Math.max(1e-5, distSq));
        nx = (nx / d) * minDist;
        nz = (nz / d) * minDist;
      }
    } else {
      ny = THREE.MathUtils.clamp(_dragHit.y, 0.44, 3.85);
    }

    this.params.lightPos.x = nx;
    this.params.lightPos.y = ny;
    this.params.lightPos.z = nz;
    this.syncSceneFromParams();
    this.callbacks.onLightPosChange({ x: nx, y: ny, z: nz });
    this.requestRender();
  };

  private onPointerUp = (event: PointerEvent) => {
    if (this.activePointerId !== null && event.pointerId === this.activePointerId) {
      try {
        if (this.renderer.domElement.hasPointerCapture(this.activePointerId)) {
          this.renderer.domElement.releasePointerCapture(this.activePointerId);
        }
      } catch {
        // Ignore
      }
      this.activePointerId = null;
    }
    if (this.dragMode === 'none') return;
    this.dragMode = 'none';
    this.controls.enabled = true;
    this.flashlightRig.setDragging('none');
    this.callbacks.onDragStateChange('none');
    this.renderer.domElement.style.cursor = 'grab';
    this.requestRender();
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.requestRender();
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private onContextRestored = () => {
    this.callbacks.onContextLost(false);
    this.requestRender();
  };

  public setDragPlaneMode(mode: 'xz' | 'y') {
    this.dragPlaneMode = mode;
  }

  public animateLightTo(pos: { x: number; y: number; z: number }) {
    if (!this.lightTargetPos) {
      this.lightTargetPos = new THREE.Vector3();
    }
    this.lightTargetPos.set(pos.x, pos.y, pos.z);
    this.requestRender();
  }

  public animateCameraPreset(id: CameraPresetId) {
    const preset = CAMERA_PRESETS[id];
    this.camTargetPos = preset.pos.clone();
    this.camTargetLook = preset.target.clone();
    this.requestRender();
  }

  public applyParams(next: SimulationParams) {
    this.params = { ...next, lightPos: { ...next.lightPos } };
    this.syncSceneFromParams();
    this.requestRender();
  }

  private syncSceneFromParams() {
    const p = this.params;
    const { x, y, z } = p.lightPos;

    // Update flashlight assembly transform
    this.flashlightRig.group.position.set(x, y, z);

    // Keep vertical plumb stem grounded on y = 0
    this.flashlightRig.elevationStem.scale.set(1, y, 1);
    this.flashlightRig.elevationStem.position.set(0, -y * 0.5, 0);
    const puck = this.flashlightRig.group.getObjectByName('FlashlightBasePuck');
    if (puck) {
      puck.position.set(0, -y + 0.015, 0);
    }

    const handleY = y > 0.85 ? -0.34 : 0.34;
    this.flashlightRig.elevationHandle.position.set(0, handleY, 0);
    this.flashlightRig.heightHitboxMesh.position.set(0, handleY, 0);

    // Orient flashlight headPivot toward computed direction (+Z forward in local space)
    computeLightDirection(p.lightPos, p.autoAim, p.manualYaw, p.manualPitch, _vA);
    _vB.set(0, 0, 1);
    _quat.setFromUnitVectors(_vB, _vA);
    this.flashlightRig.headPivot.quaternion.copy(_quat);
    this.flashlightRig.setPowered(p.flashlightOn);

    // Position SpotLight right at the front lens
    _vC.set(x, y, z).addScaledVector(_vA, 0.43);
    this.spotLight.position.copy(_vC);
    this.spotLight.target.position.copy(_vC).addScaledVector(_vA, 4.0);
    this.spotLight.target.updateMatrixWorld();

    const angleRad = THREE.MathUtils.degToRad(p.beamAngleDeg);
    this.spotLight.angle = angleRad;
    this.spotLight.intensity = p.flashlightOn ? 9.5 : 0.0;

    // Volumetric cone scale matching beamAngleDeg
    this.beamConeMesh.visible = p.flashlightOn;
    if (p.flashlightOn) {
      const coneLen = 6.2;
      const coneR = Math.tan(angleRad) * coneLen;
      this.beamConeMesh.scale.set(coneR, coneR, coneLen);
    }

    // Update Bottle & Screen visibility
    this.bottleRig.updateWaterLevel(p.waterLevel);
    this.bottleRig.updateStyle(p.bottleStyle, this.isSoftwareGl);
    this.screenGroup.visible = p.showScreen;

    // Update shared GLSL Caustic & Shadow Uniforms
    this.sharedUniforms.uLightPos.value.copy(_vC);
    this.sharedUniforms.uLightDir.value.copy(_vA);
    this.sharedUniforms.uBeamAngle.value = angleRad;
    this.sharedUniforms.uFlashlightOn.value = p.flashlightOn ? 1.0 : 0.0;
    this.sharedUniforms.uWaterLevel.value = p.waterLevel;
    this.sharedUniforms.uRefractiveIndex.value = p.refractiveIndex;
    this.sharedUniforms.uBottleStyle.value =
      p.bottleStyle === 'clear' ? 0.0 : p.bottleStyle === 'frosted' ? 1.0 : 2.0;

    // Update 3D Snell Ray Visualizer
    this.raysGroup.visible = p.showRays && p.flashlightOn;
    if (p.showRays && p.flashlightOn) {
      const res = this.rayTracer.trace(p);

      (this.incidentLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.incidentLine.geometry.setDrawRange(0, res.incidentCount * 2);

      (this.internalLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.internalLine.geometry.setDrawRange(0, res.internalCount * 2);

      (this.refractedLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.refractedLine.geometry.setDrawRange(0, res.refractedCount * 2);

      (this.shadowEdgeLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.shadowEdgeLine.geometry.setDrawRange(0, res.shadowEdgeCount * 2);

      this.impactDots.count = res.impactCount;
      for (let i = 0; i < res.impactCount; i++) {
        _mat4.makeTranslation(
          res.impactPoints[i * 3],
          res.impactPoints[i * 3 + 1],
          res.impactPoints[i * 3 + 2]
        );
        this.impactDots.setMatrixAt(i, _mat4);
      }
      this.impactDots.instanceMatrix.needsUpdate = true;
    }

    // Update 3D Shadow Ruler Callipers
    this.rulerGroup.visible = p.showRuler && p.flashlightOn;
    if (p.showRuler && p.flashlightOn) {
      const metrics = computeOpticsMetrics(p);
      const horizDist = Math.max(0.01, Math.hypot(x, z));
      const awayX = -x / horizDist;
      const awayZ = -z / horizDist;
      const perpX = -awayZ;
      const perpZ = awayX;

      const shadowLen = Math.min(metrics.shadowLengthCm / 10, 4.8);
      const lenAttr = this.rulerLengthLine.geometry.attributes.position as THREE.BufferAttribute;
      lenAttr.setXYZ(0, 0, 0.016, 0);
      lenAttr.setXYZ(1, awayX * shadowLen, 0.016, awayZ * shadowLen);
      lenAttr.needsUpdate = true;

      const sampleDist = Math.min(1.5, shadowLen * 0.7);
      const halfW = (metrics.shadowWidthAt15Cm / 10) * 0.5;
      const cx = awayX * sampleDist;
      const cz = awayZ * sampleDist;
      const widAttr = this.rulerWidthLine.geometry.attributes.position as THREE.BufferAttribute;
      widAttr.setXYZ(0, cx - perpX * halfW, 0.016, cz - perpZ * halfW);
      widAttr.setXYZ(1, cx + perpX * halfW, 0.016, cz + perpZ * halfW);
      widAttr.needsUpdate = true;
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  public requestRender() {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;

    this.frameId = requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;

      const dt = Math.min(this.clock.getDelta(), 0.08);
      let stillAnimating = false;

      // Smooth exponential damping for flashlight preset transitions
      if (this.lightTargetPos) {
        const cur = this.params.lightPos;
        const lambda = 9.0;
        const nx = THREE.MathUtils.damp(cur.x, this.lightTargetPos.x, lambda, dt);
        const ny = THREE.MathUtils.damp(cur.y, this.lightTargetPos.y, lambda, dt);
        const nz = THREE.MathUtils.damp(cur.z, this.lightTargetPos.z, lambda, dt);

        cur.x = nx;
        cur.y = ny;
        cur.z = nz;
        this.syncSceneFromParams();
        this.callbacks.onLightPosChange({ x: nx, y: ny, z: nz });

        if (
          _vD
            .set(
              this.lightTargetPos.x - nx,
              this.lightTargetPos.y - ny,
              this.lightTargetPos.z - nz
            )
            .lengthSq() < 0.0002
        ) {
          cur.x = this.lightTargetPos.x;
          cur.y = this.lightTargetPos.y;
          cur.z = this.lightTargetPos.z;
          this.syncSceneFromParams();
          this.callbacks.onLightPosChange({ ...cur });
          this.lightTargetPos = null;
        } else {
          stillAnimating = true;
        }
      }

      // Smooth exponential damping for camera presets
      if (this.camTargetPos && this.camTargetLook) {
        const lambda = 7.5;
        this.camera.position.x = THREE.MathUtils.damp(
          this.camera.position.x,
          this.camTargetPos.x,
          lambda,
          dt
        );
        this.camera.position.y = THREE.MathUtils.damp(
          this.camera.position.y,
          this.camTargetPos.y,
          lambda,
          dt
        );
        this.camera.position.z = THREE.MathUtils.damp(
          this.camera.position.z,
          this.camTargetPos.z,
          lambda,
          dt
        );

        this.controls.target.x = THREE.MathUtils.damp(
          this.controls.target.x,
          this.camTargetLook.x,
          lambda,
          dt
        );
        this.controls.target.y = THREE.MathUtils.damp(
          this.controls.target.y,
          this.camTargetLook.y,
          lambda,
          dt
        );
        this.controls.target.z = THREE.MathUtils.damp(
          this.controls.target.z,
          this.camTargetLook.z,
          lambda,
          dt
        );

        if (
          this.camera.position.distanceToSquared(this.camTargetPos) < 0.0004 &&
          this.controls.target.distanceToSquared(this.camTargetLook) < 0.0004
        ) {
          this.camera.position.copy(this.camTargetPos);
          this.controls.target.copy(this.camTargetLook);
          this.camTargetPos = null;
          this.camTargetLook = null;
        } else {
          stillAnimating = true;
        }
      }

      if (this.controls.update()) {
        stillAnimating = true;
      }

      this.renderer.render(this.scene, this.camera);

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty || stillAnimating) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown, { capture: true });
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);
    canvas.removeEventListener('webglcontextlost', this.onContextLost);
    canvas.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.controls.dispose();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material?.dispose();
        }
      }
    });

    for (const d of this.disposables) {
      d.dispose();
    }

    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
