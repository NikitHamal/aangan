// Flattens a scanned page and encodes it as JPEG off the main thread.
import { processFrame } from './scan.js';

self.onmessage = async ({ data: { id, bitmap, quad, check, seen, wantGlance, most, quality } }) => {
  try {
    const result = await processFrame(bitmap, bitmap.width, bitmap.height, { quad, check, seen, wantGlance, most, quality });
    self.postMessage({ id, result });
  } catch (e) {
    self.postMessage({ id, error: String((e && e.message) || e) });
  } finally {
    bitmap?.close?.();
  }
};
