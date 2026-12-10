/**
 * Theater baking worker: fetches elevation and vector tiles and builds the
 * TheaterGrid off the main thread.
 */
import { bakeTheater, type BakeIO, type DecodedImage } from "@whatifsim/geo";
import type { BakeToUi, UiToBake } from "./bakeProtocol";

const scope = self as unknown as {
  postMessage(message: BakeToUi): void;
  onmessage: ((event: MessageEvent<UiToBake>) => void) | null;
};

const jobs = new Map<number, AbortController>();

const io: BakeIO = {
  async fetchBytes(url, signal) {
    const res = await fetch(url, { signal: signal as AbortSignal | undefined });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // Some tile servers send gzip-compressed tiles without a Content-Encoding header.
    return bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzip(bytes) : bytes;
  },
  async fetchJson(url, signal) {
    const res = await fetch(url, { signal: signal as AbortSignal | undefined });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },
  async decodePng(bytes): Promise<DecodedImage> {
    // Elevation is encoded in the RGB values: they must not be colour-managed or premultiplied.
    const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/png" }), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const { width, height } = bitmap;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("2D canvas is not available in this browser's workers");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, width, height);
  },
};

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

scope.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === "cancel") {
    jobs.get(msg.jobId)?.abort();
    return;
  }
  void runJob(msg.jobId, msg);
};

async function runJob(jobId: number, { bbox, plan }: Extract<UiToBake, { type: "bake" }>): Promise<void> {
  const controller = new AbortController();
  jobs.set(jobId, controller);
  try {
    const grid = await bakeTheater(bbox, plan, io, {
      signal: controller.signal,
      onProgress: (progress) => scope.postMessage({ type: "progress", jobId, progress }),
    });
    scope.postMessage({ type: "done", jobId, grid });
  } catch (err) {
    const cancelled = controller.signal.aborted;
    const message = cancelled ? "Baking was cancelled." : err instanceof Error ? err.message : String(err);
    scope.postMessage({ type: "error", jobId, message, cancelled });
  } finally {
    jobs.delete(jobId);
  }
}
