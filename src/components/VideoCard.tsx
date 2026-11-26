import React, { useState } from 'react';
import { Film, Play } from 'lucide-react';
import { formatDuration, formatTimeAgo, formatViews } from '../lib/firebase';
import { VideoItem } from '../types';

interface VideoCardProps {
  video: VideoItem;
  onSelect: (video: VideoItem) => void;
  onOpenChannel: (channelId: string) => void;
  progressSec?: number;
  compact?: boolean;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  video,
  onSelect,
  onOpenChannel,
  progressSec = 0,
  compact = false,
}) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const progressPct =
    video.durationSec > 0 && progressSec > 0
      ? Math.min(100, Math.round((progressSec / video.durationSec) * 100))
      : 0;

  return (
    <article className={`group flex ${compact ? 'gap-3' : 'flex-col gap-3'}`}>
      <button
        type="button"
        onClick={() => onSelect(video)}
        className={`relative overflow-hidden rounded-xl bg-zinc-200 dark:bg-zinc-900 shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
          compact ? 'w-40 aspect-video' : 'w-full aspect-video'
        }`}
      >
        {video.thumbnailUrl && !thumbFailed ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setThumbFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-900 to-black text-zinc-400 p-3">
            <Film className="w-7 h-7 mb-1.5 text-rose-500/80" />
            <span className="text-[11px] font-medium line-clamp-1 text-center">{video.title}</span>
          </div>
        )}

        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
          <span className="opacity-0 group-hover:opacity-100 transition-opacity w-10 h-10 rounded-full bg-black/75 text-white flex items-center justify-center">
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </span>
        </div>

        <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[11px] font-mono tabular-nums">
          {formatDuration(video.durationSec)}
        </span>

        {progressPct > 0 && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/25">
            <div className="h-full bg-rose-600" style={{ width: `${progressPct}%` }} />
          </div>
        )}
      </button>

      <div className="flex gap-3 min-w-0 flex-1">
        {!compact && (
          <button
            type="button"
            onClick={() => onOpenChannel(video.ownerId)}
            aria-label={`Open channel ${video.channelName}`}
            className="w-9 h-9 rounded-full overflow-hidden bg-zinc-200 dark:bg-zinc-800 shrink-0 mt-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            {video.channelAvatar && !avatarFailed ? (
              <img
                src={video.channelAvatar}
                alt={video.channelName}
                referrerPolicy="no-referrer"
                loading="lazy"
                onError={() => setAvatarFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="w-full h-full flex items-center justify-center text-xs font-bold text-zinc-700 dark:text-zinc-200">
                {video.channelName.slice(0, 1).toUpperCase()}
              </span>
            )}
          </button>
        )}

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onSelect(video)}
            className="text-left w-full focus-visible:outline-none"
          >
            <h3
              className={`font-semibold text-zinc-900 dark:text-zinc-100 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors leading-snug ${
                compact ? 'text-sm line-clamp-2' : 'text-[15px] line-clamp-2'
              }`}
            >
              {video.title}
            </h3>
          </button>

          <button
            type="button"
            onClick={() => onOpenChannel(video.ownerId)}
            className="mt-1 text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors block truncate"
          >
            {video.channelName}
          </button>

          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            <span>{formatViews(video.viewsCount)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatTimeAgo(video.createdAt)}</span>
            {video.visibility !== 'public' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="capitalize text-amber-600 dark:text-amber-400">{video.visibility}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
