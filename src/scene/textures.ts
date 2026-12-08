import * as THREE from 'three';

/**
 * Generates a high-resolution calibrated optical bench grid texture (SRGBColorSpace).
 * Centered at bottle origin (0, 0) covering 124 cm x 88 cm.
 */
export function createOpticalBenchTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 2048;
  const height = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Matte neutral laboratory slate-stone surface (reflects bold flashlight pool while shadows stay deep dark)
  const bgGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    40,
    width * 0.5,
    height * 0.5,
    width * 0.65
  );
  bgGrad.addColorStop(0, '#647387');
  bgGrad.addColorStop(0.6, '#536073');
  bgGrad.addColorStop(1, '#3f4a5a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle matte grain
  ctx.fillStyle = 'rgba(255,255,255,0.015)';
  for (let i = 0; i < 4500; i++) {
    const gx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const gy = (Math.sin(i * 78.233) * 43758.5453) % 1;
    ctx.fillRect(Math.abs(gx) * width, Math.abs(gy) * height, 2, 2);
  }

  // World scale mapping: bench is 12.4 units wide (-6.2..6.2) x 8.8 units deep (-4.4..4.4)
  // 1 unit = 10 cm => 124 cm x 88 cm
  const pxPerUnit = width / 12.4;
  const pxPerCm = pxPerUnit / 10;
  const cx = width * 0.5;
  const cy = height * 0.5;

  // Minor 2 cm grid
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 1;
  const step2cm = pxPerCm * 2;
  ctx.beginPath();
  for (let x = cx % step2cm; x < width; x += step2cm) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = cy % step2cm; y < height; y += step2cm) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Major 10 cm (1 unit) grid
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.lineWidth = 1.5;
  const step10cm = pxPerCm * 10;
  ctx.beginPath();
  for (let x = cx % step10cm; x < width; x += step10cm) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = cy % step10cm; y < height; y += step10cm) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Optical axis crosshairs through bottle center (0, 0)
  ctx.strokeStyle = 'rgba(14, 165, 233, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(width, cy);
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, height);
  ctx.stroke();

  // Concentric polar measurement rings every 10 cm around bottle
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let cm = 10; cm <= 40; cm += 10) {
    const r = cm * pxPerCm;
    ctx.strokeStyle = cm === 10 ? 'rgba(14, 165, 233, 0.48)' : 'rgba(15, 23, 42, 0.30)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash(cm === 10 ? [] : [8, 8]);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillText(`${cm} cm`, cx + r - 28, cy - 14);
  }

  // Bottle placement target ring (R = 4.0 cm)
  const bottleR = 4.0 * pxPerCm;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, bottleR + 3, 0, Math.PI * 2);
  ctx.stroke();

  // Perimeter ruler ticks along front and side edges
  ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
  ctx.font = '600 16px "JetBrains Mono", monospace';
  for (let cm = -50; cm <= 50; cm += 10) {
    if (cm === 0) continue;
    const x = cx + cm * pxPerCm;
    ctx.fillRect(x - 1, height - 28, 2, 18);
    ctx.fillText(`${Math.abs(cm)}`, x, height - 42);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a calibrated matte white/slate projection screen texture with cm elevation lines.
 */
export function createProjectionScreenTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 1600;
  const height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Smooth matte off-white projection surface so dark shadows & bright caustics read vividly
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, width, height);

  // Screen physical dimensions: 10.2 units wide (102 cm) x 3.6 units tall (36 cm)
  const pxPerCmX = width / 102;
  const pxPerCmY = height / 36;
  const cx = width * 0.5;

  // Fine 2 cm grid
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let cm = -50; cm <= 50; cm += 2) {
    const x = cx + cm * pxPerCmX;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let cm = 0; cm <= 36; cm += 2) {
    const y = height - cm * pxPerCmY;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Major 10 cm lines
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let cm = -50; cm <= 50; cm += 10) {
    const x = cx + cm * pxPerCmX;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let cm = 10; cm <= 30; cm += 10) {
    const y = height - cm * pxPerCmY;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Center vertical optical line
  ctx.strokeStyle = 'rgba(2, 132, 199, 0.32)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, height);
  ctx.stroke();

  // Height scale labels on left & right margins
  ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let cm = 10; cm <= 30; cm += 10) {
    const y = height - cm * pxPerCmY;
    ctx.fillText(`${cm} cm`, 18, y - 12);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a subtle radial contact shadow disc texture for grounding props on the bench.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates subtle brushed / knurled bump texture for the machined flashlight body.
 */
export function createKnurlTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#b4b4b4';
  ctx.lineWidth = 2;
  const step = 16;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, size);
    ctx.lineTo(i + size, 0);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 3);
  texture.needsUpdate = true;
  return texture;
}
