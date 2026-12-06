// Share a PNG: the phone's share sheet where files are supported, otherwise a download.
//
// Browsers only open the share sheet from a fresh tap: if too much time passes between the tap and the call (building the
// image, loading code), navigator.share is refused with NotAllowedError. That is not "sharing isn't supported", so it must
// not fall back to a download; it returns "needs-tap" and the caller offers a second tap with the image already built.
export type ShareResult = "shared" | "downloaded" | "cancelled" | "needs-tap";

export function canShareFiles(file: File): boolean {
  return typeof navigator !== "undefined" && !!navigator.share && !!navigator.canShare?.({ files: [file] });
}

export function downloadImage(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function shareImage(
  blob: Blob,
  filename: string,
  title: string,
  opts: { fromFreshTap?: boolean } = {}
): Promise<ShareResult> {
  const file = new File([blob], filename, { type: "image/png" });
  if (canShareFiles(file)) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled"; // user closed the share sheet
      // The tap had expired: ask for another tap (unless this already was one), rather than silently downloading.
      if (err instanceof DOMException && err.name === "NotAllowedError" && !opts.fromFreshTap) return "needs-tap";
      // any other failure: fall back to a download
    }
  }
  downloadImage(blob, filename);
  return "downloaded";
}
