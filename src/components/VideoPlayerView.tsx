import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  BookmarkPlus,
  Captions,
  Check,
  Download,
  Flag,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Share2,
  ShieldBan,
  Smartphone,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  db,
  formatCount,
  formatDuration,
  formatTimeAgo,
  formatViews,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  addVideoComment,
  deleteComment,
  recordVideoViewAndHistory,
  submitReport,
  toggleChannelSubscription,
  toggleCommentLike,
  toggleSubscriptionBell,
  toggleVideoInPlaylist,
  toggleVideoReaction,
  updateUserPrivateSettings,
} from '../lib/firestoreApi';
import { getAdaptiveVideoUrl } from '../lib/uploadClient';
import {
  CommentItem,
  PlaylistItem,
  SubscriptionItem,
  UserPrivate,
  UserPublic,
  VideoItem,
  WatchHistoryItem,
} from '../types';
import { VideoCard } from './VideoCard';

interface VideoPlayerViewProps {
  video: VideoItem;
  relatedVideos: VideoItem[];
  currentUser: UserPublic | null;
  privateSettings: UserPrivate | null;
  playlists: PlaylistItem[];
  watchHistory: WatchHistoryItem[];
  lowNetworkMode: boolean;
  onSelectVideo: (video: VideoItem) => void;
  onOpenChannel: (channelId: string) => void;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}

