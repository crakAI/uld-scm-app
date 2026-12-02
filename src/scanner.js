/**
 * Camera viewfinder + ROI high-contrast preprocessing + Tesseract.js OCR adapter.
 * Gracefully degrades to photo upload, iOS Live Text paste, and sample placard simulation
 * when camera hardware or CDN OCR weights are unavailable.
 *
 * Future native iOS SwiftUI equivalent: VisionKit DataScannerViewController / VNRecognizeTextRequest.
 */

import { parseULDCodesFromText } from './scmFormatter.js';

const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

let tesseractLoadPromise = null;
let tesseractWorkerPromise = null;

function loadTesseractScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractLoadPromise) return tesseractLoadPromise;

  tesseractLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TESSERACT_CDN;
    script.async = true;
    script.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('OCR engine missing')));
    script.onerror = () => reject(new Error('Unable to load offline OCR engine'));
    document.head.appendChild(script);
  });
  return tesseractLoadPromise;
}

async function getOcrWorker() {
  if (tesseractWorkerPromise) return tesseractWorkerPromise;
  tesseractWorkerPromise = (async () => {
    const Tesseract = await loadTesseractScript();
    const worker = await Tesseract.createWorker('eng');
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/.- ',
    });
    return worker;
  })();
  return tesseractWorkerPromise;
}

/**
 * Preprocess an image source (video frame or uploaded photo) onto an offscreen canvas:
 * optionally crops to the central ULD stencil band and boosts contrast for aluminum stencils.
 */
export function preprocessImageForOCR(source, { cropCenterBand = false } = {}) {
  const srcWidth = source.videoWidth || source.naturalWidth || source.width;
  const srcHeight = source.videoHeight || source.naturalHeight || source.height;

  const sx = cropCenterBand ? Math.floor(srcWidth * 0.08) : 0;
  const sy = cropCenterBand ? Math.floor(srcHeight * 0.30) : 0;
  const sw = cropCenterBand ? Math.floor(srcWidth * 0.84) : srcWidth;
  const sh = cropCenterBand ? Math.floor(srcHeight * 0.40) : srcHeight;

  const scale = Math.min(2, Math.max(1, 1200 / Math.max(sw, 1)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  // Grayscale + mild contrast stretch to sharpen black-on-aluminum ULD markings
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const boosted = Math.max(0, Math.min(255, (lum - 128) * 1.45 + 128));
    data[i] = boosted;
    data[i + 1] = boosted;
    data[i + 2] = boosted;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Run OCR on a preprocessed canvas and extract ULD codes.
 */
export async function recognizeULDsFromCanvas(canvas, activeAirlineCode) {
  const worker = await getOcrWorker();
  const result = await worker.recognize(canvas);
  const rawText = (result?.data?.text || '').trim();
  const candidates = parseULDCodesFromText(rawText, activeAirlineCode);
  return { rawText, candidates };
}

/**
 * Manage live rear-camera stream and optional torch/flashlight toggle.
 */
export class CameraController {
  constructor(videoEl) {
    this.videoEl = videoEl;
    this.stream = null;
    this.torchOn = false;
  }

  async start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera API unavailable in this browser');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
    this.videoEl.srcObject = this.stream;
    await this.videoEl.play();
    return this.hasTorchSupport();
  }

  getVideoTrack() {
    return this.stream ? this.stream.getVideoTracks()[0] : null;
  }

  hasTorchSupport() {
    const track = this.getVideoTrack();
    if (!track || typeof track.getCapabilities !== 'function') return false;
    try {
      const caps = track.getCapabilities();
      return Boolean(caps && caps.torch);
    } catch {
      return false;
    }
  }

  async toggleTorch() {
    const track = this.getVideoTrack();
    if (!track) return false;
    this.torchOn = !this.torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: this.torchOn }] });
      return this.torchOn;
    } catch {
      this.torchOn = false;
      return false;
    }
  }

  stop() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    this.torchOn = false;
    if (this.videoEl) this.videoEl.srcObject = null;
  }
}

/**
 * Render a realistic simulated aluminum AKE container stencil onto a canvas
 * for testing the scan workflow without a physical container.
 */
export function renderSamplePlacardCanvas(canvas, airlineCode = 'VN') {
  const serial = String(50000 + Math.floor(Math.random() * 9000));
  const codeText = `AKE ${serial} ${airlineCode}`;
  canvas.width = 640;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');

  // Brushed aluminum container wall
  const grad = ctx.createLinearGradient(0, 0, 640, 240);
  grad.addColorStop(0, '#d5dbe2');
  grad.addColorStop(0.5, '#e7ecf1');
  grad.addColorStop(1, '#c6ced8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 640, 240);

  // Subtle horizontal rivets / panel seam
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.lineTo(640, 44);
  ctx.moveTo(0, 196);
  ctx.lineTo(640, 196);
  ctx.stroke();

  // Stenciled ULD marking
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 66px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(codeText, 320, 122);

  // Small tare weight label like real AKE containers
  ctx.fillStyle = '#334155';
  ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('TARE 82 KG   MAX GROSS 1588 KG', 320, 174);

  return { codeText, serial, airlineCode };
}
