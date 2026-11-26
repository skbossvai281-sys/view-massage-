import { auth } from './firebase';
import { PendingUploadRecord } from '../types';

export const CLOUDINARY_CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'nluzsunj';
export const CLOUDINARY_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || 'view1on';

const CLOUDINARY_CHUNK_SIZE = 1024 * 1024 * 6; // 6 MB (>= Cloudinary 5 MB minimum chunk requirement)
const LOCAL_CHUNK_SIZE = 1024 * 1024 * 2; // 2 MB for local fallback
const PENDING_STORAGE_KEY = 'verve_pending_uploads';

export function computeFileFingerprint(file: File | Blob, nameHint: string): string {
  const lastMod = 'lastModified' in file ? file.lastModified : 0;
  return `${nameHint}_${file.size}_${file.type}_${lastMod}`.slice(0, 120);
}

export function getSavedPendingUploads(): PendingUploadRecord[] {
  try {
    const raw = localStorage.getItem(PENDING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePendingUpload(record: PendingUploadRecord) {
  const list = getSavedPendingUploads().filter((item) => item.fileFingerprint !== record.fileFingerprint);
  list.unshift(record);
  localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(list.slice(0, 10)));
}

function removePendingUpload(uploadId: string) {
  const list = getSavedPendingUploads().filter((item) => item.uploadId !== uploadId);
  localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(list));
}

async function getIdToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to upload media.');
  return user.getIdToken();
}

export function isCloudinaryUrl(url: string): boolean {
  return Boolean(url && url.includes('res.cloudinary.com/') && url.includes('/video/upload/'));
}

export function getAdaptiveVideoUrl(videoUrl: string, quality: string): string {
  if (!isCloudinaryUrl(videoUrl)) return videoUrl;
  let transform = 'f_auto,q_auto';
  if (quality === '1080p') transform = 'f_auto,q_auto,h_1080,c_limit';
  else if (quality === '720p') transform = 'f_auto,q_auto,h_720,c_limit';
  else if (quality === '480p (Data Saver)') transform = 'f_auto,q_auto:low,h_480,c_limit';
  return videoUrl.replace('/video/upload/', `/video/upload/${transform}/`);
}

export function getCloudinaryPosterUrl(videoUrl: string): string {
  if (!isCloudinaryUrl(videoUrl)) return '';
  return videoUrl
    .replace('/video/upload/', '/video/upload/so_1,f_jpg,q_auto,w_800/')
    .replace(/\.(mp4|webm|mov|ogv)(\?.*)?$/i, '.jpg');
}

export interface ChunkUploadOptions {
  file: Blob;
  fileName: string;
  mimeType: string;
  title: string;
  resumeUploadId?: string;
  signal: AbortSignal;
  onProgress: (percent: number, uploadedBytes: number, totalBytes: number, uploadId: string) => void;
}

