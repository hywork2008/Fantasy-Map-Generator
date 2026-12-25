import * as THREE from "three";

/** A text sprite with the size that decides from how far it is read. */
export type LabelSprite = THREE.Sprite & { size: number };

export function createTextLabel({
  text,
  font,
  size,
  color,
  quality,
  anisotropy
}: {
  text: string;
  font: string;
  size: number;
  color: string;
  quality: number;
  anisotropy: number;
}): LabelSprite {
  // CanvasTexture keeps a reference to its source canvas. Reusing one canvas for every label
  // means a later `fillText` overwrites every existing sprite after the next GPU upload.
  // Allocate one small canvas per sprite so a label keeps its own city/state text forever.
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the 3D label canvas");

  // WebGPU adapters commonly cap 2D textures at 8192px; long state names at high quality
  // (font px = size * quality) can exceed that and invalidate the entire render pass.
  const MAX_LABEL_TEXTURE_EDGE = 2048;
  let effectiveQuality = Math.max(1, quality);
  let fontPx = size * effectiveQuality;
  context.font = `${fontPx}px ${font}`;
  let textWidth = Math.max(1, Math.ceil(context.measureText(text).width));
  let textHeight = Math.max(1, Math.ceil(fontPx * 1.25));
  if (textWidth > MAX_LABEL_TEXTURE_EDGE || textHeight > MAX_LABEL_TEXTURE_EDGE) {
    const scale = Math.min(MAX_LABEL_TEXTURE_EDGE / textWidth, MAX_LABEL_TEXTURE_EDGE / textHeight, 1);
    effectiveQuality = Math.max(1, Math.floor(effectiveQuality * scale));
    fontPx = size * effectiveQuality;
    context.font = `${fontPx}px ${font}`;
    textWidth = Math.max(1, Math.ceil(context.measureText(text).width));
    textHeight = Math.max(1, Math.ceil(fontPx * 1.25));
  }

  canvas.width = Math.min(MAX_LABEL_TEXTURE_EDGE, textWidth);
  canvas.height = Math.min(MAX_LABEL_TEXTURE_EDGE, textHeight);
  // Setting canvas dimensions resets its 2D context state, including the font.
  context.font = `${fontPx}px ${font}`;
  context.fillStyle = color;
  context.fillText(text, 0, fontPx);

  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = anisotropy;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map }));
  sprite.scale.set(canvas.width / effectiveQuality, canvas.height / effectiveQuality, 1);
  sprite.renderOrder = 1;
  return Object.assign(sprite, { size });
}
