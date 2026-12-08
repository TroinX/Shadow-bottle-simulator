import * as THREE from 'three';

export interface CausticUniforms {
  uLightPos: { value: THREE.Vector3 };
  uLightDir: { value: THREE.Vector3 };
  uBeamAngle: { value: number };
  uFlashlightOn: { value: number };
  uBottleRadius: { value: number };
  uBottleCylHeight: { value: number };
  uBottleTotalHeight: { value: number };
  uWaterLevel: { value: number };
  uRefractiveIndex: { value: number };
  uBottleStyle: { value: number }; // 0 = clear, 1 = frosted, 2 = opaque
}

/**
 * Extends MeshStandardMaterial via onBeforeCompile to compute physically-based
 * flashlight beam illumination, bottle silhouette shadow (differentiating water vs air vs cap),
 * and analytical 28-ray Snell's Law cylindrical lens caustics with subtle chromatic dispersion.
 */
export function createOpticalReceiverMaterial(
  baseParams: THREE.MeshStandardMaterialParameters,
  sharedUniforms: CausticUniforms
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial(baseParams);

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLightPos = sharedUniforms.uLightPos;
    shader.uniforms.uLightDir = sharedUniforms.uLightDir;
    shader.uniforms.uBeamAngle = sharedUniforms.uBeamAngle;
    shader.uniforms.uFlashlightOn = sharedUniforms.uFlashlightOn;
    shader.uniforms.uBottleRadius = sharedUniforms.uBottleRadius;
    shader.uniforms.uBottleCylHeight = sharedUniforms.uBottleCylHeight;
    shader.uniforms.uBottleTotalHeight = sharedUniforms.uBottleTotalHeight;
    shader.uniforms.uWaterLevel = sharedUniforms.uWaterLevel;
    shader.uniforms.uRefractiveIndex = sharedUniforms.uRefractiveIndex;
    shader.uniforms.uBottleStyle = sharedUniforms.uBottleStyle;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vOpticsWorldPos;
        varying vec3 vOpticsWorldNormal;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vOpticsWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vOpticsWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vOpticsWorldPos;
        varying vec3 vOpticsWorldNormal;

        uniform vec3 uLightPos;
        uniform vec3 uLightDir;
        uniform float uBeamAngle;
        uniform float uFlashlightOn;
        uniform float uBottleRadius;
        uniform float uBottleCylHeight;
        uniform float uBottleTotalHeight;
        uniform float uWaterLevel;
        uniform float uRefractiveIndex;
        uniform float uBottleStyle;

        float bottleProfileRadius(float y) {
          if (y < uBottleCylHeight) {
            return uBottleRadius;
          } else if (y < 2.06) {
            float t = clamp((y - uBottleCylHeight) / (2.06 - uBottleCylHeight), 0.0, 1.0);
            float s = t * t * (3.0 - 2.0 * t);
            return mix(uBottleRadius, 0.145, s);
          } else {
            return 0.165;
          }
        }

        // Compute cylindrical Snell's-law caustic intensity for a single refractive index n
        float traceCylCaustic(vec2 pLocal, float dL, float R, float n, float sigmaBase) {
          if (n <= 1.015) return 0.0;
          float etaIn = 1.0 / n;
          float etaOut = n;
          float energy = 0.0;

          const int SAMPLES = 28;
          for (int i = 0; i < SAMPLES; i++) {
            float u = (float(i) / float(SAMPLES - 1)) * 2.0 - 1.0;
            float b = u * R * 0.94;
            float xIn = sqrt(max(0.0, R * R - b * b));
            vec2 pIn = vec2(xIn, b);

            vec2 dIn = normalize(pIn - vec2(dL, 0.0));
            vec2 nIn = normalize(pIn);
            float c1 = clamp(-dot(dIn, nIn), 0.0, 1.0);
            float k1 = 1.0 - etaIn * etaIn * (1.0 - c1 * c1);
            if (k1 <= 0.0) continue;

            vec2 dMid = normalize(etaIn * dIn + (etaIn * c1 - sqrt(k1)) * nIn);
            float tChord = -2.0 * dot(pIn, dMid);
            if (tChord <= 0.001) continue;

            vec2 pOut = pIn + dMid * tChord;
            vec2 nOut = -normalize(pOut);
            float c2 = clamp(-dot(dMid, nOut), 0.0, 1.0);
            float k2 = 1.0 - etaOut * etaOut * (1.0 - c2 * c2);
            if (k2 <= 0.0) continue;

            vec2 dOut = normalize(etaOut * dMid + (etaOut * c2 - sqrt(k2)) * nOut);
            vec2 rel = pLocal - pOut;
            float along = dot(rel, dOut);
            if (along > 0.0) {
              float perp = abs(rel.x * dOut.y - rel.y * dOut.x);
              float sigma = sigmaBase + 0.017 * along;
              float fresnel = pow(c1, 0.25) * pow(c2, 0.25);
              energy += exp(-(perp * perp) / (2.0 * sigma * sigma)) * (fresnel / sigma);
            }
          }
          return energy / float(SAMPLES);
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        if (uFlashlightOn > 0.5) {
          vec3 toFrag = vOpticsWorldPos - uLightPos;
          float fragDist = length(toFrag);
          vec3 rayDir = toFrag / max(fragDist, 0.0001);

          // Flashlight beam cone falloff (bolder, crisper spotlight edge)
          float cosTheta = dot(rayDir, normalize(uLightDir));
          float cosOuter = cos(uBeamAngle);
          float cosInner = cos(uBeamAngle * 0.78);
          float coneFactor = smoothstep(cosOuter, cosInner, cosTheta);
          float coreHotspot = smoothstep(cos(uBeamAngle * 0.75), cos(uBeamAngle * 0.25), cosTheta);

          vec3 wNorm = normalize(vOpticsWorldNormal);
          float nDotL = max(dot(wNorm, -rayDir), 0.0);
          float distAtten = 1.0 / (1.0 + 0.018 * fragDist * fragDist);

          // Compute bottle shadow & caustic only behind bottle relative to flashlight
          vec2 lcVec = -uLightPos.xz;
          float lcLen = length(lcVec);
          vec2 lcDir = lcVec / max(lcLen, 0.0001);
          float lpAlong = dot(toFrag.xz, lcDir);

          float shadowDarkness = 0.0;
          vec3 causticRGB = vec3(0.0);

          if (lpAlong > lcLen * 0.92) {
            float lpLenSq = max(dot(toFrag.xz, toFrag.xz), 1e-6);
            float tClosest = clamp(dot(-uLightPos.xz, toFrag.xz) / lpLenSq, 0.0, 1.0);
            vec2 closestXZ = uLightPos.xz + toFrag.xz * tClosest;
            float distXZ = length(closestXZ);
            float yAtBottle = uLightPos.y + toFrag.y * tClosest;

            float waterH = uWaterLevel * uBottleCylHeight;
            float rAtY = bottleProfileRadius(clamp(yAtBottle, 0.0, uBottleTotalHeight));

            if (yAtBottle >= -0.04 && yAtBottle <= uBottleTotalHeight + 0.06 && distXZ < rAtY + 0.14) {
              float horizMask = 1.0 - smoothstep(rAtY - 0.022, rAtY + 0.026, distXZ);
              float vertMask = (1.0 - smoothstep(uBottleTotalHeight - 0.025, uBottleTotalHeight + 0.025, yAtBottle))
                             * smoothstep(-0.025, 0.025, yAtBottle);
              float silhouette = horizMask * vertMask;

              if (uBottleStyle > 1.5) {
                shadowDarkness = silhouette * 0.98;
              } else {
                float capMask = smoothstep(2.00, 2.08, yAtBottle);
                float waterMask = (1.0 - smoothstep(waterH - 0.035, waterH + 0.035, yAtBottle)) * step(0.02, uWaterLevel);
                float rimFactor = smoothstep(rAtY * 0.40, rAtY * 0.95, distXZ);

                float airShadow = mix(0.24, 0.80, rimFactor);
                float waterShadow = mix(0.92, 0.98, rimFactor);
                if (uBottleStyle > 0.5) {
                  airShadow = mix(0.52, 0.84, rimFactor);
                  waterShadow = mix(0.84, 0.95, rimFactor);
                }

                float bodyShadow = mix(airShadow, waterShadow, waterMask);
                float finalWeight = mix(bodyShadow, 0.98, capMask);
                shadowDarkness = silhouette * finalWeight;
              }
            }

            // Refracted cylindrical lens caustic inside water fill zone
            if (uBottleStyle < 1.5 && uWaterLevel > 0.02 && uRefractiveIndex > 1.02 && distXZ < uBottleRadius * 1.45) {
              float waterMask = (1.0 - smoothstep(waterH - 0.035, waterH + 0.035, yAtBottle))
                              * smoothstep(0.01, 0.06, yAtBottle);

              if (waterMask > 0.001) {
                vec2 toLightXZ = normalize(uLightPos.xz);
                vec2 perpXZ = vec2(-toLightXZ.y, toLightXZ.x);
                vec2 pLocal = vec2(dot(vOpticsWorldPos.xz, toLightXZ), dot(vOpticsWorldPos.xz, perpXZ));

                float sigmaBase = uBottleStyle > 0.5 ? 0.085 : 0.022;
                float cR = traceCylCaustic(pLocal, lcLen, uBottleRadius, max(1.01, uRefractiveIndex - 0.014), sigmaBase);
                float cG = traceCylCaustic(pLocal, lcLen, uBottleRadius, uRefractiveIndex, sigmaBase);
                float cB = traceCylCaustic(pLocal, lcLen, uBottleRadius, uRefractiveIndex + 0.014, sigmaBase);

                float causticScale = (uBottleStyle > 0.5 ? 0.095 : 0.18) * waterMask * coneFactor * distAtten * nDotL;
                causticRGB = vec3(cR, cG, cB) * causticScale;
                causticRGB *= vec3(0.96, 1.0, 1.06);
              }
            }
          }

          // Suppress flashlight direct illumination inside bottle shadow, preserving cool room ambient
          float shadowTransmission = 1.0 - shadowDarkness * coneFactor * 0.96;
          reflectedLight.directDiffuse *= shadowTransmission;
          reflectedLight.directSpecular *= shadowTransmission;

          // Bold analytical beam fill + high-contrast refracted caustic light
          vec3 beamTint = vec3(1.05, 1.0, 0.92);
          float analyticalBeam = (coneFactor * 3.4 + coreHotspot * 1.2) * nDotL * distAtten;
          reflectedLight.directDiffuse += diffuseColor.rgb * beamTint * analyticalBeam * (1.0 - shadowDarkness);
          reflectedLight.directDiffuse += diffuseColor.rgb * causticRGB * 6.4;
        }`
      );
  };

  material.customProgramCacheKey = () => 'optical-caustic-receiver-v1';
  return material;
}
