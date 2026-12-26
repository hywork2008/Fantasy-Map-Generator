import * as THREE from "three";
import { loadForestPieces } from "@/city3d/three/forestAssets";
import { shoreRibbon } from "@/city3d/three/shoreRibbon";
import { shoreRocks } from "@/city3d/three/shoreRocks";
import type { SceneContext } from "./sceneContext";

/**
 * What the rivers' shores add to the ground's paint (docs/plan/ce-meshless-river-shores.md §4): on level ground a bank
 * that runs down to the water, and everywhere small rocks. A file, which cannot hold the paint, goes without.
 */
export function addShores(ctx: SceneContext): void {
  const { data, datum, unpainted, onRelief, onPartsLoaded, layer } = ctx,
    shores = data.shores;
  if (!shores || unpainted) return;
  layer("river-shores", [shores, data.terrain ? data.revision : 0], () => {
    const holder = new THREE.Group(),
      release: { dispose(): void }[] = [],
      ribbon = shoreRibbon(shores, onRelief?.heightAt),
      rocks = shoreRocks(shores);
    let disposed = false,
      started = false;
    holder.name = "ce-river-shores";
    holder.position.set(-data.center[0], -datum, data.center[1]);
    holder.userData = { kind: "river-shores" };
    const keep = <T extends { dispose(): void }>(owned: T): T => {
      release.push(owned);
      return owned;
    };
    /** Not picked: the land and the river it lies between are. */
    const lay = (mesh: THREE.Mesh) => {
      mesh.raycast = () => {};
      mesh.receiveShadow = true;
      mesh.userData.castsNoShadow = true;
      holder.add(mesh);
      return mesh;
    };
    // Plain until the paint is there, which only the node renderers can load.
    const bank =
      ribbon && lay(new THREE.Mesh(keep(ribbon), keep(new THREE.MeshStandardMaterial({ color: "#b3a78f", side: 2 }))));
    const layRocks = (shapes: Record<"rock0" | "rock1" | "rock2", THREE.BufferGeometry>, material: THREE.Material) => {
      const place = new THREE.Object3D(),
        tint = new THREE.Color();
      for (const piece of [0, 1, 2] as const) {
        const own = rocks.filter(rock => rock.piece === piece);
        if (!own.length) continue;
        // The mesh owns its instances only; the shape belongs to the shared models.
        const mesh = keep(new THREE.InstancedMesh(shapes[`rock${piece}`], material, own.length));
        own.forEach((rock, i) => {
          // On level ground, down the ribbon's slope in the water.
          const ground = onRelief ? onRelief.heightAt([rock.x, rock.y]) : Math.min(0, rock.inland) * 0.6;
          place.position.set(rock.x, ground - rock.size * 0.12, -rock.y);
          place.rotation.set(0, rock.turn, 0);
          place.scale.set(rock.size, rock.size * rock.flat, rock.size);
          place.updateMatrix();
          mesh.setMatrixAt(i, place.matrix);
          mesh.setColorAt(i, tint.setRGB(rock.shade, rock.shade * 0.98, rock.shade * 0.94));
        });
        mesh.name = `ce-shore-rocks-${piece}`;
        lay(mesh);
      }
    };
    // The view's renderer is known once it asks for its first frame.
    const start = () => {
      const pieces = loadForestPieces();
      if (!pieces) return;
      started = true;
      Promise.all([import("@/city3d/three/shoreMaterials"), pieces]).then(
        ([materials, shapes]) => {
          if (disposed) return;
          if (bank) bank.material = keep(materials.shoreRibbonMaterial(shores.style));
          layRocks(shapes, keep(materials.shoreRockMaterial()));
          onPartsLoaded?.();
        },
        error => {
          if (!disposed) console.warn("The river shores' stones could not be loaded; they stay plain.", error);
        }
      );
    };
    return {
      object: holder,
      cameraUpdate: () => {
        if (!started) start();
        return { changed: false, pending: false };
      },
      dispose: () => {
        disposed = true;
        for (const owned of release) owned.dispose();
      }
    };
  });
}
