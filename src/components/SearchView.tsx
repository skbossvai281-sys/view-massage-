import React, { useMemo, useState } from 'react';
import { PlaySquare, Search, SlidersHorizontal, TrendingUp, Users } from 'lucide-react';
import { formatCount } from '../lib/firebase';
import { UserPublic, VideoItem } from '../types';
import { VideoCard } from './VideoCard';

interface SearchViewProps {
  queryText: string;
  videos: VideoItem[];
  channels: UserPublic[];
  trendingTerms: string[];
  onRunSearch: (q: string) => void;
  onSelectVideo: (video: VideoItem) => void;
  onSelectShort: (shortId: string) => void;
  onOpenChannel: (channelId: string) => void;
}

type SearchTypeFilter = 'all' | 'video' | 'short' | 'channel';
type SearchSort = 'relevance' | 'date' | 'views';

export const SearchView: React.FC<SearchViewProps> = ({
  queryText,
  videos,
  channels,
  trendingTerms,
  onRunSearch,
  onSelectVideo,
  onSelectShort,
  onOpenChannel,
}) => {
  const [typeFilter, setTypeFilter] = useState<SearchTypeFilter>('all');
  const [sortBy, setSortBy] = useState<SearchSort>('relevance');

  const qLower = queryText.trim().toLowerCase();

  const matchedChannels = useMemo(() => {
    if (!qLower) return channels.slice(0, 6);
    return channels.filter(
      (c) =>
        c.username.toLowerCase().includes(qLower) ||
        c.handle.toLowerCase().includes(qLower) ||
        c.channelDescription.toLowerCase().includes(qLower)
    );
  }, [channels, qLower]);

  const matchedVideos = useMemo(() => {
    const scored = videos
      .map((v) => {
        if (typeFilter === 'video' && v.type !== 'video') return null;
        if (typeFilter === 'short' && v.type !== 'short') return null;
        if (!qLower) return { video: v, score: 1 };

        let score = 0;
        if (v.title.toLowerCase().includes(qLower)) score += 5;
        if (v.channelName.toLowerCase().includes(qLower)) score += 3;
        if (v.category.toLowerCase().includes(qLower)) score += 2;
        if (v.tags.some((t) => t.toLowerCase().includes(qLower))) score += 3;
        if (v.description.toLowerCase().includes(qLower)) score += 1;
        return score > 0 ? { video: v, score } : null;
      })
      .filter((x): x is { video: VideoItem; score: number } => Boolean(x));

    scored.sort((a, b) => {
      if (sortBy === 'views') return b.video.viewsCount - a.video.viewsCount;
      if (sortBy === 'date') {
        const ta = (a.video.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
        const tb = (b.video.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
        return tb - ta;
      }
      return b.score - a.score;
    });

    return scored.map((s) => s.video);
  }, [videos, typeFilter, sortBy, qLower]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">
            {queryText ? `Search results for "${queryText}"` : 'Explore & Search'}
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
            {matchedVideos.length} videos & shorts · {matchedChannels.length} channels
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900">
            {(['all', 'video', 'short', 'channel'] as SearchTypeFilter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setTypeFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize whitespace-nowrap ${
                  typeFilter === f ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm' : 'text-zinc-500'
                }`}
              >
                {f === 'all' ? 'All' : `${f}s`}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs">
            <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-500" />
            <select
              aria-label="Sort search results"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SearchSort)}
              className="bg-transparent outline-none font-medium"
            >
              <option value="relevance">Sort: Relevance</option>
              <option value="date">Sort: Upload Date</option>
              <option value="views">Sort: Most Viewed</option>
            </select>
          </div>
        </div>
      </div>

      {/* Trending Search Terms */}
      {trendingTerms.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-zinc-500">
            <TrendingUp className="w-3.5 h-3.5 text-rose-500" />
            Trending Searches:
          </span>
          {trendingTerms.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => onRunSearch(term)}
              className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 font-medium transition-colors"
            >
              {term}
            </button>
          ))}
        </div>
      )}

      {/* Matching Channels */}
      {(typeFilter === 'all' || typeFilter === 'channel') && matchedChannels.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Users className="w-4 h-4 text-rose-500" />
            Channels
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {matchedChannels.map((ch) => (
              <button
                key={ch.uid}
                type="button"
                onClick={() => onOpenChannel(ch.uid)}
                className="flex items-center gap-3 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-rose-500/50 text-left transition-colors bg-white dark:bg-zinc-900/30"
              >
                <img
                  src={ch.photoURL}
                  alt={ch.username}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover shrink-0 bg-zinc-800"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{ch.username}</p>
                  <p className="text-xs text-zinc-500 truncate">
                    @{ch.handle} · {formatCount(ch.subscriberCount)} subscribers
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Matching Videos & Shorts */}
      {typeFilter !== 'channel' && (
        <section className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {matchedVideos.map((v) =>
              v.type === 'short' ? (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onSelectShort(v.id)}
                  className="flex gap-3 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-left hover:border-rose-500/50 transition-colors"
                >
                  <div className="w-20 aspect-[9/16] rounded-xl overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center">
                    {v.thumbnailUrl ? (
                      <img src={v.thumbnailUrl} alt={v.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : (
                      <PlaySquare className="w-5 h-5 text-zinc-500" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <span className="text-[11px] font-semibold text-rose-500">Short</span>
                    <h3 className="text-sm font-bold line-clamp-2">{v.title}</h3>
                    <p className="text-xs text-zinc-500">{v.channelName}</p>
                  </div>
                </button>
              ) : (
                <VideoCard
                  key={v.id}
                  video={v}
                  onSelect={onSelectVideo}
                  onOpenChannel={onOpenChannel}
                />
              )
            )}
          </div>

          {matchedVideos.length === 0 && (
            <div className="py-16 text-center space-y-2 border border-zinc-200 dark:border-zinc-800 rounded-2xl">
              <Search className="w-8 h-8 text-zinc-400 mx-auto" />
              <p className="text-sm font-semibold">No matching videos or shorts found</p>
              <p className="text-xs text-zinc-500">Try different keywords or clear your active filter.</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
