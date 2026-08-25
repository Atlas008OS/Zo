import * as THREE from 'three';

const DPR = 2;

/** Textura de canvas. Se usa para rótulos, placas de sala y pantallas. */
export function textTexture(draw, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w * DPR;
  canvas.height = h * DPR;
  const ctx = canvas.getContext('2d');
  ctx.scale(DPR, DPR);
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const sprite = (tex, ancho, w, h) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthTest: false, depthWrite: false,
  }));
  s.scale.set(ancho, (ancho * h) / w, 1);
  s.userData.texture = tex;
  s.renderOrder = 10;
  return s;
};

/**
 * Placa de sala: rectángulo oscuro, punto de color, nombre y contador.
 * Es el elemento que más identifica visualmente a la referencia.
 */
export function roomPlaque(nombre, { color = '#4dd8e8', contador = null, ancho = 6.4 } = {}) {
  const W = 340;
  const H = 92;
  const tex = textTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(12,10,9,.92)';
    roundRect(ctx, 4, 14, w - 8, 44, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(24, 36, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.textBaseline = 'middle';
    ctx.font = '600 21px ui-sans-serif, Segoe UI, sans-serif';
    ctx.fillStyle = '#f2efe8';
    ctx.fillText(nombre, 40, 37);

    if (contador != null) {
      ctx.font = '600 16px ui-sans-serif, sans-serif';
      ctx.fillStyle = 'rgba(242,239,232,.5)';
      ctx.textAlign = 'right';
      ctx.fillText(`✦ ${contador}`, w - 18, 37);
      ctx.textAlign = 'left';
    }
  }, W, H);
  return sprite(tex, ancho, W, H);
}

/** Etiqueta de un agente, flotando sobre su cabeza. */
export function nameTag(nombre, { color = '#4dd8e8', ancho = 4.6 } = {}) {
  const W = 300;
  const H = 62;
  const tex = textTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const texto = nombre;
    ctx.font = '600 19px ui-sans-serif, Segoe UI, sans-serif';
    const ancho_texto = ctx.measureText(texto).width;
    const cajaW = Math.min(w - 8, ancho_texto + 52);
    const x = (w - cajaW) / 2;
    ctx.fillStyle = 'rgba(10,9,8,.9)';
    roundRect(ctx, x, 14, cajaW, 34, 17);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.16)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + 18, 31, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f2efe8';
    ctx.fillText(texto, x + 32, 32);
  }, W, H);
  return sprite(tex, ancho, W, H);
}

/** Rótulo suelto sin caja (para EL NÚCLEO, ENTRADA, etc.). */
export function plainLabel(texto, { color = '#f2efe8', ancho = 5, font = '600 26px ui-sans-serif, sans-serif', sub = null } = {}) {
  const W = 360;
  const H = sub ? 90 : 56;
  const tex = textTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(texto, w / 2, sub ? 26 : 28);
    if (sub) {
      ctx.font = '400 17px ui-monospace, Consolas, monospace';
      ctx.fillStyle = 'rgba(242,239,232,.45)';
      ctx.fillText(sub, w / 2, 56);
    }
  }, W, H);
  return sprite(tex, ancho, W, H);
}

/** Pantalla de monitor: líneas de «código» del color del rol. */
export function screenTexture(color, seed = 0) {
  return textTexture((ctx, w, h) => {
    ctx.fillStyle = '#0b0e12';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = color;
    let y = 10;
    let n = Math.floor(seed) || 7;
    while (y < h - 8) {
      n = (n * 1103515245 + 12345) & 0x7fffffff;
      const indent = (n % 3) * 10;
      const len = 24 + ((n >> 8) % (w - 46 - indent));
      ctx.globalAlpha = 0.28 + ((n >> 16) % 60) / 130;
      ctx.fillRect(8 + indent, y, len, 4);
      y += 9;
    }
    ctx.globalAlpha = 1;
  }, 200, 128);
}

/** El documento que viaja en un handoff. */
export function handoffTexture({ task = 'tarea', commit = null, priority = 50 } = {}) {
  return textTexture((ctx, w, h) => {
    ctx.fillStyle = '#f6f2e8';
    roundRect(ctx, 0, 0, w, h, 7); ctx.fill();
    ctx.fillStyle = priority === 0 ? '#e0715e' : '#4dd8e8';
    ctx.fillRect(0, 0, w, 12);
    ctx.fillStyle = '#2a2723';
    ctx.font = '600 16px ui-sans-serif, sans-serif';
    ctx.fillText(String(task).slice(0, 18), 11, 38);
    ctx.fillStyle = '#8b857a';
    ctx.font = '400 12px ui-monospace, monospace';
    ctx.fillText(commit || 'git_handoff', 11, 58);
    ctx.fillStyle = '#cdc7ba';
    for (let i = 0; i < 5; i++) ctx.fillRect(11, 74 + i * 10, w - 22 - (i % 3) * 24, 3.5);
  }, 168, 216);
}

/** Halo radial. Un SpriteMaterial sin mapa dibujaría un cuadrado sólido. */
let cacheHalo = null;
export function glowTexture() {
  if (cacheHalo) return cacheHalo;
  cacheHalo = textTexture((ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.2, 'rgba(255,255,255,.5)');
    g.addColorStop(0.55, 'rgba(255,255,255,.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }, 128, 128);
  return cacheHalo;
}