export const VideoPlayerView: React.FC<VideoPlayerViewProps> = ({
  video,
  relatedVideos,
  currentUser,
  privateSettings,
  playlists,
  watchHistory,
  lowNetworkMode,
  onSelectVideo,
  onOpenChannel,
  onRequireAuth,
  onToast,
}) => {
  const playerWrapperRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationSec || 0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [quality, setQuality] = useState(lowNetworkMode ? '480p (Data Saver)' : 'Auto');
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(Boolean(video.subtitleVtt));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [orientationMode, setOrientationMode] = useState<'auto' | 'landscape' | 'portrait'>('auto');
  const [autoPlayNext, setAutoPlayNext] = useState(true);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [seekOverlay, setSeekOverlay] = useState<'back' | 'forward' | null>(null);

  // Social states from Firestore
  const [liveVideo, setLiveVideo] = useState<VideoItem>(video);
  const [channelProfile, setChannelProfile] = useState<UserPublic | null>(null);
  const [reaction, setReaction] = useState<'like' | 'dislike' | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionItem | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyTarget, setReplyTarget] = useState<CommentItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [likedCommentIds, setLikedCommentIds] = useState<Set<string>>(new Set());

  // Modals
  const [showPlaylistMenu, setShowPlaylistMenu] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or misleading');
  const [reportDetails, setReportDetails] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  const viewRecordedRef = useRef<string>('');
  const lastSavedProgressRef = useRef<number>(0);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' }>({ time: 0, side: 'left' });

  // WebVTT Object URL for subtitles
  const subtitleTrackUrl = useMemo(() => {
    if (!liveVideo.subtitleVtt) return '';
    const vttContent = liveVideo.subtitleVtt.trim().startsWith('WEBVTT')
      ? liveVideo.subtitleVtt
      : `WEBVTT\n\n${liveVideo.subtitleVtt}`;
    const blob = new Blob([vttContent], { type: 'text/vtt' });
    return URL.createObjectURL(blob);
  }, [liveVideo.subtitleVtt]);

  useEffect(() => {
    return () => {
      if (subtitleTrackUrl) URL.revokeObjectURL(subtitleTrackUrl);
    };
  }, [subtitleTrackUrl]);

  // Listen to live video document & comments
  useEffect(() => {
    setLiveVideo(video);
    setNextCountdown(null);

    const unsubVideo = onSnapshot(
      doc(db, 'videos', video.id),
      (snap) => {
        if (snap.exists()) setLiveVideo(snap.data() as VideoItem);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `videos/${video.id}`)
    );

    const unsubChannel = onSnapshot(
      doc(db, 'users', video.ownerId),
      (snap) => {
        if (snap.exists()) setChannelProfile(snap.data() as UserPublic);
      },
      () => {}
    );

    const commentsQuery = query(
      collection(db, 'videos', video.id, 'comments'),
      orderBy('createdAt', 'desc')
    );
    const unsubComments = onSnapshot(
      commentsQuery,
      (snap) => {
        setComments(snap.docs.map((d) => d.data() as CommentItem));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `videos/${video.id}/comments`)
    );

    return () => {
      unsubVideo();
      unsubChannel();
      unsubComments();
    };
  }, [video.id, video.ownerId]);

  // Listen to user's reaction & subscription state
  useEffect(() => {
    if (!currentUser) {
      setReaction(null);
      setSubscription(null);
      return;
    }

    const unsubReact = onSnapshot(
      doc(db, 'videos', video.id, 'reactions', currentUser.uid),
      (snap) => {
        setReaction(snap.exists() ? (snap.data().type as 'like' | 'dislike') : null);
      },
      () => {}
    );

    const subId = `${currentUser.uid}_${video.ownerId}`;
    const unsubSub = onSnapshot(
      doc(db, 'subscriptions', subId),
      (snap) => {
        setSubscription(snap.exists() ? (snap.data() as SubscriptionItem) : null);
      },
      () => {}
    );

    return () => {
      unsubReact();
      unsubSub();
    };
  }, [video.id, video.ownerId, currentUser]);

  // Check liked comments for current user
  useEffect(() => {
    if (!currentUser || comments.length === 0) {
      setLikedCommentIds(new Set());
      return;
    }
    let cancelled = false;
    Promise.all(
      comments.slice(0, 30).map(async (c) => {
        try {
          const snap = await getDoc(doc(db, 'videos', video.id, 'comments', c.id, 'likes', currentUser.uid));
          return snap.exists() ? c.id : null;
        } catch {
          return null;
        }
      })
    ).then((ids) => {
      if (!cancelled) {
        setLikedCommentIds(new Set(ids.filter((x): x is string => Boolean(x))));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [comments, currentUser, video.id]);

  // Record view & resume Continue Watching progress
  useEffect(() => {
    if (viewRecordedRef.current !== video.id) {
      viewRecordedRef.current = video.id;
      const saved = watchHistory.find((h) => h.videoId === video.id);
      const startPos =
        saved && saved.progressSec > 3 && saved.progressSec < (video.durationSec || 9999) - 3
          ? saved.progressSec
          : video.trimStartSec || 0;

      recordVideoViewAndHistory(video, currentUser?.uid || null, startPos, true).catch(() => {});

      const el = videoRef.current;
      if (el && startPos > 0) {
        const applyStart = () => {
          el.currentTime = startPos;
        };
        if (el.readyState >= 1) applyStart();
        else el.addEventListener('loadedmetadata', applyStart, { once: true });
      }
    }
  }, [video, currentUser, watchHistory]);

  // Auto Play Next Countdown
  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      if (relatedVideos.length > 0) {
        onSelectVideo(relatedVideos[0]);
      }
      setNextCountdown(null);
      return;
    }
    const timer = window.setTimeout(() => setNextCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(timer);
  }, [nextCountdown, relatedVideos, onSelectVideo]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const seekBy = (delta: number, side?: 'left' | 'right') => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.duration || duration, el.currentTime + delta));
    if (side) {
      setSeekOverlay(side === 'left' ? 'back' : 'forward');
      window.setTimeout(() => setSeekOverlay(null), 550);
    }
  };

  const handleVideoSurfaceClick = (e: React.MouseEvent<HTMLVideoElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const side: 'left' | 'right' = x < rect.width / 2 ? 'left' : 'right';
    const now = Date.now();
    if (now - lastTapRef.current.time < 300 && lastTapRef.current.side === side) {
      seekBy(side === 'left' ? -10 : 10, side);
      lastTapRef.current.time = 0;
    } else {
      lastTapRef.current = { time: now, side };
      togglePlay();
    }
  };

  const toggleFullscreen = async () => {
    const wrap = playerWrapperRef.current;
    if (!wrap) return;
    try {
      if (!document.fullscreenElement) {
        await wrap.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen blocked or unsupported
    }
  };

  const toggleOrientationLock = async () => {
    const next =
      orientationMode === 'auto' ? 'landscape' : orientationMode === 'landscape' ? 'portrait' : 'auto';
    setOrientationMode(next);
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (o: string) => Promise<void>;
        unlock?: () => void;
      };
      if (next === 'auto') {
        orientation.unlock?.();
      } else {
        await orientation.lock?.(next);
      }
    } catch {
      onToast(`Player layout switched to ${next} framing`);
    }
  };

  const togglePiP = async () => {
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) {
      onToast('Picture-in-Picture is not supported in this browser.');
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      onToast('Unable to enter Picture-in-Picture mode.');
    }
  };

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    const t = el.currentTime;
    setCurrentTime(t);

    // Enforce trimEndSec if configured
    if (liveVideo.trimEndSec > liveVideo.trimStartSec && t >= liveVideo.trimEndSec && !el.paused) {
      el.pause();
      if (autoPlayNext && relatedVideos.length > 0) setNextCountdown(5);
    }

    // Periodically save Continue Watching progress every 5s
    if (currentUser && Math.abs(t - lastSavedProgressRef.current) >= 5) {
      lastSavedProgressRef.current = t;
      recordVideoViewAndHistory(liveVideo, currentUser.uid, t, false).catch(() => {});
    }
  };

  const handleReaction = async (type: 'like' | 'dislike') => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await toggleVideoReaction(liveVideo, currentUser, type);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update reaction.');
    }
  };

  const handleSubscribe = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const subNow = await toggleChannelSubscription(currentUser, {
        uid: liveVideo.ownerId,
        username: channelProfile?.username || liveVideo.channelName,
        photoURL: channelProfile?.photoURL || liveVideo.channelAvatar,
      });
      onToast(subNow ? `Subscribed to ${liveVideo.channelName}` : `Unsubscribed from ${liveVideo.channelName}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Subscription action failed.');
    }
  };

  const handleBellToggle = async () => {
    if (!subscription) return;
    try {
      await toggleSubscriptionBell(subscription.id, !subscription.notificationsOn);
      onToast(!subscription.notificationsOn ? 'Notifications turned on' : 'Notifications muted');
    } catch {
      onToast('Failed to update notification setting.');
    }
  };

  const handlePostComment = async (e: React.FormEvent, parent?: CommentItem) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const content = parent ? replyText : commentText;
    if (!content.trim()) return;
    try {
      await addVideoComment(liveVideo, currentUser, content, parent);
      if (parent) {
        setReplyText('');
        setReplyTarget(null);
      } else {
        setCommentText('');
      }
      onToast(parent ? 'Reply posted' : 'Comment posted');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post comment.');
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?v=${liveVideo.id}`;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
        onToast('Video link copied to clipboard');
        window.setTimeout(() => setCopiedLink(false), 2000);
      }
    } catch {
      onToast(shareUrl);
    }
  };

  const handleDownload = () => {
    if (liveVideo.visibility !== 'public') {
      onToast('Downloads are only enabled for public videos.');
      return;
    }
    const a = document.createElement('a');
    a.href = liveVideo.videoUrl;
    a.download = `${liveVideo.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.mp4`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    onToast('Download started');
  };

  const handleBlockCreator = async () => {
    if (!currentUser || !privateSettings) {
      onRequireAuth();
      return;
    }
    const nextBlocked = Array.from(new Set([...(privateSettings.blockedUserIds || []), liveVideo.ownerId])).slice(0, 50);
    await updateUserPrivateSettings(currentUser.uid, { blockedUserIds: nextBlocked });
    onToast(`Blocked ${liveVideo.channelName}. Their content will be hidden from your feeds.`);
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    await submitReport(currentUser.uid, 'video', liveVideo.id, reportReason, reportDetails);
    setShowReportModal(false);
    setReportDetails('');
    onToast('Report submitted for moderation review.');
  };

  const topLevelComments = comments.filter((c) => !c.parentCommentId);
  const repliesByParent = useMemo(() => {
    const map = new Map<string, CommentItem[]>();
    comments
      .filter((c) => Boolean(c.parentCommentId))
      .forEach((c) => {
        const list = map.get(c.parentCommentId) || [];
        list.push(c);
        map.set(c.parentCommentId, list);
      });
    return map;
  }, [comments]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 max-w-[1440px] mx-auto">
      {/* Main Video & Social Column */}
      <div className="xl:col-span-8 space-y-4">
        {/* Video Player Container */}
        <div
          ref={playerWrapperRef}
          className={`relative rounded-2xl overflow-hidden bg-black border border-zinc-800/80 select-none ${
            orientationMode === 'portrait' ? 'max-w-sm mx-auto aspect-[9/16]' : 'w-full aspect-video'
          }`}
        >
          <video
            ref={videoRef}
            src={getAdaptiveVideoUrl(liveVideo.videoUrl, quality)}
            poster={liveVideo.thumbnailUrl || undefined}
            playsInline
            autoPlay
            preload={lowNetworkMode ? 'metadata' : 'auto'}
            onClick={handleVideoSurfaceClick}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => setIsBuffering(false)}
            onCanPlay={() => setIsBuffering(false)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || liveVideo.durationSec)}
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => {
              setIsPlaying(false);
              if (autoPlayNext && relatedVideos.length > 0) setNextCountdown(5);
            }}
            className="w-full h-full object-contain cursor-pointer"
          >
            {subtitleTrackUrl && subtitlesEnabled && (
              <track kind="subtitles" src={subtitleTrackUrl} srcLang="en" label="English" default />
            )}
          </video>

          {/* Buffering Indicator */}
          {isBuffering && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/25">
              <Loader2 className="w-10 h-10 text-white animate-spin" />
            </div>
          )}

          {/* Double-Tap Seek Indicator */}
          {seekOverlay && (
            <div
              className={`absolute top-1/2 -translate-y-1/2 px-4 py-2 rounded-full bg-black/75 text-white text-xs font-semibold flex items-center gap-1.5 pointer-events-none ${
                seekOverlay === 'back' ? 'left-8' : 'right-8'
              }`}
            >
              {seekOverlay === 'back' ? (
                <>
                  <RotateCcw className="w-4 h-4" />
                  <span>-10s</span>
                </>
              ) : (
                <>
                  <span>+10s</span>
                  <RotateCw className="w-4 h-4" />
                </>
              )}
            </div>
          )}

          {/* Auto Play Next Overlay */}
          {nextCountdown !== null && relatedVideos.length > 0 && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center text-white space-y-3">
              <p className="text-xs text-zinc-400">Up Next in {nextCountdown}s</p>
              <p className="text-base font-bold max-w-md line-clamp-2">{relatedVideos[0].title}</p>
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setNextCountdown(null)}
                  className="px-4 py-2 rounded-lg border border-white/25 text-xs font-semibold hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => onSelectVideo(relatedVideos[0])}
                  className="px-4 py-2 rounded-lg bg-rose-600 text-xs font-semibold hover:bg-rose-500"
                >
                  Play Now
                </button>
              </div>
            </div>
          )}

          {/* Player Controls Overlay */}
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent pt-8 pb-3 px-3.5 space-y-2">
            {/* Seek Bar */}
            <input
              type="range"
              aria-label="Video seek bar"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const t = Number(e.target.value);
                setCurrentTime(t);
                if (videoRef.current) videoRef.current.currentTime = t;
              }}
              className="w-full h-1.5 accent-rose-600 cursor-pointer"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-1.5 sm:gap-2.5">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="p-1.5 rounded-lg hover:bg-white/15"
                >
                  {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(-10, 'left')}
                  aria-label="Rewind 10 seconds"
                  className="p-1.5 rounded-lg hover:bg-white/15"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(10, 'right')}
                  aria-label="Forward 10 seconds"
                  className="p-1.5 rounded-lg hover:bg-white/15"
                >
                  <RotateCw className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const nextMute = !muted;
                      setMuted(nextMute);
                      if (videoRef.current) videoRef.current.muted = nextMute;
                    }}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    className="p-1.5 rounded-lg hover:bg-white/15"
                  >
                    {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    aria-label="Volume"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolume(v);
                      setMuted(v === 0);
                      if (videoRef.current) {
                        videoRef.current.volume = v;
                        videoRef.current.muted = v === 0;
                      }
                    }}
                    className="hidden sm:block w-16 accent-white cursor-pointer"
                  />
                </div>

                <span className="text-[11px] font-mono tabular-nums text-zinc-200 ml-1">
                  {formatDuration(currentTime)} / {formatDuration(duration)}
                </span>
              </div>

              <div className="flex items-center gap-1 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setAutoPlayNext((v) => !v)}
                  title="Auto Play Next"
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    autoPlayNext ? 'bg-rose-600 text-white' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  Auto Next
                </button>

                {subtitleTrackUrl && (
                  <button
                    type="button"
                    onClick={() => setSubtitlesEnabled((s) => !s)}
                    aria-label="Toggle subtitles"
                    className={`p-1.5 rounded-lg ${subtitlesEnabled ? 'bg-white/25 text-white' : 'hover:bg-white/15 text-zinc-300'}`}
                  >
                    <Captions className="w-4 h-4" />
                  </button>
                )}

                <select
                  aria-label="Playback speed"
                  value={playbackRate}
                  onChange={(e) => {
                    const r = Number(e.target.value);
                    setPlaybackRate(r);
                    if (videoRef.current) videoRef.current.playbackRate = r;
                  }}
                  className="bg-black/60 border border-white/20 rounded px-1.5 py-1 text-[11px] font-mono outline-none"
                >
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}x
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Video quality"
                  value={quality}
                  onChange={(e) => {
                    const nextQ = e.target.value;
                    const el = videoRef.current;
                    const savedTime = el?.currentTime || 0;
                    const wasPlaying = el ? !el.paused : false;
                    setQuality(nextQ);
                    if (el && savedTime > 0) {
                      el.addEventListener(
                        'loadedmetadata',
                        () => {
                          el.currentTime = savedTime;
                          if (wasPlaying) el.play().catch(() => {});
                        },
                        { once: true }
                      );
                    }
                    onToast(`Streaming quality set to ${nextQ}`);
                  }}
                  className="hidden sm:block bg-black/60 border border-white/20 rounded px-1.5 py-1 text-[11px] outline-none"
                >
                  <option value="Auto">Auto</option>
                  <option value="1080p">1080p</option>
                  <option value="720p">720p</option>
                  <option value="480p (Data Saver)">480p (Data Saver)</option>
                </select>

                <button
                  type="button"
                  onClick={toggleOrientationLock}
                  title={`Framing: ${orientationMode}`}
                  aria-label="Toggle landscape or portrait mode"
                  className="p-1.5 rounded-lg hover:bg-white/15"
                >
                  <Smartphone className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={togglePiP}
                  aria-label="Picture in Picture"
                  className="hidden sm:flex p-1.5 rounded-lg hover:bg-white/15"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  aria-label="Toggle fullscreen"
                  className="p-1.5 rounded-lg hover:bg-white/15"
                >
                  {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Title & Channel Actions */}
        <div className="space-y-3">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-white leading-snug">
            {liveVideo.title}
          </h1>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenChannel(liveVideo.ownerId)}
                className="w-10 h-10 rounded-full overflow-hidden bg-zinc-200 dark:bg-zinc-800 shrink-0"
              >
                <img
                  src={channelProfile?.photoURL || liveVideo.channelAvatar}
                  alt={liveVideo.channelName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </button>
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => onOpenChannel(liveVideo.ownerId)}
                  className="text-sm font-bold hover:text-rose-500 transition-colors block truncate"
                >
                  {channelProfile?.username || liveVideo.channelName}
                </button>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {formatCount(channelProfile?.subscriberCount || 0)} subscribers
                </p>
              </div>

              {currentUser?.uid !== liveVideo.ownerId && (
                <div className="flex items-center gap-1.5 ml-2">
                  <button
                    type="button"
                    onClick={handleSubscribe}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      subscription
                        ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-300 dark:hover:bg-zinc-700'
                        : 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90'
                    }`}
                  >
                    {subscription ? 'Subscribed' : 'Subscribe'}
                  </button>
                  {subscription && (
                    <button
                      type="button"
                      onClick={handleBellToggle}
                      aria-label="Toggle channel notifications"
                      className="p-2 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700"
                    >
                      {subscription.notificationsOn ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Engagement Action Row */}
            <div className="flex flex-wrap items-center gap-2 relative">
              <div className="inline-flex items-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleReaction('like')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition-colors ${
                    reaction === 'like' ? 'text-rose-600 dark:text-rose-400 bg-rose-500/10' : 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                  }`}
                >
                  <ThumbsUp className="w-4 h-4" />
                  <span className="tabular-nums">{formatCount(liveVideo.likesCount)}</span>
                </button>
                <div className="w-px h-5 bg-zinc-300 dark:bg-zinc-700" />
                <button
                  type="button"
                  onClick={() => handleReaction('dislike')}
                  aria-label="Dislike video"
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors ${
                    reaction === 'dislike' ? 'text-rose-600 dark:text-rose-400 bg-rose-500/10' : 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                  }`}
                >
                  <ThumbsDown className="w-4 h-4" />
                  <span className="tabular-nums">{formatCount(liveVideo.dislikesCount)}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-xs font-semibold whitespace-nowrap"
              >
                {copiedLink ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4" />}
                <span>{copiedLink ? 'Copied' : 'Share'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!currentUser) return onRequireAuth();
                  setShowPlaylistMenu((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-xs font-semibold whitespace-nowrap"
              >
                <BookmarkPlus className="w-4 h-4" />
                <span>Save</span>
              </button>

              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-xs font-semibold whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Download</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!currentUser) return onRequireAuth();
                  setShowReportModal(true);
                }}
                aria-label="Report video"
                className="p-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
              >
                <Flag className="w-4 h-4" />
              </button>

              {currentUser && currentUser.uid !== liveVideo.ownerId && (
                <button
                  type="button"
                  onClick={handleBlockCreator}
                  aria-label="Block channel"
                  title="Block channel"
                  className="p-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                >
                  <ShieldBan className="w-4 h-4" />
                </button>
              )}

              {/* Save to Playlist Dropdown */}
              {showPlaylistMenu && (
                <div className="absolute right-0 top-12 z-30 w-64 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 shadow-xl space-y-2">
                  <p className="text-xs font-semibold">Save video to playlist</p>
                  <div className="max-h-48 overflow-y-auto space-y-1">
                    {playlists.map((pl) => {
                      const saved = pl.videoIds.includes(liveVideo.id);
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={async () => {
                            const added = await toggleVideoInPlaylist(pl, liveVideo);
                            onToast(added ? `Added to ${pl.title}` : `Removed from ${pl.title}`);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          <span className="truncate">{pl.title}</span>
                          {saved && <Check className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Description Card */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
              <span>{formatViews(liveVideo.viewsCount)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatTimeAgo(liveVideo.createdAt)}</span>
              <span aria-hidden="true">·</span>
              <span>{liveVideo.category}</span>
              {liveVideo.tags.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-zinc-500 dark:text-zinc-400 font-normal">
                    {liveVideo.tags.map((t) => `#${t}`).join(' ')}
                  </span>
                </>
              )}
            </div>
            <p className="text-sm text-zinc-700 dark:text-zinc-300 whitespace-pre-line leading-relaxed">
              {liveVideo.description || 'No description provided.'}
            </p>
          </div>
        </div>

        {/* Comments & Replies */}
        <section className="pt-2 space-y-5">
          <h2 className="text-base font-bold tabular-nums">
            {formatCount(liveVideo.commentsCount)} Comments
          </h2>

          <form onSubmit={(e) => handlePostComment(e)} className="flex gap-3">
            <div className="w-9 h-9 rounded-full overflow-hidden bg-zinc-200 dark:bg-zinc-800 shrink-0 flex items-center justify-center text-xs font-bold">
              {currentUser?.photoURL ? (
                <img src={currentUser.photoURL} alt={currentUser.username} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                <span>?</span>
              )}
            </div>
            <div className="flex-1 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                maxLength={1500}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={currentUser ? 'Add a comment...' : 'Sign in to join the discussion'}
                onFocus={() => {
                  if (!currentUser) onRequireAuth();
                }}
                className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2 text-sm outline-none focus:border-rose-500"
              />
              <button
                type="submit"
                disabled={!commentText.trim()}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 disabled:opacity-40 whitespace-nowrap"
              >
                Comment
              </button>
            </div>
          </form>

          <div className="space-y-4">
            {topLevelComments.map((comment) => {
              const replies = repliesByParent.get(comment.id) || [];
              const isLiked = likedCommentIds.has(comment.id);
              const canDelete = currentUser && (currentUser.uid === comment.authorId || currentUser.uid === liveVideo.ownerId);

              return (
                <div key={comment.id} className="space-y-2.5">
                  <div className="flex gap-3">
                    <img
                      src={comment.authorAvatar}
                      alt={comment.authorName}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-full object-cover bg-zinc-800 shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold">{comment.authorName}</span>
                        <span className="text-zinc-500">{formatTimeAgo(comment.createdAt)}</span>
                      </div>
                      <p className="text-sm text-zinc-800 dark:text-zinc-200 break-words">{comment.text}</p>
                      <div className="flex items-center gap-3 pt-0.5 text-xs text-zinc-500">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!currentUser) return onRequireAuth();
                            await toggleCommentLike(liveVideo.id, comment.id, currentUser.uid);
                          }}
                          className={`inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-white ${
                            isLiked ? 'text-rose-500 font-semibold' : ''
                          }`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                          <span className="tabular-nums">{comment.likesCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (!currentUser) return onRequireAuth();
                            setReplyTarget(replyTarget?.id === comment.id ? null : comment);
                          }}
                          className="font-medium hover:text-zinc-900 dark:hover:text-white"
                        >
                          Reply
                        </button>

                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => deleteComment(liveVideo.id, comment.id)}
                            aria-label="Delete comment"
                            className="hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {replyTarget?.id === comment.id && (
                        <form onSubmit={(e) => handlePostComment(e, comment)} className="flex gap-2 pt-2">
                          <input
                            type="text"
                            maxLength={1500}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder={`Reply to ${comment.authorName}...`}
                            className="flex-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 text-xs outline-none focus:border-rose-500"
                          />
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-semibold"
                          >
                            Reply
                          </button>
                        </form>
                      )}
                    </div>
                  </div>

                  {replies.length > 0 && (
                    <div className="ml-11 space-y-2.5 border-l border-zinc-200 dark:border-zinc-800 pl-3.5">
                      {replies.map((rep) => (
                        <div key={rep.id} className="flex gap-2.5">
                          <img
                            src={rep.authorAvatar}
                            alt={rep.authorName}
                            referrerPolicy="no-referrer"
                            className="w-6 h-6 rounded-full object-cover bg-zinc-800 shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-semibold">{rep.authorName}</span>
                              <span className="text-zinc-500">{formatTimeAgo(rep.createdAt)}</span>
                            </div>
                            <p className="text-xs text-zinc-700 dark:text-zinc-300">{rep.text}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Up Next / Related Column */}
      <aside className="xl:col-span-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold">Up Next</h3>
          <span className="text-xs text-zinc-500 tabular-nums">{relatedVideos.length} videos</span>
        </div>
        <div className="space-y-3">
          {relatedVideos.map((rv) => (
            <VideoCard
              key={rv.id}
              video={rv}
              compact
              onSelect={onSelectVideo}
              onOpenChannel={onOpenChannel}
            />
          ))}
          {relatedVideos.length === 0 && (
            <p className="text-xs text-zinc-500 py-6 text-center border border-zinc-200 dark:border-zinc-800 rounded-xl">
              No additional public videos queued yet.
            </p>
          )}
        </div>
      </aside>

      {/* Report Video Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleReportSubmit}
            className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4"
          >
            <h3 className="text-base font-bold">Report Video</h3>
            <div>
              <label className="block text-xs font-medium text-zinc-500 mb-1">Reason</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm"
              >
                <option>Spam or misleading</option>
                <option>Harassment or abusive content</option>
                <option>Copyright infringement</option>
                <option>Harmful or dangerous acts</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-500 mb-1">Additional Details</label>
              <textarea
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Provide context for moderators..."
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm resize-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
