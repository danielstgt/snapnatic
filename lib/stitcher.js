// Snapnatic – stitcher.
// Receives the captured viewport frames, stitches them into one tall canvas (split
// into parts only when a page exceeds the canvas size limit) and exposes the result
// as a blob URL for the downloads API. Needs a DOM, so it runs in Chrome's offscreen
// document and in Firefox's background page.

const STALE_URL_MS = 10 * 60 * 1000;

const jobs = new Map();          // jobId -> job
const createdUrls = new Map();   // blob URL -> creation timestamp

/** Handles one stitcher message: ping, begin, frame, finish, abort or revoke. */
export async function stitch(msg) {
  switch (msg.type) {
    case 'ping':
      return {};
    case 'begin':
      revokeStale();
      jobs.set(msg.jobId, createJob(msg));
      return {};
    case 'frame':
      return addFrame(requireJob(msg.jobId), msg);
    case 'finish': {
      const job = requireJob(msg.jobId);
      jobs.delete(msg.jobId);
      return { parts: await finishJob(job) };
    }
    case 'abort':
      jobs.delete(msg.jobId);
      return {};
    case 'revoke':
      for (const url of msg.urls || []) revoke(url);
      return {};
    default:
      throw new Error(`Unknown stitcher message: ${msg.type}`);
  }
}

function requireJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) throw new Error('Unknown capture job');
  return job;
}

// -----------------------------------------------------------------------------
// Jobs and parts
// -----------------------------------------------------------------------------

function createJob({ format, quality, maxPartHeight, expectedHeight }) {
  return {
    format: format === 'jpeg' ? 'jpeg' : 'png',
    quality: Math.min(1, Math.max(0.5, (Number(quality) || 92) / 100)),
    maxPartHeight: Math.max(1000, Number(maxPartHeight) || 32000),
    expectedHeightCss: Math.max(1, Number(expectedHeight) || 1),
    scale: null,
    width: null,
    drawnBottom: 0,   // global device-pixel row up to which content has been drawn
    parts: [],        // { index, top, canvas, ctx, drawnHeight, result }
  };
}

function mimeFor(format) {
  return format === 'jpeg' ? 'image/jpeg' : 'image/png';
}

function makeCanvas(job, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: job.format !== 'jpeg' });
  if (job.format === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  return { canvas, ctx };
}

function getPart(job, index, neededHeight) {
  let part = job.parts[index];
  const top = index * job.maxPartHeight;
  if (!part) {
    const expectedTotal = Math.ceil(job.expectedHeightCss * job.scale);
    const initial = Math.min(job.maxPartHeight, Math.max(neededHeight, expectedTotal - top));
    const { canvas, ctx } = makeCanvas(job, job.width, initial);
    part = { index, top, canvas, ctx, drawnHeight: 0, result: null };
    job.parts[index] = part;
  } else if (part.canvas.height < neededHeight) {
    // The page grew while capturing – enlarge the canvas by copying it over.
    const grown = Math.min(job.maxPartHeight, Math.max(neededHeight, Math.ceil(part.canvas.height * 1.5)));
    const { canvas, ctx } = makeCanvas(job, job.width, grown);
    ctx.drawImage(part.canvas, 0, 0);
    part.canvas.width = part.canvas.height = 1;
    part.canvas = canvas;
    part.ctx = ctx;
  }
  return part;
}

async function decodeFrame(dataUrl) {
  const comma = dataUrl.indexOf(',');
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'image/png' });
  return createImageBitmap(blob);
}

/**
 * Device pixels per CSS pixel. innerWidth is a whole number, so at a scale like 1.5 the
 * ratio of image to viewport width is slightly off, which adds up over a tall page.
 * devicePixelRatio is exact, but only counts when it agrees with the actual image.
 */
export function captureScale(imageWidth, { w, dpr }) {
  if (dpr > 0 && Math.abs(imageWidth - w * dpr) <= dpr + 1) return dpr;
  return imageWidth / Math.max(1, w);
}

async function addFrame(job, { dataUrl, top, region, viewport }) {
  const bitmap = await decodeFrame(dataUrl);
  try {
    if (job.scale === null) {
      job.scale = captureScale(bitmap.width, viewport);
      job.width = Math.max(1, Math.round(region.w * job.scale));
    }
    const scale = job.scale;
    const sx = Math.max(0, Math.round(region.x * scale));
    const sy = Math.max(0, Math.round(region.y * scale));
    const sw = Math.min(job.width, bitmap.width - sx);
    const sh = Math.min(Math.round(region.h * scale), bitmap.height - sy);
    if (sw <= 0 || sh <= 0) return { scale };

    const destTop = Math.max(0, Math.round(top * scale));
    const skip = Math.max(0, job.drawnBottom - destTop);   // rows already covered by earlier frames
    if (skip >= sh) return { scale };

    drawRows(job, bitmap, sx, sy + skip, sw, sh - skip, destTop + skip);
    job.drawnBottom = destTop + sh;
    finalizeCompletedParts(job);
    return { scale };
  } finally {
    bitmap.close();
  }
}

function drawRows(job, bitmap, sx, sy, sw, sh, globalY) {
  let y = globalY;
  let srcY = sy;
  let remaining = sh;
  while (remaining > 0) {
    const index = Math.floor(y / job.maxPartHeight);
    const localY = y - index * job.maxPartHeight;
    const rows = Math.min(remaining, job.maxPartHeight - localY);
    const part = getPart(job, index, localY + rows);
    part.ctx.drawImage(bitmap, sx, srcY, sw, rows, 0, localY, sw, rows);
    part.drawnHeight = Math.max(part.drawnHeight, localY + rows);
    y += rows;
    srcY += rows;
    remaining -= rows;
  }
}

/** Parts that lie completely above the current drawing position can be encoded early to free memory. */
function finalizeCompletedParts(job) {
  const currentIndex = Math.floor(job.drawnBottom / job.maxPartHeight);
  for (const part of job.parts) {
    if (part && !part.result && part.index < currentIndex && part.drawnHeight >= job.maxPartHeight) {
      part.result = encodePart(job, part);
    }
  }
}

async function encodePart(job, part) {
  let canvas = part.canvas;
  if (part.drawnHeight < canvas.height) {
    const cropped = makeCanvas(job, canvas.width, part.drawnHeight);
    cropped.ctx.drawImage(canvas, 0, 0);
    canvas.width = canvas.height = 1;
    canvas = cropped.canvas;
  }
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))), mimeFor(job.format), job.quality);
  });
  const width = canvas.width;
  const height = canvas.height;
  canvas.width = canvas.height = 1;
  part.canvas = null;
  part.ctx = null;
  const url = URL.createObjectURL(blob);
  createdUrls.set(url, Date.now());
  return { url, width, height, bytes: blob.size };
}

async function finishJob(job) {
  const results = [];
  for (const part of job.parts) {
    if (!part || part.drawnHeight === 0) continue;
    if (!part.result) part.result = encodePart(job, part);
    results.push(await part.result);
  }
  return results;
}

// -----------------------------------------------------------------------------
// Blob URL housekeeping
// -----------------------------------------------------------------------------

function revoke(url) {
  if (createdUrls.has(url)) {
    URL.revokeObjectURL(url);
    createdUrls.delete(url);
  }
}

function revokeStale() {
  const now = Date.now();
  for (const [url, created] of createdUrls) {
    if (now - created > STALE_URL_MS) revoke(url);
  }
}
