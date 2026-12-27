import type { ManifoldToplevel } from "manifold-3d";

let cached: Promise<ManifoldToplevel> | null = null;

export async function loadManifold(): Promise<ManifoldToplevel> {
  if (!cached) {
    cached = (async () => {
      const imported = await import("manifold-3d");
      const factory = imported.default;
      let wasm: ManifoldToplevel;
      const inBrowser = typeof globalThis !== "undefined" && "window" in globalThis;
      if (!inBrowser) {
        wasm = await factory();
      } else {
        const wasmUrl = (await import("manifold-3d/manifold.wasm?url")).default;
        wasm = await factory({
          locateFile: () => wasmUrl,
        });
      }
      wasm.setup();
      return wasm;
    })();
  }
  return cached;
}