async function uploadToCloudinary(options: ChunkUploadOptions): Promise<{
  videoId: string;
  videoUrl: string;
  sizeBytes: number;
  storageProvider: 'cloudinary';
}> {
  const { file, fileName, title, resumeUploadId, signal, onProgress } = options;
  const totalSize = file.size;
  const endpoint = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/video/upload`;
  const fingerprint = computeFileFingerprint(file, fileName);

  // Single-request XHR upload with real byte-level progress for files <= 6 MB
  if (totalSize <= CLOUDINARY_CHUNK_SIZE) {
    const uploadId = `cld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const result = await new Promise<{ public_id: string; secure_url: string; bytes: number }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', endpoint);

      const onAbort = () => xhr.abort();
      signal.addEventListener('abort', onAbort, { once: true });

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
          onProgress(pct, ev.loaded, ev.total, uploadId);
        }
      };

      xhr.onload = () => {
        signal.removeEventListener('abort', onAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            reject(new Error('Invalid Cloudinary response payload.'));
          }
        } else {
          let errText = `Cloudinary upload failed (${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText);
            if (parsed?.error?.message) errText = parsed.error.message;
          } catch {
            // Keep default message
          }
          reject(new Error(errText));
        }
      };

      xhr.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error('Network error during Cloudinary upload.'));
      };

      xhr.onabort = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new DOMException('Upload cancelled by user', 'AbortError'));
      };

      const form = new FormData();
      form.append('file', file, fileName);
      form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
      form.append('folder', 'view1on/videos');
      xhr.send(form);
    });

    onProgress(100, totalSize, totalSize, uploadId);
    return {
      videoId: result.public_id,
      videoUrl: result.secure_url,
      sizeBytes: result.bytes || totalSize,
      storageProvider: 'cloudinary',
    };
  }

  // Resumable chunked upload (>= 6 MB chunks with X-Unique-Upload-Id and Content-Range)
  const totalChunks = Math.ceil(totalSize / CLOUDINARY_CHUNK_SIZE);
  const uploadId = resumeUploadId && resumeUploadId.startsWith('cld_')
    ? resumeUploadId
    : `cld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

  const chunkCheckpointKey = `verve_cld_chunks_${uploadId}`;
  let completedChunks = new Set<number>();
  try {
    const saved = localStorage.getItem(chunkCheckpointKey);
    if (saved) completedChunks = new Set(JSON.parse(saved));
  } catch {
    completedChunks = new Set();
  }

  savePendingUpload({
    uploadId,
    fileFingerprint: fingerprint,
    fileName,
    totalSize,
    totalChunks,
    title,
    createdAt: Date.now(),
  });

  let uploadedBytes = 0;
  for (const idx of completedChunks) {
    const s = idx * CLOUDINARY_CHUNK_SIZE;
    const e = Math.min(totalSize, s + CLOUDINARY_CHUNK_SIZE);
    uploadedBytes += e - s;
  }
  onProgress(Math.round((uploadedBytes / totalSize) * 100), uploadedBytes, totalSize, uploadId);

  let finalResponse: { public_id: string; secure_url: string; bytes: number } | null = null;

  for (let i = 0; i < totalChunks; i++) {
    if (signal.aborted) {
      throw new DOMException('Upload cancelled by user', 'AbortError');
    }
    if (completedChunks.has(i)) continue;

    const start = i * CLOUDINARY_CHUNK_SIZE;
    const end = Math.min(totalSize, start + CLOUDINARY_CHUNK_SIZE);
    const slice = file.slice(start, end);

    const form = new FormData();
    form.append('file', slice, fileName);
    form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    form.append('folder', 'view1on/videos');

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'X-Unique-Upload-Id': uploadId,
        'Content-Range': `bytes ${start}-${end - 1}/${totalSize}`,
      },
      body: form,
      signal,
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson?.error?.message || `Cloudinary chunk ${i + 1} failed.`);
    }

    const data = await res.json();
    completedChunks.add(i);
    localStorage.setItem(chunkCheckpointKey, JSON.stringify(Array.from(completedChunks)));
    uploadedBytes += end - start;
    onProgress(Math.min(99, Math.round((uploadedBytes / totalSize) * 100)), uploadedBytes, totalSize, uploadId);

    if (data.secure_url) {
      finalResponse = data;
    }
  }

  localStorage.removeItem(chunkCheckpointKey);
  removePendingUpload(uploadId);

  if (!finalResponse?.secure_url) {
    throw new Error('Cloudinary upload completed without returning a media URL.');
  }

  onProgress(100, totalSize, totalSize, uploadId);
  return {
    videoId: finalResponse.public_id,
    videoUrl: finalResponse.secure_url,
    sizeBytes: finalResponse.bytes || totalSize,
    storageProvider: 'cloudinary',
  };
}

async function uploadToLocalFallback(options: ChunkUploadOptions): Promise<{
  videoId: string;
  videoUrl: string;
  sizeBytes: number;
  storageProvider: 'local';
}> {
  const { file, fileName, mimeType, title, resumeUploadId, signal, onProgress } = options;
  const totalSize = file.size;
  const totalChunks = Math.max(1, Math.ceil(totalSize / LOCAL_CHUNK_SIZE));
  const fingerprint = computeFileFingerprint(file, fileName);
  const token = await getIdToken();

  const initRes = await fetch('/api/uploads/init', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName,
      mimeType,
      totalSize,
      totalChunks,
      fileFingerprint: fingerprint,
      resumeUploadId: resumeUploadId && !resumeUploadId.startsWith('cld_') ? resumeUploadId : undefined,
    }),
    signal,
  });

  if (!initRes.ok) {
    const errBody = await initRes.json().catch(() => ({}));
    throw new Error(errBody.error || 'Failed to initialize upload.');
  }

  const { uploadId, uploadedChunks } = (await initRes.json()) as {
    uploadId: string;
    uploadedChunks: number[];
  };

  savePendingUpload({
    uploadId,
    fileFingerprint: fingerprint,
    fileName,
    totalSize,
    totalChunks,
    title,
    createdAt: Date.now(),
  });

  const completedSet = new Set<number>(uploadedChunks || []);
  let uploadedBytes = 0;
  for (const idx of completedSet) {
    const start = idx * LOCAL_CHUNK_SIZE;
    const end = Math.min(totalSize, start + LOCAL_CHUNK_SIZE);
    uploadedBytes += end - start;
  }
  onProgress(Math.round((uploadedBytes / totalSize) * 100), uploadedBytes, totalSize, uploadId);

  for (let i = 0; i < totalChunks; i++) {
    if (signal.aborted) {
      throw new DOMException('Upload cancelled by user', 'AbortError');
    }
    if (completedSet.has(i)) continue;

    const start = i * LOCAL_CHUNK_SIZE;
    const end = Math.min(totalSize, start + LOCAL_CHUNK_SIZE);
    const slice = file.slice(start, end);
    const freshToken = await getIdToken();

    const chunkRes = await fetch(`/api/uploads/${uploadId}/chunk/${i}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        Authorization: `Bearer ${freshToken}`,
      },
      body: slice,
      signal,
    });

    if (!chunkRes.ok) {
      const errBody = await chunkRes.json().catch(() => ({}));
      throw new Error(errBody.error || `Failed uploading chunk ${i + 1} of ${totalChunks}.`);
    }

    uploadedBytes += end - start;
    onProgress(Math.min(99, Math.round((uploadedBytes / totalSize) * 100)), uploadedBytes, totalSize, uploadId);
  }

  const completeToken = await getIdToken();
  const completeRes = await fetch(`/api/uploads/${uploadId}/complete`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${completeToken}`,
    },
    signal,
  });

  if (!completeRes.ok) {
    const errBody = await completeRes.json().catch(() => ({}));
    throw new Error(errBody.error || 'Failed to finalize uploaded video.');
  }

  removePendingUpload(uploadId);
  onProgress(100, totalSize, totalSize, uploadId);
  const result = await completeRes.json();
  return { ...result, storageProvider: 'local' as const };
}

