import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Pause,
  RefreshCw,
  Scissors,
  Sparkles,
  Square,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { VIDEO_CATEGORIES } from '../lib/firebase';
import { makeId, publishVideoToFirestore } from '../lib/firestoreApi';
import {
  cancelServerUpload,
  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_UPLOAD_PRESET,
  computeFileFingerprint,
  generateCanvasVideoClip,
  getCloudinaryPosterUrl,
  getSavedPendingUploads,
  uploadThumbnailBlob,
  uploadVideoInChunks,
} from '../lib/uploadClient';
import { PendingUploadRecord, UserPublic, VideoItem } from '../types';

interface UploadModalProps {
  open: boolean;
  initialMode?: 'video' | 'short';
  currentUser: UserPublic | null;
  onClose: () => void;
  onPublished: (video: VideoItem) => void;
}

export const UploadModal: React.FC<UploadModalProps> = ({
  open,
  initialMode = 'video',
  currentUser,
  onClose,
  onPublished,
}) => {
  const [sourceMode, setSourceMode] = useState<'file' | 'camera' | 'studio'>('file');
  const [selectedFile, setSelectedFile] = useState<Blob | null>(null);
  const [fileName, setFileName] = useState('clip.mp4');
  const [mimeType, setMimeType] = useState('video/mp4');
  const [previewUrl, setPreviewUrl] = useState('');

  // Camera recording state
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // Trim & metadata
  const [durationSec, setDurationSec] = useState(0);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);

  const [thumbnailBlob, setThumbnailBlob] = useState<Blob | null>(null);
  const [thumbnailPreview, setThumbnailPreview] = useState('');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [category, setCategory] = useState('Technology');
  const [videoType, setVideoType] = useState<'video' | 'short'>(initialMode);
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'private'>('public');
  const [musicInfo, setMusicInfo] = useState('');
  const [subtitleVtt, setSubtitleVtt] = useState('');

  // Upload progress & resumable state
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [activeUploadId, setActiveUploadId] = useState('');
  const [resumePrompt, setResumePrompt] = useState<PendingUploadRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setVideoType(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!open) {
      stopCameraStream();
      return;
    }
    const pending = getSavedPendingUploads();
    if (pending.length > 0) {
      setResumePrompt(pending[0]);
    }
  }, [open]);

  useEffect(() => {
    let timer: number | undefined;
    if (isRecording) {
      timer = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRecording]);

  const stopCameraStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
  };

  if (!open) return null;

  const attachMediaFile = (blob: Blob, name: string, type: string) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(blob);
    setSelectedFile(blob);
    setFileName(name);
    setMimeType(type || 'video/mp4');
    setPreviewUrl(url);
    setErrorMsg('');
    setSuccessMsg('');
    if (!title) {
      setTitle(name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 120));
    }
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg'].includes(file.type)) {
      setErrorMsg('Please select an MP4, WebM, MOV, or OGG video file.');
      return;
    }
    if (file.size > 500 * 1024 * 1024) {
      setErrorMsg('Maximum supported video size is 500 MB.');
      return;
    }
    attachMediaFile(file, file.name, file.type);
    const fp = computeFileFingerprint(file, file.name);
    const matchingPending = getSavedPendingUploads().find((p) => p.fileFingerprint === fp);
    if (matchingPending) {
      setResumePrompt(matchingPending);
    }
  };

  const startCameraPreview = async () => {
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      mediaStreamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Camera unavailable: ${err.message}. You can select a video from your device or create a Studio clip.`
          : 'Camera permission denied or unavailable.'
      );
    }
  };

  const startRecording = async () => {
    if (!mediaStreamRef.current) {
      await startCameraPreview();
    }
    if (!mediaStreamRef.current) return;
    recordedChunksRef.current = [];
    const preferred = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const recorder = new MediaRecorder(mediaStreamRef.current, { mimeType: preferred });
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
      attachMediaFile(blob, `camera_${Date.now()}.webm`, 'video/webm');
      stopCameraStream();
    };
    recorderRef.current = recorder;
    setRecordSeconds(0);
    setIsRecording(true);
    recorder.start(250);
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleGenerateStudioClip = async () => {
    setErrorMsg('');
    try {
      const clipTitle = title.trim() || (videoType === 'short' ? 'Verve Vertical Reel' : 'Verve Studio Showcase');
      const blob = await generateCanvasVideoClip(clipTitle, videoType === 'short', 4000);
      attachMediaFile(blob, `${videoType}_${Date.now()}.webm`, 'video/webm');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate video clip.');
    }
  };

  const captureThumbnailFromPreview = () => {
    const videoEl = previewVideoRef.current;
    if (!videoEl || videoEl.videoWidth === 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        if (thumbnailPreview) URL.revokeObjectURL(thumbnailPreview);
        setThumbnailBlob(blob);
        setThumbnailPreview(URL.createObjectURL(blob));
      },
      'image/jpeg',
      0.88
    );
  };

  const handleCustomThumbnail = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrorMsg('Thumbnail must be JPEG, PNG, or WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Thumbnail must be under 5 MB.');
      return;
    }
    if (thumbnailPreview) URL.revokeObjectURL(thumbnailPreview);
    setThumbnailBlob(file);
    setThumbnailPreview(URL.createObjectURL(file));
  };

  const handleSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setSubtitleVtt(text.slice(0, 20000));
  };

  const executeUpload = async (resumeId?: string) => {
    if (!currentUser) {
      setErrorMsg('Please sign in first to upload videos.');
      return;
    }
    if (!selectedFile) {
      setErrorMsg('Select, record, or create a video before uploading.');
      return;
    }
    if (title.trim().length < 1) {
      setErrorMsg('Please enter a video title.');
      return;
    }

    setUploading(true);
    setErrorMsg('');
    setSuccessMsg('');
    setProgressPct(0);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const uploadResult = await uploadVideoInChunks({
        file: selectedFile,
        fileName,
        mimeType,
        title: title.trim(),
        resumeUploadId: resumeId,
        signal: controller.signal,
        onProgress: (pct, upBytes, totBytes, upId) => {
          setProgressPct(pct);
          setUploadedBytes(upBytes);
          setTotalBytes(totBytes);
          setActiveUploadId(upId);
        },
      });

      let finalThumbUrl = '';
      if (thumbnailBlob) {
        finalThumbUrl = await uploadThumbnailBlob(thumbnailBlob);
      } else {
        // Capture current preview frame automatically if none selected
        const videoEl = previewVideoRef.current;
        if (videoEl && videoEl.videoWidth > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = videoEl.videoWidth;
          canvas.height = videoEl.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
            const autoBlob = await new Promise<Blob | null>((resolve) =>
              canvas.toBlob(resolve, 'image/jpeg', 0.85)
            );
            if (autoBlob) {
              finalThumbUrl = await uploadThumbnailBlob(autoBlob);
            }
          }
        }
      }
      if (!finalThumbUrl) {
        finalThumbUrl = getCloudinaryPosterUrl(uploadResult.videoUrl);
      }

      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);

      const newVideoId = makeId('vid');
      const published = await publishVideoToFirestore(currentUser, {
        id: newVideoId,
        title: title.trim(),
        description,
        category,
        tags,
        type: videoType,
        visibility,
        videoUrl: uploadResult.videoUrl,
        thumbnailUrl: finalThumbUrl,
        subtitleVtt,
        musicInfo: musicInfo || (videoType === 'short' ? `${currentUser.username} — Original Audio` : ''),
        durationSec: durationSec || 5,
        trimStartSec,
        trimEndSec: trimEndSec || durationSec || 5,
      });

      setSuccessMsg(`"${published.title}" is now live!`);
      onPublished(published);
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Upload cancelled.');
      } else {
        setErrorMsg(
          err instanceof Error
            ? `${err.message} You can resume this upload without losing progress.`
            : 'Upload failed.'
        );
        const pending = getSavedPendingUploads();
        if (pending.length > 0) setResumePrompt(pending[0]);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleCancelUpload = async () => {
    abortControllerRef.current?.abort();
    if (activeUploadId) {
      await cancelServerUpload(activeUploadId);
    }
    setUploading(false);
    setProgressPct(0);
    setActiveUploadId('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6">
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-900 dark:text-zinc-100 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-[#111114]/95 backdrop-blur-md">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Upload & Publish Studio</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Cloudinary CDN ({CLOUDINARY_CLOUD_NAME} · {CLOUDINARY_UPLOAD_PRESET}) with resumable chunked upload
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCameraStream();
              onClose();
            }}
            aria-label="Close upload modal"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {resumePrompt && selectedFile && computeFileFingerprint(selectedFile, fileName) === resumePrompt.fileFingerprint && !uploading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs">
              <div>
                <p className="font-semibold text-amber-700 dark:text-amber-300">
                  Interrupted upload detected for "{resumePrompt.fileName}"
                </p>
                <p className="text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Resume from already uploaded chunks without re-sending completed parts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => executeUpload(resumePrompt.uploadId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-500 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Resume Upload
              </button>
            </div>
          )}

          {/* Source Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setSourceMode('file');
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  sourceMode === 'file'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Device Gallery
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode('camera');
                  startCameraPreview();
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  sourceMode === 'camera'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                Camera Record
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setSourceMode('studio');
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  sourceMode === 'studio'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Quick Studio Clip
              </button>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setVideoType('video')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                  videoType === 'video' ? 'bg-rose-600 text-white' : 'text-zinc-500'
                }`}
              >
                Standard Video (16:9)
              </button>
              <button
                type="button"
                onClick={() => setVideoType('short')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                  videoType === 'short' ? 'bg-rose-600 text-white' : 'text-zinc-500'
                }`}
              >
                Short (9:16)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left Column: Media Capture / Preview / Trim */}
            <div className="space-y-4">
              {sourceMode === 'file' && !previewUrl && (
                <label className="flex flex-col items-center justify-center aspect-video rounded-2xl border-2 border-dashed border-zinc-300 dark:border-zinc-700 hover:border-rose-500 transition-colors cursor-pointer bg-zinc-50 dark:bg-zinc-900/50 p-6 text-center">
                  <Film className="w-10 h-10 text-zinc-400 mb-3" />
                  <span className="text-sm font-semibold">Choose video from device gallery</span>
                  <span className="text-xs text-zinc-500 mt-1">MP4, WebM, MOV, or OGG up to 500 MB</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/ogg"
                    onChange={handleFilePicked}
                    className="hidden"
                  />
                </label>
              )}

              {sourceMode === 'camera' && !previewUrl && (
                <div className="relative aspect-video rounded-2xl overflow-hidden bg-black border border-zinc-800">
                  <video ref={liveVideoRef} muted playsInline className="w-full h-full object-cover" />
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-md bg-black/70 text-white text-xs font-mono tabular-nums">
                      {isRecording ? `REC ${recordSeconds}s` : 'Camera Ready'}
                    </span>
                    {!isRecording ? (
                      <button
                        type="button"
                        onClick={startRecording}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500"
                      >
                        <Video className="w-4 h-4" />
                        Start Recording
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-200"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        Stop ({recordSeconds}s)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {sourceMode === 'studio' && !previewUrl && (
                <div className="flex flex-col items-center justify-center aspect-video rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-6 text-center space-y-3">
                  <Sparkles className="w-9 h-9 text-rose-500" />
                  <div>
                    <p className="text-sm font-semibold">Generate a Real Motion Video Clip</p>
                    <p className="text-xs text-zinc-500 mt-1">
                      Renders a live 4-second WebM video directly in your browser for instant testing or motion title cards.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateStudioClip}
                    className="px-4 py-2 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-semibold hover:opacity-90"
                  >
                    Render 4s Clip
                  </button>
                </div>
              )}

              {previewUrl && (
                <div className="space-y-3">
                  <div className="relative aspect-video rounded-2xl overflow-hidden bg-black border border-zinc-800">
                    <video
                      ref={previewVideoRef}
                      src={previewUrl}
                      controls
                      playsInline
                      onLoadedMetadata={(e) => {
                        const dur = Math.round(e.currentTarget.duration || 0);
                        setDurationSec(dur);
                        setTrimStartSec(0);
                        setTrimEndSec(dur);
                      }}
                      className="w-full h-full object-contain"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-zinc-500 font-mono tabular-nums">
                      {fileName} · {(selectedFile ? selectedFile.size / (1024 * 1024) : 0).toFixed(2)} MB
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={captureThumbnailFromPreview}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        Capture Frame
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (previewUrl) URL.revokeObjectURL(previewUrl);
                          setPreviewUrl('');
                          setSelectedFile(null);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-500/10"
                      >
                        Replace Video
                      </button>
                    </div>
                  </div>

                  {/* Trim Video Controls */}
                  {durationSec > 1 && (
                    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-2.5 bg-zinc-50 dark:bg-zinc-900/40">
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <Scissors className="w-3.5 h-3.5 text-rose-500" />
                          Trim Playback Window
                        </span>
                        <span className="font-mono tabular-nums text-zinc-500">
                          {trimStartSec}s – {trimEndSec}s (of {durationSec}s)
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[11px] text-zinc-500 block mb-1">Start (sec)</label>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(0, trimEndSec - 1)}
                            value={trimStartSec}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setTrimStartSec(val);
                              if (previewVideoRef.current) previewVideoRef.current.currentTime = val;
                            }}
                            className="w-full accent-rose-600"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-zinc-500 block mb-1">End (sec)</label>
                          <input
                            type="range"
                            min={Math.min(durationSec, trimStartSec + 1)}
                            max={durationSec}
                            value={trimEndSec}
                            onChange={(e) => setTrimEndSec(Number(e.target.value))}
                            className="w-full accent-rose-600"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Thumbnail Picker */}
              <div className="flex items-center gap-4 rounded-xl border border-zinc-200 dark:border-zinc-800 p-3">
                <div className="w-28 aspect-video rounded-lg overflow-hidden bg-zinc-200 dark:bg-zinc-800 shrink-0 flex items-center justify-center">
                  {thumbnailPreview ? (
                    <img src={thumbnailPreview} alt="Video thumbnail preview" className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-zinc-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-semibold">Custom Thumbnail</p>
                  <p className="text-[11px] text-zinc-500">Upload JPG/PNG/WebP or capture a frame from the preview.</p>
                  <label className="inline-block text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer hover:underline">
                    Choose Thumbnail Image
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCustomThumbnail} className="hidden" />
                  </label>
                </div>
              </div>
            </div>

            {/* Right Column: Metadata & Visibility */}
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Video Title *
                </label>
                <input
                  type="text"
                  maxLength={150}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Give your video a clear, descriptive title"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-sm outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  maxLength={5000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Tell viewers what your video is about..."
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2.5 text-sm outline-none focus:border-rose-500 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2.5 text-sm outline-none focus:border-rose-500"
                  >
                    {VIDEO_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Visibility
                  </label>
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as 'public' | 'unlisted' | 'private')}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2.5 text-sm outline-none focus:border-rose-500"
                  >
                    <option value="public">Public (Everyone)</option>
                    <option value="unlisted">Unlisted (Link Only)</option>
                    <option value="private">Private (Only You)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Tags (comma separated, up to 10)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="filmmaking, 4k, tutorial"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2 text-sm outline-none focus:border-rose-500"
                />
              </div>

              {videoType === 'short' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    Audio / Music Credit
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={musicInfo}
                    onChange={(e) => setMusicInfo(e.target.value)}
                    placeholder="Original Audio — Artist Name"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2 text-sm outline-none focus:border-rose-500"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Subtitles / Captions (WebVTT optional)
                  </label>
                  <label className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 cursor-pointer hover:underline">
                    Import .vtt
                    <input type="file" accept=".vtt,text/vtt" onChange={handleSubtitleFile} className="hidden" />
                  </label>
                </div>
                <textarea
                  rows={2}
                  value={subtitleVtt}
                  onChange={(e) => setSubtitleVtt(e.target.value)}
                  placeholder={'WEBVTT\n\n00:00.000 --> 00:04.000\nWelcome to Verve'}
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3 py-2 text-xs font-mono outline-none focus:border-rose-500 resize-none"
                />
              </div>
            </div>
          </div>

          {uploading && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2.5 bg-zinc-50 dark:bg-zinc-900/50">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>Uploading chunks securely...</span>
                <span className="font-mono tabular-nums">
                  {progressPct}% ({(uploadedBytes / (1024 * 1024)).toFixed(2)} / {(totalBytes / (1024 * 1024)).toFixed(2)} MB)
                </span>
              </div>
              <div className="h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-rose-600 transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Pause className="w-3.5 h-3.5" />
                  Cancel Upload
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                stopCameraStream();
                onClose();
              }}
              className="px-4 py-2.5 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Close
            </button>
            <button
              type="button"
              disabled={uploading || !selectedFile}
              onClick={() => executeUpload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              {uploading ? 'Publishing...' : 'Publish Now'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
