import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Bytes } from "./sha256";

describe("sha256Bytes", () => {
  it("matches Node's SHA-256 across block boundaries (used where crypto.subtle is missing)", () => {
    for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 31 + 7) & 0xff);
      const hex = Array.from(sha256Bytes(bytes), b => b.toString(16).padStart(2, "0")).join("");
      expect(hex).toBe(createHash("sha256").update(bytes).digest("hex"));
    }
  });
});
