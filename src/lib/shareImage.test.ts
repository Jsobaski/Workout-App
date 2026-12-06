import { afterEach, describe, expect, it, vi } from "vitest";
import { shareImage } from "./shareImage";

const blob = new Blob(["png"], { type: "image/png" });

function stubBrowser(share: (data: unknown) => Promise<void> | undefined, canShare = true) {
  const clicks: string[] = [];
  vi.stubGlobal("navigator", { share, canShare: () => canShare });
  vi.stubGlobal("URL", { createObjectURL: () => "blob:x", revokeObjectURL: () => {} });
  vi.stubGlobal("document", {
    createElement: () => ({ click() { clicks.push("download"); }, remove() {}, set href(_v: string) {}, set download(_v: string) {} }),
    body: { appendChild() {} },
  });
  return clicks;
}
afterEach(() => vi.unstubAllGlobals());

describe("shareImage", () => {
  it("opens the share sheet when files can be shared", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const clicks = stubBrowser(share);
    expect(await shareImage(blob, "w.png", "Workout")).toBe("shared");
    expect(share).toHaveBeenCalledOnce();
    expect(clicks).toEqual([]);
  });

  it("an expired tap (NotAllowedError) is NOT turned into a download: it asks for another tap", async () => {
    const clicks = stubBrowser(vi.fn().mockRejectedValue(new DOMException("needs a user gesture", "NotAllowedError")));
    expect(await shareImage(blob, "w.png", "Workout")).toBe("needs-tap");
    expect(clicks).toEqual([]);
  });

  it("on the second (fresh) tap a refusal falls back to a download", async () => {
    const clicks = stubBrowser(vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError")));
    expect(await shareImage(blob, "w.png", "Workout", { fromFreshTap: true })).toBe("downloaded");
    expect(clicks).toEqual(["download"]);
  });

  it("closing the share sheet is a cancel, not a download", async () => {
    const clicks = stubBrowser(vi.fn().mockRejectedValue(new DOMException("closed", "AbortError")));
    expect(await shareImage(blob, "w.png", "Workout")).toBe("cancelled");
    expect(clicks).toEqual([]);
  });

  it("downloads when the browser can't share files, and after any other share failure", async () => {
    const none = stubBrowser(vi.fn());
    vi.stubGlobal("navigator", undefined); // no share support at all (desktop browsers)
    expect(await shareImage(blob, "w.png", "Workout")).toBe("downloaded");
    expect(none).toEqual(["download"]);
    const noFiles = stubBrowser(vi.fn(), false);
    expect(await shareImage(blob, "w.png", "Workout")).toBe("downloaded");
    expect(noFiles).toEqual(["download"]);
    const broken = stubBrowser(vi.fn().mockRejectedValue(new Error("boom")));
    expect(await shareImage(blob, "w.png", "Workout")).toBe("downloaded");
    expect(broken).toEqual(["download"]);
  });
});
