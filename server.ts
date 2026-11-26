import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Read Firebase project config for JWT token verification (no IAM required)
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
const FIREBASE_PROJECT_ID: string = firebaseConfig.projectId;

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

// Storage directories with strict confinement
const UPLOADS_ROOT = path.resolve(__dirname, 'uploads');
const TMP_DIR = path.resolve(UPLOADS_ROOT, 'tmp');
const VIDEOS_DIR = path.resolve(UPLOADS_ROOT, 'videos');
const THUMBNAILS_DIR = path.resolve(UPLOADS_ROOT, 'thumbnails');

for (const dir of [UPLOADS_ROOT, TMP_DIR, VIDEOS_DIR, THUMBNAILS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;
const SAFE_MEDIA_FILE_REGEX = /^[a-zA-Z0-9_-]{4,128}\.(mp4|webm|mov|ogv|jpg|jpeg|png|webp)$/;
const ALLOWED_VIDEO_MIMES: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/ogg': 'ogv',
};
const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const MAX_VIDEO_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024; // 5 MB

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
}

interface UploadSessionMeta {
  uploadId: string;
  uid: string;
  fileName: string;
  ext: string;
  mimeType: string;
  totalSize: number;
  totalChunks: number;
  fileFingerprint: string;
  createdAt: number;
}

// Simple sliding-window rate limiter per IP
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const history = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly and try again.' });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}

async function verifyFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Authorization Bearer token.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
    });
    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    const emailVerified = payload.email_verified === true;
    if (!uid || !SAFE_ID_REGEX.test(uid)) {
      res.status(401).json({ error: 'Invalid user subject in token.' });
      return;
    }
    if (!emailVerified) {
      res.status(403).json({ error: 'Please verify your email address before uploading media.' });
      return;
    }
    req.authUser = { uid, email, emailVerified };
    next();
  } catch (err) {
    res.status(401).json({
      error: 'Invalid or expired authentication token.',
      detail: err instanceof Error ? err.message : 'Unauthorized',
    });
  }
}

