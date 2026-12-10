import module from "node:module";
import "./rawLoader.mts";

/**
 * Node/tsx loader hook for scripts that reach browser-side CE modules: replaces Vite's `import.meta.env` with a
 * static production-like object, so modules that only read `BASE_URL` or `DEV` at import time can load in Node.
 */
const ENV = JSON.stringify({ BASE_URL: "/", DEV: false, PROD: true, MODE: "production", SSR: true });

module.registerHooks({
  load(url, context, nextLoad) {
    const res = nextLoad(url, context);
    if (
      url.startsWith("file:") &&
      !url.includes("/node_modules/") &&
      res.source &&
      (typeof res.source === "string" || res.source instanceof Uint8Array)
    ) {
      const text = typeof res.source === "string" ? res.source : Buffer.from(res.source).toString("utf8");
      if (text.includes("import.meta.env")) return { ...res, source: text.replaceAll("import.meta.env", `(${ENV})`) };
    }
    return res;
  }
});
