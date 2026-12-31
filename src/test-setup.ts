// Make window === globalThis so legacy module side-effects work in Node
if (typeof window === "undefined") {
  (globalThis as Record<string, unknown>).window = globalThis;
}

// A developer's own `.env` may change the City Editor's defaults (`envDefaults.ts`); tests keep the code's.
for (const key of Object.keys(import.meta.env)) if (key.startsWith("VITE_CE_")) delete import.meta.env[key];

// Stub DOM Node so utils/index.ts can patch its prototype without crashing
if (typeof Node === "undefined") {
  (globalThis as Record<string, unknown>).Node = {
    prototype: {
      addEventListener: () => {},
      removeEventListener: () => {}
    }
  };
}

// Stub document so utils/index.ts DOMContentLoaded guard doesn't crash
if (typeof document === "undefined") {
  (globalThis as Record<string, unknown>).document = {
    readyState: "complete",
    addEventListener: () => {},
    getElementById: () => null,
    querySelector: () => null
  };
}

// Node 24 experimental localStorage requires --localstorage-file; stub it for tests
if (typeof localStorage === "undefined" || typeof localStorage.getItem !== "function") {
  const store: Record<string, string> = {};
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
    key: (i: number) => Object.keys(store)[i] ?? null,
    get length() {
      return Object.keys(store).length;
    }
  };
}

// jsdom tests dispatch and observe simulation events on `document`, as the browser app does.
if (typeof document !== "undefined" && typeof document.dispatchEvent === "function") {
  const { connectSimulationEventsToDocument } = await import("./simulation/events");
  connectSimulationEventsToDocument(document);
}

// Tests cross the same injection boundary as extension init; no production fallback imports.
const { bindRaceService } = await import("./extensions/hostRaces");
const { raceService } = await import("./services/raceService");
bindRaceService(raceService);
