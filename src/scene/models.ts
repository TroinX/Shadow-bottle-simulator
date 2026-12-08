import * as THREE from 'three';
import {
  BENCH_HALF_D,
  BENCH_HALF_W,
  BOTTLE_CYL_HEIGHT,
  BOTTLE_RADIUS,
  SCREEN_Z,
} from '../physics/optics';
import { createKnurlTexture } from './textures';

export interface BottleRig {
  group: THREE.Group;
  outerMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  meniscusMesh: THREE.Mesh;
  capGroup: THREE.Group;
  outerMaterial: THREE.MeshPhysicalMaterial;
  waterMaterial: THREE.MeshPhysicalMaterial;
  meniscusMaterial: THREE.MeshPhysicalMaterial;
  updateWaterLevel: (level: number) => void;
  updateStyle: (style: 'clear' | 'frosted' | 'opaque', isSoftwareGl: boolean) => void;
}

export interface FlashlightRig {
  group: THREE.Group;
  headPivot: THREE.Group;
  bodyMesh: THREE.Mesh;
  gripMesh: THREE.Mesh;
  lensMesh: THREE.Mesh;
  ledMesh: THREE.Mesh;
  switchMesh: THREE.Mesh;
  grabRingMesh: THREE.Mesh;
  elevationStem: THREE.Mesh;
  elevationHandle: THREE.Mesh;
  hitboxMesh: THREE.Mesh;
  heightHitboxMesh: THREE.Mesh;
  ledMaterial: THREE.MeshStandardMaterial;
  grabRingMaterial: THREE.MeshStandardMaterial;
  elevationHandleMaterial: THREE.MeshStandardMaterial;
  setPowered: (on: boolean) => void;
  setHovered: (mode: 'none' | 'body' | 'height') => void;
  setDragging: (mode: 'none' | 'body' | 'height') => void;
}

/**
 * Builds a composite 7-part procedural Water Bottle THREE.Group pivoted at bottom-center (0, 0, 0).
 */