export async function uploadVideoInChunks(options: ChunkUploadOptions): Promise<{
  videoId: string;
  videoUrl: string;
  sizeBytes: number;
  storageProvider: 'cloudinary' | 'local';
}> {
  if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET && (!options.resumeUploadId || options.resumeUploadId.startsWith('cld_'))) {
    try {
      return await uploadToCloudinary(options);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fall back to local Express chunked server if Cloudinary network/preset is unreachable
      return uploadToLocalFallback(options);
    }
  }
  return uploadToLocalFallback(options);
}

export async function cancelServerUpload(uploadId: string): Promise<void> {
  removePendingUpload(uploadId);
  if (uploadId.startsWith('cld_')) {
    localStorage.removeItem(`verve_cld_chunks_${uploadId}`);
    return;
  }
  try {
    const token = await getIdToken();
    await fetch(`/api/uploads/${uploadId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Ignore cleanup errors on cancel
  }
}

export async function uploadThumbnailBlob(blob: Blob): Promise<string> {
  if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET) {
    try {
      const form = new FormData();
      form.append('file', blob, 'thumbnail.jpg');
      form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
      form.append('folder', 'view1on/images');
      const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
        method: 'POST',
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { secure_url?: string };
        if (data.secure_url) return data.secure_url;
      }
    } catch {
      // Fall through to local thumbnail endpoint
    }
  }

  const token = await getIdToken();
  const res = await fetch('/api/uploads/thumbnail', {
    method: 'POST',
    headers: {
      'Content-Type': blob.type || 'image/jpeg',
      Authorization: `Bearer ${token}`,
    },
    body: blob,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || 'Failed to upload thumbnail.');
  }
  const data = (await res.json()) as { thumbnailUrl: string };
  return data.thumbnailUrl;
}

/**
 * Generates a real playable WebM video clip via Canvas + MediaRecorder
 * for creators testing playback or creating quick motion cards without an external file.
 */
export async function generateCanvasVideoClip(
  label: string,
  vertical: boolean,
  durationMs = 4000
): Promise<Blob> {
  const width = vertical ? 540 : 960;
  const height = vertical ? 960 : 540;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const stream = canvas.captureStream(30);
  const preferredMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';
  const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
  const chunks: Blob[] = [];

  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
  });

  recorder.start(200);
  const start = performance.now();

  await new Promise<void>((resolve) => {
    const draw = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);

      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#09090b');
      grad.addColorStop(0.5, '#1f1218');
      grad.addColorStop(1, '#18181b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < 4; i++) {
        const radius = 80 + i * 70 + Math.sin(progress * Math.PI * 2 + i) * 24;
        ctx.beginPath();
        ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(225, 29, 72, 0.35)' : 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.fillStyle = '#fafafa';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label.slice(0, 28) || 'Verve Studio Reel', width / 2, height / 2 - 10);

      ctx.fillStyle = '#a1a1aa';
      ctx.font = '500 20px monospace';
      ctx.fillText(`${(elapsed / 1000).toFixed(2)}s`, width / 2, height / 2 + 34);

      if (elapsed < durationMs) {
        requestAnimationFrame(draw);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(draw);
  });

  recorder.stop();
  return stopped;
}
