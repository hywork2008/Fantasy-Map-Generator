import { afterEach, describe, expect, it, vi } from "vitest";
import { setTestSettings } from "@/test-support/settings";
import { getFileName } from "./fileTransfer";

describe("getFileName", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("supports an underscore between the map name and timestamp for FMG archives", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 12, 18, 36));
    setTestSettings({ mapName: "Laria" });

    expect(getFileName(undefined, "_")).toBe("Laria_2026-10-12-18-36");
  });

  it("keeps the existing space separator for other exports", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 12, 18, 36));
    setTestSettings({ mapName: "Laria" });

    expect(getFileName("Routes")).toBe("Laria Routes 2026-10-12-18-36");
  });
});