export function createBottleGroup(
  isSoftwareGl: boolean,
  contactShadowTex: THREE.Texture
): BottleRig {
  const group = new THREE.Group();
  group.name = 'WaterBottleAssembly';

  // 1. Outer PET Bottle Shell (LatheGeometry with smooth rounded heel, ribs, shoulder, neck, lip)
  const R = BOTTLE_RADIUS;
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(R * 0.72, 0.0),
    new THREE.Vector2(R * 0.94, 0.03),
    new THREE.Vector2(R, 0.12),
    new THREE.Vector2(R, 0.52),
    new THREE.Vector2(R * 0.975, 0.56), // subtle structural bottle rib
    new THREE.Vector2(R, 0.60),
    new THREE.Vector2(R, 1.12),
    new THREE.Vector2(R * 0.975, 1.16), // second structural rib
    new THREE.Vector2(R, 1.20),
    new THREE.Vector2(R, BOTTLE_CYL_HEIGHT),
    new THREE.Vector2(R * 0.92, 1.78),
    new THREE.Vector2(R * 0.72, 1.90),
    new THREE.Vector2(R * 0.44, 2.01),
    new THREE.Vector2(0.145, 2.06),
    new THREE.Vector2(0.145, 2.22),
    new THREE.Vector2(0.16, 2.24),
    new THREE.Vector2(0.145, 2.25),
  ];

  const outerGeo = new THREE.LatheGeometry(profile, 48);
  outerGeo.computeVertexNormals();

  const outerMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xeef6ff,
    roughness: 0.08,
    metalness: 0.0,
    transmission: isSoftwareGl ? 0.0 : 0.92,
    transparent: true,
    opacity: isSoftwareGl ? 0.34 : 1.0,
    ior: 1.49,
    thickness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const outerMesh = new THREE.Mesh(outerGeo, outerMaterial);
  outerMesh.renderOrder = 4;
  outerMesh.castShadow = false; // Analytical shader + cap handle transparent shadows cleanly
  group.add(outerMesh);

  // 2. Molded Base Foot Ring (gives physical weight & silhouette detail at y = 0)
  const baseRingGeo = new THREE.TorusGeometry(R * 0.86, 0.022, 12, 48);
  baseRingGeo.rotateX(Math.PI / 2);
  const baseRingMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbe3f8,
    roughness: 0.25,
    metalness: 0.05,
    transparent: true,
    opacity: 0.55,
  });
  const baseRingMesh = new THREE.Mesh(baseRingGeo, baseRingMat);
  baseRingMesh.position.y = 0.022;
  group.add(baseRingMesh);

  // 3. Inner Water Column (Cylindrical Lathe scaled dynamically by waterLevel)
  const innerR = R - 0.022;
  const waterProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(innerR * 0.85, 0.0),
    new THREE.Vector2(innerR, 0.05),
    new THREE.Vector2(innerR, 1.0),
    new THREE.Vector2(0.0, 1.0),
  ];
  const waterGeo = new THREE.LatheGeometry(waterProfile, 40);
  const waterMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xb8e6ff,
    roughness: 0.05,
    metalness: 0.0,
    transmission: isSoftwareGl ? 0.0 : 0.95,
    transparent: true,
    opacity: isSoftwareGl ? 0.48 : 1.0,
    ior: 1.333,
    thickness: 0.72,
    attenuationColor: new THREE.Color(0x6fd4ff),
    attenuationDistance: 2.2,
    depthWrite: false,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMaterial);
  waterMesh.position.y = 0.04;
  waterMesh.renderOrder = 2;
  group.add(waterMesh);

  // 4. Water Surface Meniscus Disc (subtle bright rim at the top of the water column)
  const meniscusGeo = new THREE.RingGeometry(0.0, innerR, 40);
  meniscusGeo.rotateX(-Math.PI / 2);
  const meniscusMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xdff5ff,
    roughness: 0.08,
    metalness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.52,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const meniscusMesh = new THREE.Mesh(meniscusGeo, meniscusMaterial);
  meniscusMesh.renderOrder = 3;
  group.add(meniscusMesh);

  // 5. Neck Tamper Collar Ring
  const collarGeo = new THREE.TorusGeometry(0.162, 0.014, 10, 32);
  collarGeo.rotateX(Math.PI / 2);
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.48,
    metalness: 0.08,
  });
  const collarMesh = new THREE.Mesh(collarGeo, capMat);
  collarMesh.position.y = 2.09;
  collarMesh.castShadow = true;
  group.add(collarMesh);

  // 6. Ribbed Bottle Cap Group (casts crisp solid shadow at top of bottle)
  const capGroup = new THREE.Group();
  const capProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.168, 2.11),
    new THREE.Vector2(0.168, 2.31),
    new THREE.Vector2(0.152, 2.34),
    new THREE.Vector2(0.0, 2.34),
  ];
  const capGeo = new THREE.LatheGeometry(capProfile, 32);
  const capMesh = new THREE.Mesh(capGeo, capMat);
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  capGroup.add(capMesh);

  // Knurled cap ridges (InstancedMesh)
  const ridgeGeo = new THREE.BoxGeometry(0.012, 0.17, 0.016);
  const ridgeCount = 24;
  const ridges = new THREE.InstancedMesh(ridgeGeo, capMat, ridgeCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ridgeCount; i++) {
    const a = (i / ridgeCount) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 0.168, 2.21, Math.sin(a) * 0.168);
    dummy.rotation.set(0, -a, 0);
    dummy.updateMatrix();
    ridges.setMatrixAt(i, dummy.matrix);
  }
  ridges.instanceMatrix.needsUpdate = true;
  ridges.computeBoundingSphere();
  capGroup.add(ridges);
  group.add(capGroup);

  // 7. Grounding Contact Shadow Disc beneath the bottle
  const contactGeo = new THREE.PlaneGeometry(1.4, 1.4);
  contactGeo.rotateX(-Math.PI / 2);
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const contactMesh = new THREE.Mesh(contactGeo, contactMat);
  contactMesh.position.y = 0.004;
  group.add(contactMesh);

  const updateWaterLevel = (level: number) => {
    const clamped = THREE.MathUtils.clamp(level, 0, 1);
    const visible = clamped > 0.015;
    waterMesh.visible = visible;
    meniscusMesh.visible = visible;
    const maxWaterHeight = BOTTLE_CYL_HEIGHT - 0.06;
    const h = Math.max(0.01, clamped * maxWaterHeight);
    waterMesh.scale.set(1, h, 1);
    meniscusMesh.position.y = 0.04 + h;
  };

  const updateStyle = (style: 'clear' | 'frosted' | 'opaque', softGl: boolean) => {
    if (style === 'opaque') {
      outerMaterial.color.setHex(0x334155);
      outerMaterial.roughness = 0.42;
      outerMaterial.metalness = 0.12;
      outerMaterial.transmission = 0.0;
      outerMaterial.transparent = false;
      outerMaterial.opacity = 1.0;
      outerMaterial.depthWrite = true;
      outerMesh.castShadow = true;
      waterMesh.visible = false;
      meniscusMesh.visible = false;
    } else if (style === 'frosted') {
      outerMaterial.color.setHex(0xdbeafe);
      outerMaterial.roughness = 0.36;
      outerMaterial.metalness = 0.0;
      outerMaterial.transmission = softGl ? 0.0 : 0.72;
      outerMaterial.transparent = true;
      outerMaterial.opacity = softGl ? 0.56 : 1.0;
      outerMaterial.depthWrite = false;
      outerMesh.castShadow = false;
    } else {
      outerMaterial.color.setHex(0xeef6ff);
      outerMaterial.roughness = 0.08;
      outerMaterial.metalness = 0.0;
      outerMaterial.transmission = softGl ? 0.0 : 0.92;
      outerMaterial.transparent = true;
      outerMaterial.opacity = softGl ? 0.34 : 1.0;
      outerMaterial.depthWrite = false;
      outerMesh.castShadow = false;
    }
    outerMaterial.needsUpdate = true;
  };

  updateWaterLevel(0.82);

  return {
    group,
    outerMesh,
    waterMesh,
    meniscusMesh,
    capGroup,
    outerMaterial,
    waterMaterial,
    meniscusMaterial,
    updateWaterLevel,
    updateStyle,
  };
}