function resolveSafeChild(baseDir: string, childName: string): string | null {
  const resolved = path.resolve(baseDir, childName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

async function startServer() {
  const app = express();

  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'verve-media-server', projectId: FIREBASE_PROJECT_ID });
  });

  // 1. Initialize or Resume Chunked Upload
  app.post(
    '/api/uploads/init',
    rateLimit(60, 60_000),
    verifyFirebaseAuth,
    express.json({ limit: '64kb' }),
    (req: AuthenticatedRequest, res: Response) => {
      const { fileName, mimeType, totalSize, totalChunks, fileFingerprint, resumeUploadId } = req.body || {};

      if (typeof mimeType !== 'string' || !ALLOWED_VIDEO_MIMES[mimeType]) {
        res.status(400).json({ error: 'Unsupported video format. Allowed: MP4, WebM, MOV, OGG.' });
        return;
      }
      if (typeof totalSize !== 'number' || totalSize <= 0 || totalSize > MAX_VIDEO_SIZE_BYTES) {
        res.status(400).json({ error: 'Video file size must be between 1 byte and 500 MB.' });
        return;
      }
      if (typeof totalChunks !== 'number' || !Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 1000) {
        res.status(400).json({ error: 'Invalid chunk count.' });
        return;
      }

      const uid = req.authUser!.uid;

      // Resume existing upload session if requested and matching
      if (typeof resumeUploadId === 'string' && SAFE_ID_REGEX.test(resumeUploadId)) {
        const existingDir = resolveSafeChild(TMP_DIR, resumeUploadId);
        if (existingDir && fs.existsSync(existingDir)) {
          const metaPath = resolveSafeChild(existingDir, 'meta.json');
          if (metaPath && fs.existsSync(metaPath)) {
            const meta: UploadSessionMeta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
            if (meta.uid === uid && meta.fileFingerprint === fileFingerprint) {
              const files = fs.readdirSync(existingDir);
              const uploadedChunks = files
                .filter((f) => f.startsWith('chunk_') && f.endsWith('.part'))
                .map((f) => Number(f.replace('chunk_', '').replace('.part', '')))
                .filter((n) => Number.isInteger(n))
                .sort((a, b) => a - b);
              res.json({ uploadId: resumeUploadId, uploadedChunks, resumed: true });
              return;
            }
          }
        }
      }

      const uploadId = `up_${crypto.randomBytes(12).toString('hex')}`;
      const sessionDir = resolveSafeChild(TMP_DIR, uploadId);
      if (!sessionDir) {
        res.status(400).json({ error: 'Invalid upload session path.' });
        return;
      }
      fs.mkdirSync(sessionDir, { recursive: true });

      const meta: UploadSessionMeta = {
        uploadId,
        uid,
        fileName: typeof fileName === 'string' ? fileName.slice(0, 120) : 'video',
        ext: ALLOWED_VIDEO_MIMES[mimeType],
        mimeType,
        totalSize,
        totalChunks,
        fileFingerprint: typeof fileFingerprint === 'string' ? fileFingerprint.slice(0, 128) : '',
        createdAt: Date.now(),
      };
      fs.writeFileSync(path.join(sessionDir, 'meta.json'), JSON.stringify(meta));

      res.json({ uploadId, uploadedChunks: [], resumed: false });
    }
  );

  // 2. Upload Individual Binary Chunk
  app.post(
    '/api/uploads/:uploadId/chunk/:chunkIndex',
    rateLimit(400, 60_000),
    verifyFirebaseAuth,
    express.raw({ type: 'application/octet-stream', limit: '10mb' }),
    (req: AuthenticatedRequest, res: Response) => {
      const uploadId = String(req.params.uploadId || '');
      const chunkIndex = Number(req.params.chunkIndex);
      if (!SAFE_ID_REGEX.test(uploadId) || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
        res.status(400).json({ error: 'Invalid uploadId or chunkIndex.' });
        return;
      }
      const sessionDir = resolveSafeChild(TMP_DIR, uploadId);
      if (!sessionDir || !fs.existsSync(sessionDir)) {
        res.status(404).json({ error: 'Upload session not found.' });
        return;
      }
      const meta: UploadSessionMeta = JSON.parse(fs.readFileSync(path.join(sessionDir, 'meta.json'), 'utf-8'));
      if (meta.uid !== req.authUser!.uid) {
        res.status(403).json({ error: 'Forbidden upload session access.' });
        return;
      }
      if (chunkIndex >= meta.totalChunks) {
        res.status(400).json({ error: 'Chunk index out of bounds.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Empty chunk payload.' });
        return;
      }

      const chunkPath = resolveSafeChild(sessionDir, `chunk_${chunkIndex}.part`);
      if (!chunkPath) {
        res.status(400).json({ error: 'Invalid chunk path.' });
        return;
      }
      fs.writeFileSync(chunkPath, req.body);
      res.json({ ok: true, chunkIndex, bytes: req.body.length });
    }
  );

  // 3. Query Upload Status (for Resume Failed Uploads)
  app.get('/api/uploads/:uploadId/status', verifyFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const uploadId = String(req.params.uploadId || '');
    if (!SAFE_ID_REGEX.test(uploadId)) {
      res.status(400).json({ error: 'Invalid uploadId.' });
      return;
    }
    const sessionDir = resolveSafeChild(TMP_DIR, uploadId);
    if (!sessionDir || !fs.existsSync(sessionDir)) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    const meta: UploadSessionMeta = JSON.parse(fs.readFileSync(path.join(sessionDir, 'meta.json'), 'utf-8'));
    if (meta.uid !== req.authUser!.uid) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const uploadedChunks = fs
      .readdirSync(sessionDir)
      .filter((f) => f.startsWith('chunk_') && f.endsWith('.part'))
      .map((f) => Number(f.replace('chunk_', '').replace('.part', '')))
      .filter((n) => Number.isInteger(n))
      .sort((a, b) => a - b);

    res.json({ uploadId, totalChunks: meta.totalChunks, uploadedChunks });
  });

  // 4. Complete & Assemble Chunks into Video File
  app.post('/api/uploads/:uploadId/complete', verifyFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const uploadId = String(req.params.uploadId || '');
    if (!SAFE_ID_REGEX.test(uploadId)) {
      res.status(400).json({ error: 'Invalid uploadId.' });
      return;
    }
    const sessionDir = resolveSafeChild(TMP_DIR, uploadId);
    if (!sessionDir || !fs.existsSync(sessionDir)) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    const meta: UploadSessionMeta = JSON.parse(fs.readFileSync(path.join(sessionDir, 'meta.json'), 'utf-8'));
    if (meta.uid !== req.authUser!.uid) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    for (let i = 0; i < meta.totalChunks; i++) {
      const partPath = resolveSafeChild(sessionDir, `chunk_${i}.part`);
      if (!partPath || !fs.existsSync(partPath)) {
        res.status(400).json({ error: `Missing chunk ${i}. Please resume upload.`, missingChunk: i });
        return;
      }
    }

    const videoId = `vid_${crypto.randomBytes(10).toString('hex')}`;
    const finalFileName = `${videoId}.${meta.ext}`;
    const finalPath = resolveSafeChild(VIDEOS_DIR, finalFileName);
    if (!finalPath) {
      res.status(400).json({ error: 'Invalid output path.' });
      return;
    }

    const writeStream = fs.createWriteStream(finalPath);
    let assembledBytes = 0;
    try {
      for (let i = 0; i < meta.totalChunks; i++) {
        const partPath = resolveSafeChild(sessionDir, `chunk_${i}.part`)!;
        const data = fs.readFileSync(partPath);
        assembledBytes += data.length;
        if (assembledBytes > MAX_VIDEO_SIZE_BYTES) {
          throw new Error('Assembled video exceeds maximum file size.');
        }
        writeStream.write(data);
      }
      await new Promise<void>((resolve, reject) => {
        writeStream.on('finish', resolve);
        writeStream.on('error', reject);
        writeStream.end();
      });
      fs.rmSync(sessionDir, { recursive: true, force: true });
      res.json({
        videoId,
        videoUrl: `/api/media/videos/${finalFileName}`,
        sizeBytes: assembledBytes,
        mimeType: meta.mimeType,
      });
    } catch (err) {
      writeStream.destroy();
      if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to assemble video.' });
    }
  });

  // 5. Cancel Upload & Clean Up Chunks
  app.delete('/api/uploads/:uploadId', verifyFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
    const uploadId = String(req.params.uploadId || '');
    if (!SAFE_ID_REGEX.test(uploadId)) {
      res.status(400).json({ error: 'Invalid uploadId.' });
      return;
    }
    const sessionDir = resolveSafeChild(TMP_DIR, uploadId);
    if (sessionDir && fs.existsSync(sessionDir)) {
      const metaPath = path.join(sessionDir, 'meta.json');
      if (fs.existsSync(metaPath)) {
        const meta: UploadSessionMeta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
        if (meta.uid !== req.authUser!.uid) {
          res.status(403).json({ error: 'Forbidden.' });
          return;
        }
      }
      fs.rmSync(sessionDir, { recursive: true, force: true });
    }
    res.json({ cancelled: true });
  });

  // 6. Thumbnail Upload (Binary Image)
  app.post(
    '/api/uploads/thumbnail',
    rateLimit(60, 60_000),
    verifyFirebaseAuth,
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }),
    (req: AuthenticatedRequest, res: Response) => {
      const contentType = (req.headers['content-type'] || '').split(';')[0].trim();
      const ext = ALLOWED_IMAGE_MIMES[contentType];
      if (!ext) {
        res.status(400).json({ error: 'Thumbnail must be JPEG, PNG, or WebP.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > MAX_THUMBNAIL_BYTES) {
        res.status(400).json({ error: 'Thumbnail size must be between 1 byte and 5 MB.' });
        return;
      }
      const thumbFile = `thumb_${crypto.randomBytes(10).toString('hex')}.${ext}`;
      const thumbPath = resolveSafeChild(THUMBNAILS_DIR, thumbFile);
      if (!thumbPath) {
        res.status(400).json({ error: 'Invalid thumbnail path.' });
        return;
      }
      fs.writeFileSync(thumbPath, req.body);
      res.json({ thumbnailUrl: `/api/media/thumbnails/${thumbFile}` });
    }
  );

  // 7. Adaptive Range Video Streaming (HTTP 206 Partial Content)
  app.get('/api/media/videos/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_MEDIA_FILE_REGEX.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const filePath = resolveSafeChild(VIDEOS_DIR, filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Video media not found.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const ext = path.extname(filename).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.mov': 'video/quicktime',
      '.ogv': 'video/ogg',
    };
    const contentType = mimeMap[ext] || 'video/mp4';

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 2 * 1024 * 1024 - 1, fileSize - 1);
      if (Number.isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000',
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000',
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });

  // 8. Serve Uploaded Thumbnails
  app.get('/api/media/thumbnails/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!SAFE_MEDIA_FILE_REGEX.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const filePath = resolveSafeChild(THUMBNAILS_DIR, filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Thumbnail not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000');
    res.sendFile(filePath);
  });

  // Vite Dev Middleware or Static Production Build
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Verve platform listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
