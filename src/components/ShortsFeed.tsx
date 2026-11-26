import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  MessageCircle,
  Music2,
  Pause,
  Play,
  Plus,
  Share2,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, formatCount, formatTimeAgo, GENERATED_ASSETS } from '../lib/firebase';
import {
  addVideoComment,
  recordVideoViewAndHistory,
  toggleChannelSubscription,
  toggleVideoReaction,
} from '../lib/firestoreApi';
import { CommentItem, UserPublic, VideoItem } from '../types';

interface ShortsFeedProps {
  shorts: VideoItem[];
  initialShortId?: string;
  currentUser: UserPublic | null;
  onOpenChannel: (channelId: string) => void;
  onUploadShort: () => void;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}

export const ShortsFeed: React.FC<ShortsFeedProps> = ({
  shorts,
  initialShortId,
  currentUser,
  onOpenChannel,
  onUploadShort,
  onRequireAuth,
  onToast,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [reaction, setReaction] = useState<'like' | 'dislike' | null>(null);
  const [isSubscribed, setIsSubscribed] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (initialShortId) {
      const idx = shorts.findIndex((s) => s.id === initialShortId);
      if (idx >= 0) setActiveIndex(idx);
    }
  }, [initialShortId, shorts]);

  const activeShort = shorts[activeIndex] || null;

  useEffect(() => {
    if (!activeShort) return;
    setPaused(false);
    recordVideoViewAndHistory(activeShort, currentUser?.uid || null, 0, true).catch(() => {});

    const unsubComments = onSnapshot(
      query(collection(db, 'videos', activeShort.id, 'comments'), orderBy('createdAt', 'desc')),
      (snap) => setComments(snap.docs.map((d) => d.data() as CommentItem)),
      () => {}
    );

    let unsubReact = () => {};
    let unsubSub = () => {};
    if (currentUser) {
      unsubReact = onSnapshot(
        doc(db, 'videos', activeShort.id, 'reactions', currentUser.uid),
        (snap) => setReaction(snap.exists() ? (snap.data().type as 'like' | 'dislike') : null),
        () => {}
      );
      unsubSub = onSnapshot(
        doc(db, 'subscriptions', `${currentUser.uid}_${activeShort.ownerId}`),
        (snap) => setIsSubscribed(snap.exists()),
        () => {}
      );
    } else {
      setReaction(null);
      setIsSubscribed(false);
    }

    return () => {
      unsubComments();
      unsubReact();
      unsubSub();
    };
  }, [activeShort?.id, activeShort?.ownerId, currentUser]);

  const goPrev = () => setActiveIndex((i) => Math.max(0, i - 1));
  const goNext = () => setActiveIndex((i) => Math.min(shorts.length - 1, i + 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shorts.length]);

  if (shorts.length === 0) {
    return (
      <div className="max-w-md mx-auto my-8 rounded-3xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-white relative aspect-[9/16] max-h-[75vh] flex flex-col items-center justify-center p-6 text-center">
        <img
          src={GENERATED_ASSETS.shortsBackdrop}
          alt="Shorts stage"
          className="absolute inset-0 w-full h-full object-cover opacity-40"
        />
        <div className="relative z-10 space-y-4">
          <h2 className="text-xl font-bold">Vertical Shorts Feed</h2>
          <p className="text-sm text-zinc-300">
            No Shorts have been published yet. Record or upload a 9:16 Short to launch the vertical reel feed.
          </p>
          <button
            type="button"
            onClick={onUploadShort}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500"
          >
            <Plus className="w-4 h-4" />
            Create Short
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center gap-4 min-h-[calc(100vh-9rem)]">
      {/* Main Vertical Short Frame */}
      <div
        onTouchStart={(e) => {
          touchStartYRef.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          if (touchStartYRef.current === null) return;
          const deltaY = touchStartYRef.current - e.changedTouches[0].clientY;
          if (deltaY > 45) goNext();
          else if (deltaY < -45) goPrev();
          touchStartYRef.current = null;
        }}
        className="relative w-full max-w-[410px] h-[78vh] min-h-[520px] rounded-3xl overflow-hidden bg-black border border-zinc-800 shadow-2xl"
      >
        <video
          ref={videoRef}
          key={activeShort.id}
          src={activeShort.videoUrl}
          poster={activeShort.thumbnailUrl || undefined}
          autoPlay
          loop
          muted={muted}
          playsInline
          onClick={() => {
            const el = videoRef.current;
            if (!el) return;
            if (el.paused) {
              el.play().catch(() => {});
              setPaused(false);
            } else {
              el.pause();
              setPaused(true);
            }
          }}
          className="w-full h-full object-cover cursor-pointer"
        />

        {/* Top Bar inside Short */}
        <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-10">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute Short' : 'Mute Short'}
            className="p-2.5 rounded-full bg-black/50 text-white backdrop-blur-md hover:bg-black/70"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onUploadShort}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-600/90 text-white text-xs font-semibold backdrop-blur-md hover:bg-rose-500"
          >
            <Plus className="w-3.5 h-3.5" />
            Upload Short
          </button>
        </div>

        {/* Center Pause Indicator */}
        {paused && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-14 h-14 rounded-full bg-black/60 text-white flex items-center justify-center">
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </div>
          </div>
        )}

        {/* Right Side Engagement Rail */}
        <div className="absolute right-3 bottom-20 z-10 flex flex-col items-center gap-4 text-white">
          <button
            type="button"
            onClick={async () => {
              if (!currentUser) return onRequireAuth();
              await toggleVideoReaction(activeShort, currentUser, 'like');
            }}
            className="flex flex-col items-center gap-1"
          >
            <span
              className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md ${
                reaction === 'like' ? 'bg-rose-600 text-white' : 'bg-black/50 hover:bg-black/70'
              }`}
            >
              <ThumbsUp className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-mono tabular-nums">{formatCount(activeShort.likesCount)}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              if (!currentUser) return onRequireAuth();
              await toggleVideoReaction(activeShort, currentUser, 'dislike');
            }}
            className="flex flex-col items-center gap-1"
          >
            <span
              className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md ${
                reaction === 'dislike' ? 'bg-rose-600 text-white' : 'bg-black/50 hover:bg-black/70'
              }`}
            >
              <ThumbsDown className="w-5 h-5" />
            </span>
            <span className="text-[11px]">Dislike</span>
          </button>

          <button
            type="button"
            onClick={() => setShowComments(true)}
            className="flex flex-col items-center gap-1"
          >
            <span className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center backdrop-blur-md">
              <MessageCircle className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-mono tabular-nums">{formatCount(activeShort.commentsCount)}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              const url = `${window.location.origin}/?short=${activeShort.id}`;
              await navigator.clipboard?.writeText(url).catch(() => {});
              onToast('Short link copied');
            }}
            className="flex flex-col items-center gap-1"
          >
            <span className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center backdrop-blur-md">
              <Share2 className="w-5 h-5" />
            </span>
            <span className="text-[11px]">Share</span>
          </button>
        </div>

        {/* Bottom Metadata Overlay */}
        <div className="absolute bottom-0 left-0 right-16 p-4 bg-gradient-to-t from-black/90 via-black/50 to-transparent text-white space-y-2">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenChannel(activeShort.ownerId)}
              className="w-9 h-9 rounded-full overflow-hidden border border-white/30 shrink-0"
            >
              <img
                src={activeShort.channelAvatar}
                alt={activeShort.channelName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </button>
            <button
              type="button"
              onClick={() => onOpenChannel(activeShort.ownerId)}
              className="text-sm font-bold truncate hover:underline"
            >
              @{activeShort.channelName}
            </button>
            {currentUser?.uid !== activeShort.ownerId && (
              <button
                type="button"
                onClick={async () => {
                  if (!currentUser) return onRequireAuth();
                  const sub = await toggleChannelSubscription(currentUser, {
                    uid: activeShort.ownerId,
                    username: activeShort.channelName,
                    photoURL: activeShort.channelAvatar,
                  });
                  onToast(sub ? `Following ${activeShort.channelName}` : `Unfollowed ${activeShort.channelName}`);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                  isSubscribed ? 'bg-white/20 text-white' : 'bg-white text-zinc-900'
                }`}
              >
                {isSubscribed ? 'Following' : 'Follow'}
              </button>
            )}
          </div>

          <p className="text-sm font-semibold line-clamp-2">{activeShort.title}</p>
          {activeShort.description && (
            <p className="text-xs text-zinc-300 line-clamp-2">{activeShort.description}</p>
          )}
          <div className="flex items-center gap-1.5 text-xs text-zinc-200">
            <Music2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{activeShort.musicInfo || 'Original Audio'}</span>
          </div>
        </div>

        {/* Comments Slide-Up Drawer inside Short */}
        {showComments && (
          <div className="absolute inset-x-0 bottom-0 h-[62%] z-20 rounded-t-3xl bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 p-4 flex flex-col border-t border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <h3 className="text-sm font-bold tabular-nums">Comments ({comments.length})</h3>
              <button
                type="button"
                onClick={() => setShowComments(false)}
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-3">
              {comments.map((c) => (
                <div key={c.id} className="flex gap-2.5 text-xs">
                  <img
                    src={c.authorAvatar}
                    alt={c.authorName}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover shrink-0"
                  />
                  <div>
                    <p className="font-semibold">
                      {c.authorName} <span className="text-zinc-500 font-normal">{formatTimeAgo(c.createdAt)}</span>
                    </p>
                    <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">{c.text}</p>
                  </div>
                </div>
              ))}
              {comments.length === 0 && (
                <p className="text-xs text-zinc-500 text-center py-6">Be the first to comment.</p>
              )}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentUser) return onRequireAuth();
                if (!commentText.trim()) return;
                await addVideoComment(activeShort, currentUser, commentText);
                setCommentText('');
              }}
              className="flex gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800"
            >
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Add a comment..."
                className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs outline-none"
              />
              <button type="submit" className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold">
                Post
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Desktop Swipe Up / Down Controls */}
      <div className="hidden sm:flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={goPrev}
          disabled={activeIndex === 0}
          aria-label="Previous Short"
          className="w-11 h-11 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
        <span className="text-xs font-mono tabular-nums text-zinc-500">
          {activeIndex + 1}/{shorts.length}
        </span>
        <button
          type="button"
          onClick={goNext}
          disabled={activeIndex >= shorts.length - 1}
          aria-label="Next Short"
          className="w-11 h-11 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