/**
 * Builds a composite 9-part Graspable Flashlight THREE.Group with an articulated elevation stem & grab handles.
 * Forward direction in headPivot local space is +Z.
 */
export function createFlashlightGroup(): FlashlightRig {
  const group = new THREE.Group();
  group.name = 'FlashlightAssembly';

  const headPivot = new THREE.Group();
  group.add(headPivot);

  const knurlTex = createKnurlTexture();

  // Varied PBR materials (roughness delta >= 0.25 between metal barrel & rubber grip)
  const barrelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.32,
    metalness: 0.86,
  });

  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.18,
    metalness: 0.92,
  });

  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.88,
    metalness: 0.05,
    bumpMap: knurlTex,
    bumpScale: 0.012,
  });

  // 1. Machined Barrel Tail + Body (oriented along Z: -0.45 .. +0.18)
  const bodyGeo = new THREE.CylinderGeometry(0.115, 0.105, 0.56, 32);
  bodyGeo.rotateX(Math.PI / 2);
  const bodyMesh = new THREE.Mesh(bodyGeo, barrelMat);
  bodyMesh.position.z = -0.14;
  bodyMesh.castShadow = true;
  headPivot.add(bodyMesh);

  // 2. Knurled Tactile Rubber Grip Collar ("grasp zone")
  const gripGeo = new THREE.CylinderGeometry(0.123, 0.121, 0.34, 32);
  gripGeo.rotateX(Math.PI / 2);
  const gripMesh = new THREE.Mesh(gripGeo, gripMat);
  gripMesh.position.z = -0.14;
  gripMesh.castShadow = true;
  headPivot.add(gripMesh);

  // 3. Flared Head Bezel & Cooling Fins (Lathe rotated to +Z)
  const headProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.115, 0.14),
    new THREE.Vector2(0.14, 0.18),
    new THREE.Vector2(0.14, 0.22),
    new THREE.Vector2(0.17, 0.25),
    new THREE.Vector2(0.195, 0.38),
    new THREE.Vector2(0.195, 0.43),
    new THREE.Vector2(0.172, 0.43),
    new THREE.Vector2(0.155, 0.30),
  ];
  const headGeo = new THREE.LatheGeometry(headProfile, 36);
  headGeo.rotateX(Math.PI / 2);
  const headMesh = new THREE.Mesh(headGeo, bezelMat);
  headMesh.castShadow = true;
  headPivot.add(headMesh);

  // 4. Parabolic Interior Reflector Dish
  const reflGeo = new THREE.ConeGeometry(0.165, 0.16, 32, 1, true);
  reflGeo.rotateX(-Math.PI / 2);
  const reflMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.06,
    metalness: 0.98,
    side: THREE.DoubleSide,
  });
  const reflMesh = new THREE.Mesh(reflGeo, reflMat);
  reflMesh.position.z = 0.33;
  headPivot.add(reflMesh);

  // 5. Emissive LED Core
  const ledGeo = new THREE.SphereGeometry(0.055, 20, 16);
  const ledMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff8e7,
    emissive: new THREE.Color(0xffe9b8),
    emissiveIntensity: 3.2,
    roughness: 0.1,
  });
  const ledMesh = new THREE.Mesh(ledGeo, ledMaterial);
  ledMesh.position.z = 0.27;
  headPivot.add(ledMesh);

  // 6. Optical Glass Front Lens
  const lensGeo = new THREE.CircleGeometry(0.168, 32);
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.05,
    metalness: 0.0,
    transparent: true,
    opacity: 0.36,
    clearcoat: 1.0,
  });
  const lensMesh = new THREE.Mesh(lensGeo, lensMat);
  lensMesh.position.z = 0.422;
  headPivot.add(lensMesh);

  // 7. Tactile Power Button on Top
  const switchGeo = new THREE.CylinderGeometry(0.028, 0.032, 0.035, 16);
  const switchMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 0.9,
    roughness: 0.35,
  });
  const switchMesh = new THREE.Mesh(switchGeo, switchMat);
  switchMesh.position.set(0, 0.132, 0.08);
  headPivot.add(switchMesh);

  // 8. Interactive Grab Collar Halo (subtle highlight ring indicating students can grasp & move)
  const grabRingGeo = new THREE.TorusGeometry(0.165, 0.011, 12, 36);
  const grabRingMaterial = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0ea5e9),
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.5,
  });
  const grabRingMesh = new THREE.Mesh(grabRingGeo, grabRingMaterial);
  grabRingMesh.position.z = -0.14;
  headPivot.add(grabRingMesh);

  // 9. Vertical Elevation Plumb Stem & Height Grip Handle (always vertical in world space!)
  const stemGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.0, 12);
  const stemMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.4,
    metalness: 0.75,
    transparent: true,
    opacity: 0.65,
  });
  const elevationStem = new THREE.Mesh(stemGeo, stemMat);
  group.add(elevationStem);

  // Height adjust handle (large, clear vertical slider grip for mouse & tablet touch)
  const handleGeo = new THREE.OctahedronGeometry(0.145, 1);
  const elevationHandleMaterial = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xd97706),
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.55,
  });
  const elevationHandle = new THREE.Mesh(handleGeo, elevationHandleMaterial);
  elevationHandle.position.set(0, -0.34, 0);
  group.add(elevationHandle);

  // Subtle horizontal ring around elevation handle so it reads clearly as a touchable lift collar
  const handleRingGeo = new THREE.TorusGeometry(0.175, 0.014, 10, 32);
  handleRingGeo.rotateX(Math.PI / 2);
  const handleRingMesh = new THREE.Mesh(handleRingGeo, elevationHandleMaterial);
  elevationHandle.add(handleRingMesh);

  // Base puck resting on optical bench floor beneath flashlight
  const puckGeo = new THREE.CylinderGeometry(0.15, 0.17, 0.03, 24);
  const puckMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.5,
    metalness: 0.6,
  });
  const puckMesh = new THREE.Mesh(puckGeo, puckMat);
  puckMesh.name = 'FlashlightBasePuck';
  group.add(puckMesh);

  // Invisible simplified proxy hitboxes (Layer 1) sized generously for tablet finger touch
  const hitboxGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.25, 16);
  hitboxGeo.rotateX(Math.PI / 2);
  const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitboxMesh = new THREE.Mesh(hitboxGeo, hitboxMat);
  hitboxMesh.position.z = 0.02;
  hitboxMesh.layers.set(1);
  hitboxMesh.userData.dragRole = 'body';
  headPivot.add(hitboxMesh);

  const heightHitboxGeo = new THREE.SphereGeometry(0.46, 12, 12);
  const heightHitboxMesh = new THREE.Mesh(heightHitboxGeo, hitboxMat);
  heightHitboxMesh.position.set(0, -0.34, 0);
  heightHitboxMesh.layers.set(1);
  heightHitboxMesh.userData.dragRole = 'height';
  group.add(heightHitboxMesh);

  const setPowered = (on: boolean) => {
    ledMaterial.emissiveIntensity = on ? 3.2 : 0.05;
    ledMaterial.color.setHex(on ? 0xfff8e7 : 0x334155);
    switchMat.emissiveIntensity = on ? 0.95 : 0.1;
  };

  const setHovered = (mode: 'none' | 'body' | 'height') => {
    grabRingMaterial.emissiveIntensity = mode === 'body' ? 2.2 : 0.65;
    grabRingMesh.scale.setScalar(mode === 'body' ? 1.08 : 1.0);
    elevationHandleMaterial.emissiveIntensity = mode === 'height' ? 2.0 : 0.45;
    elevationHandle.scale.setScalar(mode === 'height' ? 1.18 : 1.0);
  };

  const setDragging = (mode: 'none' | 'body' | 'height') => {
    if (mode === 'body') {
      grabRingMaterial.emissive.setHex(0x38bdf8);
      grabRingMaterial.emissiveIntensity = 2.8;
    } else if (mode === 'height') {
      elevationHandleMaterial.emissive.setHex(0xfbbf24);
      elevationHandleMaterial.emissiveIntensity = 2.6;
    } else {
      grabRingMaterial.emissive.setHex(0x0ea5e9);
      grabRingMaterial.emissiveIntensity = 0.65;
      elevationHandleMaterial.emissive.setHex(0xd97706);
      elevationHandleMaterial.emissiveIntensity = 0.45;
    }
  };

  return {
    group,
    headPivot,
    bodyMesh,
    gripMesh,
    lensMesh,
    ledMesh,
    switchMesh,
    grabRingMesh,
    elevationStem,
    elevationHandle,
    hitboxMesh,
    heightHitboxMesh,
    ledMaterial,
    grabRingMaterial,
    elevationHandleMaterial,
    setPowered,
    setHovered,
    setDragging,
  };
}

