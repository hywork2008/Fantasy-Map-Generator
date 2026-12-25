import type * as THREE from "three";
import {
  atan,
  clamp,
  dot,
  Fn,
  float,
  floor,
  fract,
  If,
  materialColor,
  materialReference,
  mix,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3
} from "three/tsl";
import type { MeshLambertNodeMaterial } from "three/webgpu";

// biome-ignore lint/suspicious/noExplicitAny: TSL node types are not exported from three/tsl; this is a pure GLSL-to-TSL port always called with the same shapes GLSL used.
type TslNode = any;

const waterHash = Fn(([p]: [TslNode]) => {
  const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar();
  p3.addAssign(dot(p3, p3.yzx.add(33.33)));
  return fract(p3.x.add(p3.y).mul(p3.z));
});

const waterNoise = Fn(([pIn]: [TslNode]) => {
  const p = vec2(pIn).toVar();
  const i = floor(p).toVar();
  const f = fract(p).toVar();
  const u = f
    .mul(f)
    .mul(float(3.0).sub(f.mul(2.0)))
    .toVar();
  const a = waterHash(i);
  const b = waterHash(i.add(vec2(1.0, 0.0)));
  const c = waterHash(i.add(vec2(0.0, 1.0)));
  const d = waterHash(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

/** Moving water on the satellite texture: its ground colours, animated on the GPU by one shared clock. */
export class WaterAnimation {
  private frame: number | null = null;
  private readonly time = uniform(0);

  constructor(private readonly render: () => void) {}

  // onBeforeCompile-style GLSL patching (the classic-pipeline approach this replaced) has no
  // equivalent in the WebGPURenderer node-material pipeline, so this builds an equivalent
  // colorNode graph instead. materialColor / materialReference("map", "texture") are the TSL
  // accessors for "material.color * material.map" and "material.map" respectively — both resolve
  // `mat.map` dynamically on every frame, so later `mat.map = newTexture` reassignments (see
  // TerrainTexture) are picked up automatically without rebuilding this colorNode.
  apply(mat: MeshLambertNodeMaterial, flowTexture: THREE.Texture): void {
    const mapAlpha = (materialReference("map", "texture", mat) as TslNode).a;
    const uFlowTex = texture(flowTexture);
    const uTime = this.time;

    mat.colorNode = Fn(() => {
      const vMapUv = uv().toVar();
      const diffuseA = mapAlpha.toVar();
      const color = materialColor.toVar();

      const waterMask = float(1.0)
        .sub(smoothstep(0.3, 0.38, diffuseA))
        .toVar();
      If(waterMask.greaterThan(0.001), () => {
        const wp = vMapUv.mul(vec2(140.0, 100.0));
        const n1 = waterNoise(wp.add(vec2(uTime.mul(0.6), uTime.mul(0.25)))).toVar();
        const n2 = waterNoise(wp.mul(2.3).sub(vec2(uTime.mul(0.45), uTime.mul(-0.7))));
        const waves = n1.mul(0.65).add(n2.mul(0.35));
        const crest = pow(waves, 4.0);
        const swell = sin(dot(vMapUv, vec2(36.0, 28.0)).add(uTime.mul(0.6))).mul(0.025);
        color.mulAssign(float(1.0).add(waterMask.mul(waves.sub(0.5).mul(0.12).add(swell))));
        color.addAssign(vec3(0.04, 0.09, 0.09).mul(waterMask).mul(crest));
        const shoreGlow = smoothstep(0.02, 0.3, diffuseA).mul(waterMask);
        const surf = shoreGlow.mul(
          float(0.5).add(
            float(0.5).mul(
              sin(
                uTime
                  .mul(1.5)
                  .add(n1.sub(0.5).mul(9.0))
                  .add(dot(vMapUv, vec2(420.0, 380.0)))
              )
            )
          )
        );
        color.addAssign(vec3(0.9, 1.0, 1.0).mul(surf).mul(0.08));
      });

      const lakeBand = smoothstep(0.64, 0.69, diffuseA)
        .mul(float(1.0).sub(smoothstep(0.71, 0.78, diffuseA)))
        .toVar();
      If(lakeBand.greaterThan(0.001), () => {
        const lp = vMapUv.mul(vec2(160.0, 115.0));
        const l1 = waterNoise(lp.add(vec2(uTime.mul(0.18), uTime.mul(0.12))));
        const l2 = waterNoise(lp.mul(2.1).sub(vec2(uTime.mul(0.14), uTime.mul(-0.21))));
        color.mulAssign(float(1.0).add(lakeBand.mul(l1.mul(0.6).add(l2.mul(0.4)).sub(0.5)).mul(0.05)));
      });

      const riverBand = smoothstep(0.36, 0.42, diffuseA)
        .mul(float(1.0).sub(smoothstep(0.5, 0.58, diffuseA)))
        .toVar();
      If(riverBand.greaterThan(0.001), () => {
        const flow = uFlowTex.sample(vMapUv).toVar();
        If(flow.b.greaterThan(0.1), () => {
          const steep = clamp(flow.b.mul(1.186).sub(0.186), 0.0, 1.0).toVar();
          const flowPhase = atan(flow.r.sub(0.5), flow.g.sub(0.5)).toVar();
          const speedMul = float(1.0).add(steep.mul(2.0)).toVar();
          const texNoise = waterNoise(vMapUv.mul(vec2(380.0, 280.0))).toVar();
          const fineNoise = waterNoise(vMapUv.mul(vec2(880.0, 640.0)));
          const flowWave = sin(flowPhase.sub(uTime.mul(2.2).mul(speedMul)).add(texNoise.mul(2.5)))
            .mul(0.6)
            .add(sin(flowPhase.mul(2.0).sub(uTime.mul(3.4).mul(speedMul)).add(1.7).add(texNoise.mul(3.5))).mul(0.4));
          color.mulAssign(
            float(1.0).add(
              riverBand
                .mul(flowWave)
                .mul(float(0.5).add(texNoise))
                .mul(mix(0.05, 0.11, steep))
            )
          );

          const fineRipple = sin(flowPhase.mul(30.0).sub(uTime.mul(24.0).mul(speedMul)).add(fineNoise.mul(4.0)));
          const aeration = pow(steep, 3.0)
            .mul(smoothstep(0.2, 0.8, fineRipple))
            .mul(fineNoise);
          color.assign(mix(color, vec3(1.0), riverBand.mul(aeration).mul(0.85)));
        });
      });

      // the original GLSL patch always forced diffuseColor.a = 1.0 here (the map alpha channel is
      // only ever used above as an internal water/lake/river band classifier, never as output
      // transparency); colorNode returning a vec3 keeps that behavior — NodeMaterial promotes it to
      // vec4 with alpha 1 automatically.
      return color;
    })();
  }

  start(): void {
    if (this.frame) return;
    const tick = (time: number) => {
      this.frame = requestAnimationFrame(tick);
      this.time.value = time / 1000;
      this.render();
    };
    this.frame = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}