/**
 * Builds the calibrated Optical Bench table and toggleable Projection Screen.
 */
export function createBenchAndScreen(
  benchMaterial: THREE.MeshStandardMaterial,
  screenMaterial: THREE.MeshStandardMaterial
) {
  const envGroup = new THREE.Group();

  // 1. Optical Bench Top Surface (y = 0)
  const benchTopGeo = new THREE.BoxGeometry(BENCH_HALF_W * 2, 0.24, BENCH_HALF_D * 2);
  const benchTop = new THREE.Mesh(benchTopGeo, benchMaterial);
  benchTop.position.y = -0.12;
  benchTop.receiveShadow = true;
  envGroup.add(benchTop);

  // 2. Anodized Aluminum Edge Frame Rails
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.35,
    metalness: 0.85,
  });
  const frontRailGeo = new THREE.BoxGeometry(BENCH_HALF_W * 2 + 0.16, 0.28, 0.09);
  const frontRail = new THREE.Mesh(frontRailGeo, railMat);
  frontRail.position.set(0, -0.13, BENCH_HALF_D + 0.04);
  envGroup.add(frontRail);

  const backRail = new THREE.Mesh(frontRailGeo, railMat);
  backRail.position.set(0, -0.13, -BENCH_HALF_D - 0.04);
  envGroup.add(backRail);

  const sideRailGeo = new THREE.BoxGeometry(0.09, 0.28, BENCH_HALF_D * 2 + 0.16);
  const leftRail = new THREE.Mesh(sideRailGeo, railMat);
  leftRail.position.set(-BENCH_HALF_W - 0.04, -0.13, 0);
  envGroup.add(leftRail);

  const rightRail = new THREE.Mesh(sideRailGeo, railMat);
  rightRail.position.set(BENCH_HALF_W + 0.04, -0.13, 0);
  envGroup.add(rightRail);

  // 3. Projection Screen Assembly at z = SCREEN_Z
  const screenGroup = new THREE.Group();
  screenGroup.position.set(0, 0, SCREEN_Z);

  const screenGeo = new THREE.PlaneGeometry(10.2, 3.6);
  const screenMesh = new THREE.Mesh(screenGeo, screenMaterial);
  screenMesh.position.set(0, 1.82, 0.03);
  screenMesh.receiveShadow = true;
  screenGroup.add(screenMesh);

  // Screen backing board & brushed aluminum perimeter frame
  const screenBackGeo = new THREE.BoxGeometry(10.36, 3.74, 0.08);
  const screenBackMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.5,
    metalness: 0.7,
  });
  const screenBack = new THREE.Mesh(screenBackGeo, screenBackMat);
  screenBack.position.set(0, 1.82, -0.02);
  screenGroup.add(screenBack);

  // Screen support feet
  const footGeo = new THREE.BoxGeometry(0.26, 0.12, 0.72);
  for (const fx of [-4.6, 4.6]) {
    const foot = new THREE.Mesh(footGeo, railMat);
    foot.position.set(fx, 0.06, 0.05);
    screenGroup.add(foot);
  }

  envGroup.add(screenGroup);

  return {
    envGroup,
    benchTop,
    screenGroup,
    screenMesh,
  };
}
