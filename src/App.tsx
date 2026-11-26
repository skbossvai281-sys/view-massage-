import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Compass,
  Film,
  Flame,
  History,
  Home,
  LayoutDashboard,
  ListVideo,
  Menu,
  Mic,
  Moon,
  PlaySquare,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Sun,
  UserCircle2,
  Users,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  auth,
  db,
  formatViews,
  GENERATED_ASSETS,
  handleFirestoreError,
  OperationType,
  VIDEO_CATEGORIES,
} from './lib/firebase';
import {
  ensureUserProfile,
  saveSearchHistoryTerm,
  updateUserPrivateSettings,
} from './lib/firestoreApi';
import {
  ActiveView,
  NotificationItem,
  PlaylistItem,
  SubscriptionItem,
  ThemeMode,
  UserPrivate,
  UserPublic,
  VideoItem,
  WatchHistoryItem,
} from './types';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { ChannelView } from './components/ChannelView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LibraryAndPlaylistsView } from './components/LibraryAndPlaylistsView';
import { NotificationsPopover } from './components/NotificationsPopover';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { SearchView } from './components/SearchView';
import { ShortsFeed } from './components/ShortsFeed';
import { StudioView } from './components/StudioView';
import { UploadModal } from './components/UploadModal';
import { VideoCard } from './components/VideoCard';
import { VideoPlayerView } from './components/VideoPlayerView';

function VerveLogoMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true" className="shrink-0">
      <rect width="28" height="28" rx="8" fill="#E11D48" />
      <path d="M10.5 8.5L20 14L10.5 19.5V8.5Z" fill="#FFFFFF" />
    </svg>
  );
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [feedMode, setFeedMode] = useState<'recommended' | 'trending' | 'latest'>('recommended');
  const [selectedCategory, setSelectedCategory] = useState('All');

  // Auth & User State
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [privateSettings, setPrivateSettings] = useState<UserPrivate | null>(null);
  const [authErrorBanner, setAuthErrorBanner] = useState('');

  // Content Collections from Firestore
  const [publicVideos, setPublicVideos] = useState<VideoItem[]>([]);
  const [myOwnVideos, setMyOwnVideos] = useState<VideoItem[]>([]);
  const [channels, setChannels] = useState<UserPublic[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistItem[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);

  // Active Selection
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [activeShortId, setActiveShortId] = useState<string | undefined>(undefined);
  const [activeChannelId, setActiveChannelId] = useState<string>('');

  // Search State
  const [searchInput, setSearchInput] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);

  // Modals & Popovers
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadInitialMode, setUploadInitialMode] = useState<'video' | 'short'>('video');
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Infinite scroll & pull-to-refresh
  const [visibleLimit, setVisibleLimit] = useState(12);
  const [refreshTick, setRefreshTick] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);
  const pullStartYRef = useRef<number | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3200);
  };

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  const handleThemeSwitch = async (next: ThemeMode) => {
    setTheme(next);
    if (currentUser) {
      updateUserPrivateSettings(currentUser.uid, { themePreference: next }).catch(() => {});
    }
  };

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setAuthErrorBanner('');
      if (!fbUser) {
        setCurrentUser(null);
        setPrivateSettings(null);
        setAuthReady(true);
        return;
      }

      if (!fbUser.emailVerified) {
        setAuthErrorBanner('Please verify your email address via the link sent to your inbox to publish or comment.');
        setCurrentUser(null);
        setAuthReady(true);
        return;
      }

      try {
        const { profile, privateData } = await ensureUserProfile(fbUser);
        setCurrentUser(profile);
        setPrivateSettings(privateData);
        if (privateData.themePreference) setTheme(privateData.themePreference);
      } catch (err) {
        setAuthErrorBanner(err instanceof Error ? err.message : 'Unable to initialize profile.');
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  // Public Videos & Channels Real-Time Listeners
  useEffect(() => {
    setLoadingFeed(true);
    const vQuery = query(
      collection(db, 'videos'),
      where('visibility', '==', 'public'),
      where('status', '==', 'active'),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const unsubVideos = onSnapshot(
      vQuery,
      (snap) => {
        setPublicVideos(snap.docs.map((d) => d.data() as VideoItem));
        setLoadingFeed(false);
      },
      (err) => {
        setLoadingFeed(false);
        handleFirestoreError(err, OperationType.LIST, 'videos');
      }
    );

    const cQuery = query(
      collection(db, 'users'),
      where('isChannelCreated', '==', true),
      limit(60)
    );
    const unsubChannels = onSnapshot(
      cQuery,
      (snap) => setChannels(snap.docs.map((d) => d.data() as UserPublic)),
      () => {}
    );

    return () => {
      unsubVideos();
      unsubChannels();
    };
  }, [refreshTick]);

  // Authenticated User Private & Social Listeners
  useEffect(() => {
    if (!authReady || !currentUser) {
      setMyOwnVideos([]);
      setSubscriptions([]);
      setPlaylists([]);
      setWatchHistory([]);
      setNotifications([]);
      return;
    }

    const uid = currentUser.uid;
    const unsubs = [
      onSnapshot(
        query(collection(db, 'videos'), where('ownerId', '==', uid), orderBy('createdAt', 'desc')),
        (snap) => setMyOwnVideos(snap.docs.map((d) => d.data() as VideoItem)),
        () => {}
      ),
      onSnapshot(
        query(collection(db, 'subscriptions'), where('subscriberId', '==', uid)),
        (snap) => setSubscriptions(snap.docs.map((d) => d.data() as SubscriptionItem)),
        () => {}
      ),
      onSnapshot(
        query(collection(db, 'playlists'), where('ownerId', '==', uid)),
        (snap) => setPlaylists(snap.docs.map((d) => d.data() as PlaylistItem)),
        () => {}
      ),
      onSnapshot(
        query(collection(db, 'watchHistory'), where('userId', '==', uid), orderBy('updatedAt', 'desc'), limit(50)),
        (snap) => setWatchHistory(snap.docs.map((d) => d.data() as WatchHistoryItem)),
        () => {}
      ),
      onSnapshot(
        query(collection(db, 'notifications'), where('recipientId', '==', uid), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => setNotifications(snap.docs.map((d) => d.data() as NotificationItem)),
        () => {}
      ),
      onSnapshot(
        collection(db, 'users', uid, 'private'),
        (snap) => {
          const acc = snap.docs.find((d) => d.id === 'account');
          if (acc) setPrivateSettings(acc.data() as UserPrivate);
        },
        () => {}
      ),
    ];

    return () => unsubs.forEach((fn) => fn());
  }, [authReady, currentUser?.uid]);

  // Merge public videos and own private/unlisted videos cleanly
  const allAccessibleVideos = useMemo(() => {
    const map = new Map<string, VideoItem>();
    publicVideos.forEach((v) => map.set(v.id, v));
    myOwnVideos.forEach((v) => {
      if (v.status === 'active') map.set(v.id, v);
    });
    const blocked = new Set(privateSettings?.blockedUserIds || []);
    return Array.from(map.values()).filter((v) => !blocked.has(v.ownerId));
  }, [publicVideos, myOwnVideos, privateSettings]);

  // Deep link support (?v=id or ?short=id)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vId = params.get('v');
    const sId = params.get('short');
    if (vId && allAccessibleVideos.length > 0 && !activeVideo) {
      const found = allAccessibleVideos.find((v) => v.id === vId);
      if (found) {
        setActiveVideo(found);
        setActiveView('watch');
      }
    } else if (sId && allAccessibleVideos.length > 0) {
      setActiveShortId(sId);
      setActiveView('shorts');
    }
  }, [allAccessibleVideos]);

  // Infinite Scroll Observer
  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleLimit((prev) => prev + 12);
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [activeView, selectedCategory, feedMode]);

  const standardVideos = useMemo(() => {
    let list = allAccessibleVideos.filter((v) => v.type === 'video');
    if (selectedCategory !== 'All') {
      list = list.filter((v) => v.category === selectedCategory);
    }
    if (activeView === 'trending' || feedMode === 'trending') {
      return [...list].sort((a, b) => b.viewsCount + b.likesCount * 3 - (a.viewsCount + a.likesCount * 3));
    }
    if (feedMode === 'recommended') {
      return [...list].sort(
        (a, b) => b.likesCount * 2 + b.commentsCount * 3 + b.viewsCount - (a.likesCount * 2 + a.commentsCount * 3 + a.viewsCount)
      );
    }
    return list;
  }, [allAccessibleVideos, selectedCategory, activeView, feedMode]);

  const shortsList = useMemo(
    () => allAccessibleVideos.filter((v) => v.type === 'short'),
    [allAccessibleVideos]
  );

  const subscriptionFeedVideos = useMemo(() => {
    const subIds = new Set(subscriptions.map((s) => s.channelId));
    return allAccessibleVideos.filter((v) => subIds.has(v.ownerId));
  }, [allAccessibleVideos, subscriptions]);

  const continueWatchingItems = useMemo(() => {
    const map = new Map(allAccessibleVideos.map((v) => [v.id, v]));
    return watchHistory
      .filter((h) => h.progressSec > 2 && h.durationSec > 0 && h.progressSec < h.durationSec - 2)
      .map((h) => ({ history: h, video: map.get(h.videoId) }))
      .filter((x): x is { history: WatchHistoryItem; video: VideoItem } => Boolean(x.video))
      .slice(0, 6);
  }, [watchHistory, allAccessibleVideos]);

  const trendingSearchTerms = useMemo(() => {
    const counts = new Map<string, number>();
    allAccessibleVideos.forEach((v) => {
      counts.set(v.category, (counts.get(v.category) || 0) + 1);
      v.tags.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1));
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([term]) => term)
      .slice(0, 8);
  }, [allAccessibleVideos]);

  const searchSuggestions = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    const historyMatches = (privateSettings?.searchHistory || []).filter((h) =>
      q ? h.toLowerCase().includes(q) : true
    );
    const titleMatches = q
      ? allAccessibleVideos
          .filter((v) => v.title.toLowerCase().includes(q))
          .map((v) => v.title)
      : [];
    return Array.from(new Set([...historyMatches, ...titleMatches])).slice(0, 7);
  }, [searchInput, privateSettings, allAccessibleVideos]);

  const unreadNotifications = notifications.filter((n) => !n.isRead).length;
  const isAdmin =
    Boolean(auth.currentUser?.emailVerified) &&
    auth.currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const openVideoPlayer = (video: VideoItem) => {
    setActiveVideo(video);
    setActiveView('watch');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openChannelPage = (channelId: string) => {
    setActiveChannelId(channelId);
    setActiveView('channel');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const executeSearch = async (term: string) => {
    setSearchInput(term);
    setSubmittedSearch(term);
    setShowSuggestions(false);
    setActiveView('search');
    if (currentUser && term.trim()) {
      saveSearchHistoryTerm(currentUser.uid, privateSettings?.searchHistory || [], term).catch(() => {});
    }
  };

  const handleVoiceSearch = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      showToast('Voice search is not supported in this browser.');
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      start: () => void;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
    };
    recognition.lang = 'en-US';
    setVoiceListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || '';
      if (transcript) executeSearch(transcript);
    };
    recognition.onerror = () => {
      setVoiceListening(false);
      showToast('Voice recognition unavailable.');
    };
    recognition.onend = () => setVoiceListening(false);
    recognition.start();
  };

  const handleUploadTrigger = (mode: 'video' | 'short') => {
    if (!currentUser) {
      setShowAuthModal(true);
      return;
    }
    if (currentUser.isSuspended) {
      showToast('Your account is currently suspended from uploading.');
      return;
    }
    setUploadInitialMode(mode);
    setShowUploadModal(true);
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-white dark:bg-[#0A0A0B] text-zinc-900 dark:text-zinc-100">
        {/* Top Navigation Header */}
        <header className="sticky top-0 z-40 h-14 sm:h-16 px-3 sm:px-5 border-b border-zinc-200 dark:border-zinc-800/80 bg-white/90 dark:bg-[#0A0A0B]/90 backdrop-blur-md flex items-center justify-between gap-3">
          {/* Left: Menu & Brand */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((s) => !s)}
              aria-label="Toggle navigation sidebar"
              className="hidden md:flex min-w-[40px] min-h-[40px] items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('home');
                setSelectedCategory('All');
              }}
              className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
            >
              <VerveLogoMark />
              <span className="font-display text-lg font-extrabold tracking-tight">Verve</span>
            </button>
          </div>

          {/* Center: Search Bar + Suggestions + Voice Search */}
          <div className="relative flex-1 max-w-xl">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                executeSearch(searchInput);
              }}
              className="flex items-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/90 focus-within:border-rose-500 transition-colors"
            >
              <input
                type="search"
                value={searchInput}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => window.setTimeout(() => setShowSuggestions(false), 180)}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search videos, shorts, channels..."
                className="w-full bg-transparent px-3.5 py-2 text-sm outline-none"
              />
              <button
                type="button"
                onClick={handleVoiceSearch}
                aria-label="Voice search"
                className={`p-2 text-zinc-500 hover:text-zinc-900 dark:hover:text-white ${
                  voiceListening ? 'text-rose-500' : ''
                }`}
              >
                <Mic className="w-4 h-4" />
              </button>
              <button
                type="submit"
                aria-label="Submit search"
                className="px-3.5 py-2 border-l border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:text-rose-500"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>

            {showSuggestions && (searchSuggestions.length > 0 || trendingSearchTerms.length > 0) && (
              <div className="absolute left-0 right-0 top-12 z-50 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#141418] shadow-xl py-2">
                {searchSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onMouseDown={() => executeSearch(s)}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-left text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <History className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="truncate">{s}</span>
                  </button>
                ))}
                {searchSuggestions.length === 0 &&
                  trendingSearchTerms.slice(0, 5).map((term) => (
                    <button
                      key={term}
                      type="button"
                      onMouseDown={() => executeSearch(term)}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-left text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      <Flame className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span className="truncate">{term}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 relative">
            <button
              type="button"
              onClick={() => handleUploadTrigger('video')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Upload</span>
            </button>

            <button
              type="button"
              onClick={() => handleThemeSwitch(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle dark or light mode"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {currentUser && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowNotifications((v) => !v)}
                  aria-label="Open notifications"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 relative"
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotifications > 0 && (
                    <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadNotifications > 9 ? '9+' : unreadNotifications}
                    </span>
                  )}
                </button>
                <NotificationsPopover
                  open={showNotifications}
                  notifications={notifications}
                  onClose={() => setShowNotifications(false)}
                  onSelectVideoId={(vid) => {
                    const found = allAccessibleVideos.find((v) => v.id === vid);
                    if (found) {
                      if (found.type === 'short') {
                        setActiveShortId(found.id);
                        setActiveView('shorts');
                      } else {
                        openVideoPlayer(found);
                      }
                    }
                  }}
                  onSelectChannelId={(cid) => openChannelPage(cid)}
                />
              </div>
            )}

            {currentUser ? (
              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                aria-label="Open account settings"
                className="w-9 h-9 rounded-full overflow-hidden border border-zinc-300 dark:border-zinc-700 shrink-0"
              >
                <img
                  src={currentUser.photoURL || GENERATED_ASSETS.defaultAvatar}
                  alt={currentUser.username}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
              >
                <UserCircle2 className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </header>

        {authErrorBanner && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3">
            <span>{authErrorBanner}</span>
            <button
              type="button"
              onClick={() => setShowAuthModal(true)}
              className="font-semibold underline whitespace-nowrap"
            >
              Verify / Account
            </button>
          </div>
        )}

        {/* Main Workspace Body */}
        <div className="flex flex-1 min-h-0">
          {/* Desktop Sidebar */}
          {sidebarOpen && (
            <aside className="hidden md:flex flex-col w-56 shrink-0 border-r border-zinc-200 dark:border-zinc-800/80 p-3 space-y-6 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto">
              <nav className="space-y-1">
                {(
                  [
                    { id: 'home', label: 'Home', icon: Home },
                    { id: 'shorts', label: 'Shorts', icon: PlaySquare },
                    { id: 'trending', label: 'Trending', icon: Flame },
                    { id: 'subscriptions', label: 'Subscriptions', icon: Users },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveView(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        active
                          ? 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-white font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-rose-500' : ''}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1">
                <p className="px-3 pb-1 text-[11px] font-semibold text-zinc-400">You</p>
                {(
                  [
                    { id: 'library', label: 'Library & History', icon: History },
                    { id: 'playlists', label: 'Playlists', icon: ListVideo },
                    { id: 'studio', label: 'Creator Studio', icon: LayoutDashboard },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveView(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        active
                          ? 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-white font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-rose-500' : ''}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}

                {currentUser && (
                  <button
                    type="button"
                    onClick={() => openChannelPage(currentUser.uid)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      activeView === 'channel' && activeChannelId === currentUser.uid
                        ? 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-white font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                    }`}
                  >
                    <Compass className="w-4 h-4" />
                    <span>My Channel</span>
                  </button>
                )}

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveView('admin')}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      activeView === 'admin'
                        ? 'bg-rose-500/15 text-rose-500 font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                    }`}
                  >
                    <Shield className="w-4 h-4" />
                    <span>Admin Console</span>
                  </button>
                )}
              </div>

              {subscriptions.length > 0 && (
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <p className="px-3 text-[11px] font-semibold text-zinc-400">Subscriptions</p>
                  {subscriptions.slice(0, 8).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => openChannelPage(sub.channelId)}
                      className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-xs hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      <img
                        src={sub.channelAvatar}
                        alt={sub.channelName}
                        referrerPolicy="no-referrer"
                        className="w-5 h-5 rounded-full object-cover shrink-0"
                      />
                      <span className="truncate">{sub.channelName}</span>
                    </button>
                  ))}
                </div>
              )}
            </aside>
          )}

          {/* Main Content Viewport */}
          <main
            onTouchStart={(e) => {
              if (window.scrollY === 0) pullStartYRef.current = e.touches[0].clientY;
            }}
            onTouchMove={(e) => {
              if (pullStartYRef.current !== null && window.scrollY === 0) {
                const delta = e.touches[0].clientY - pullStartYRef.current;
                if (delta > 0 && delta < 110) setPullDistance(delta);
              }
            }}
            onTouchEnd={() => {
              if (pullDistance > 65) {
                setRefreshTick((t) => t + 1);
                showToast('Feed refreshed');
              }
              setPullDistance(0);
              pullStartYRef.current = null;
            }}
            className="flex-1 min-w-0 p-4 sm:p-6 pb-24 md:pb-10"
          >
            {pullDistance > 15 && (
              <div className="flex items-center justify-center py-2 text-xs text-rose-500 font-medium gap-1.5">
                <RefreshCw className={`w-3.5 h-3.5 ${pullDistance > 65 ? 'animate-spin' : ''}`} />
                <span>{pullDistance > 65 ? 'Release to refresh' : 'Pull to refresh'}</span>
              </div>
            )}

            {/* HOME & TRENDING FEED */}
            {(activeView === 'home' || activeView === 'trending') && (
              <div className="max-w-[1440px] mx-auto space-y-7">
                {/* Category Filter Rail & Feed Sort */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 flex-1">
                    {VIDEO_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          selectedCategory === cat
                            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                            : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {activeView === 'home' && (
                      <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900">
                        {(['recommended', 'trending', 'latest'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setFeedMode(m)}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize whitespace-nowrap ${
                              feedMode === m
                                ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                                : 'text-zinc-500'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRefreshTick((t) => t + 1);
                        showToast('Feed refreshed');
                      }}
                      aria-label="Refresh feed"
                      className="p-2 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Continue Watching Section */}
                {activeView === 'home' && continueWatchingItems.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-base font-bold tracking-tight">Continue Watching</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                      {continueWatchingItems.map(({ history, video }) => (
                        <VideoCard
                          key={history.id}
                          video={video}
                          progressSec={history.progressSec}
                          onSelect={openVideoPlayer}
                          onOpenChannel={openChannelPage}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Shorts Shelf on Home */}
                {activeView === 'home' && shortsList.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-bold tracking-tight flex items-center gap-2">
                        <PlaySquare className="w-4 h-4 text-rose-500" />
                        Shorts
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveShortId(shortsList[0]?.id);
                          setActiveView('shorts');
                        }}
                        className="text-xs font-semibold text-rose-500 hover:underline"
                      >
                        Watch All
                      </button>
                    </div>
                    <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                      {shortsList.slice(0, 10).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setActiveShortId(s.id);
                            setActiveView('shorts');
                          }}
                          className="w-40 shrink-0 text-left group space-y-2"
                        >
                          <div className="aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-200 dark:border-zinc-800 relative">
                            {s.thumbnailUrl ? (
                              <img
                                src={s.thumbnailUrl}
                                alt={s.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                              />
                            ) : (
                              <img
                                src={GENERATED_ASSETS.shortsBackdrop}
                                alt={s.title}
                                className="w-full h-full object-cover opacity-70"
                              />
                            )}
                          </div>
                          <div>
                            <p className="text-xs font-semibold line-clamp-2 group-hover:text-rose-500">{s.title}</p>
                            <p className="text-[11px] text-zinc-500 tabular-nums">{formatViews(s.viewsCount)}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Main Video Grid */}
                {loadingFeed ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <div key={i} className="space-y-3 animate-pulse">
                        <div className="aspect-video rounded-xl bg-zinc-200 dark:bg-zinc-800" />
                        <div className="flex gap-3">
                          <div className="w-9 h-9 rounded-full bg-zinc-200 dark:bg-zinc-800 shrink-0" />
                          <div className="flex-1 space-y-2">
                            <div className="h-4 bg-zinc-200 dark:bg-zinc-800 rounded w-5/6" />
                            <div className="h-3 bg-zinc-200 dark:bg-zinc-800 rounded w-1/2" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : standardVideos.length > 0 ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                      {standardVideos.slice(0, visibleLimit).map((video) => {
                        const hist = watchHistory.find((h) => h.videoId === video.id);
                        return (
                          <VideoCard
                            key={video.id}
                            video={video}
                            progressSec={hist?.progressSec || 0}
                            onSelect={openVideoPlayer}
                            onOpenChannel={openChannelPage}
                          />
                        );
                      })}
                    </div>
                    <div ref={loadMoreRef} className="h-6" />
                  </>
                ) : (
                  /* Empty State when no videos match or database is fresh */
                  <div className="rounded-3xl border border-zinc-200 dark:border-zinc-800 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch bg-zinc-50 dark:bg-zinc-900/40">
                    <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-center space-y-4">
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ textWrap: 'balance' }}>
                        Publish your first video or Short to Verve
                      </h1>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-xl leading-relaxed">
                        Upload directly from your device gallery, record live with your camera, or render a quick motion clip in the studio. Every upload streams smoothly with adaptive range delivery, comments, playlists, and real-time analytics.
                      </p>
                      <div className="flex flex-wrap items-center gap-3 pt-2">
                        <button
                          type="button"
                          onClick={() => handleUploadTrigger('video')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold"
                        >
                          <Film className="w-4 h-4" />
                          Upload Video
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUploadTrigger('short')}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          <Sparkles className="w-4 h-4 text-rose-500" />
                          Create Short
                        </button>
                      </div>
                    </div>
                    <div className="lg:col-span-5 min-h-[220px]">
                      <img
                        src={GENERATED_ASSETS.studioHero}
                        alt="Creator editing desk"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SHORTS VERTICAL FEED */}
            {activeView === 'shorts' && (
              <ShortsFeed
                shorts={shortsList}
                initialShortId={activeShortId}
                currentUser={currentUser}
                onOpenChannel={openChannelPage}
                onUploadShort={() => handleUploadTrigger('short')}
                onRequireAuth={() => setShowAuthModal(true)}
                onToast={showToast}
              />
            )}

            {/* SUBSCRIPTIONS FEED */}
            {activeView === 'subscriptions' && (
              <div className="max-w-7xl mx-auto space-y-6">
                <h1 className="text-2xl font-bold tracking-tight">Subscriptions</h1>
                {!currentUser ? (
                  <div className="py-16 text-center space-y-4">
                    <p className="text-sm text-zinc-500">Sign in to see the latest uploads from channels you follow.</p>
                    <button
                      type="button"
                      onClick={() => setShowAuthModal(true)}
                      className="px-5 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-semibold"
                    >
                      Sign In
                    </button>
                  </div>
                ) : subscriptionFeedVideos.length === 0 ? (
                  <p className="py-12 text-center text-sm text-zinc-500">
                    No uploads from your subscribed channels yet. Explore the Home feed and subscribe to creators!
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                    {subscriptionFeedVideos.map((v) => (
                      <VideoCard
                        key={v.id}
                        video={v}
                        onSelect={(vid) =>
                          vid.type === 'short'
                            ? (setActiveShortId(vid.id), setActiveView('shorts'))
                            : openVideoPlayer(vid)
                        }
                        onOpenChannel={openChannelPage}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* VIDEO PLAYER VIEW */}
            {activeView === 'watch' && activeVideo && (
              <VideoPlayerView
                video={activeVideo}
                relatedVideos={allAccessibleVideos.filter((v) => v.id !== activeVideo.id && v.type === 'video')}
                currentUser={currentUser}
                privateSettings={privateSettings}
                playlists={playlists}
                watchHistory={watchHistory}
                lowNetworkMode={Boolean(privateSettings?.lowNetworkMode)}
                onSelectVideo={openVideoPlayer}
                onOpenChannel={openChannelPage}
                onRequireAuth={() => setShowAuthModal(true)}
                onToast={showToast}
              />
            )}

            {/* CHANNEL PAGE */}
            {activeView === 'channel' && activeChannelId && (
              <ChannelView
                channelId={activeChannelId}
                currentUser={currentUser}
                allVideos={allAccessibleVideos}
                onSelectVideo={openVideoPlayer}
                onSelectShort={(sid) => {
                  setActiveShortId(sid);
                  setActiveView('shorts');
                }}
                onOpenStudio={() => setActiveView('studio')}
                onRequireAuth={() => setShowAuthModal(true)}
                onToast={showToast}
              />
            )}

            {/* LIBRARY & PLAYLISTS */}
            {(activeView === 'library' || activeView === 'playlists') && (
              <LibraryAndPlaylistsView
                mode={activeView}
                currentUser={currentUser}
                allVideos={allAccessibleVideos}
                playlists={playlists}
                watchHistory={watchHistory}
                onSelectVideo={(vid) =>
                  vid.type === 'short'
                    ? (setActiveShortId(vid.id), setActiveView('shorts'))
                    : openVideoPlayer(vid)
                }
                onOpenChannel={openChannelPage}
                onRequireAuth={() => setShowAuthModal(true)}
                onToast={showToast}
              />
            )}

            {/* CREATOR STUDIO */}
            {activeView === 'studio' && (
              <StudioView
                currentUser={currentUser}
                myVideos={myOwnVideos}
                onUploadClick={() => handleUploadTrigger('video')}
                onSelectVideo={(vid) =>
                  vid.type === 'short'
                    ? (setActiveShortId(vid.id), setActiveView('shorts'))
                    : openVideoPlayer(vid)
                }
                onRequireAuth={() => setShowAuthModal(true)}
                onToast={showToast}
              />
            )}

            {/* ADMIN DASHBOARD */}
            {activeView === 'admin' && (
              <AdminDashboard
                currentUser={currentUser}
                onRequireAuth={() => setShowAuthModal(true)}
                onToast={showToast}
              />
            )}

            {/* SEARCH RESULTS */}
            {activeView === 'search' && (
              <SearchView
                queryText={submittedSearch}
                videos={allAccessibleVideos}
                channels={channels}
                trendingTerms={trendingSearchTerms}
                onRunSearch={executeSearch}
                onSelectVideo={openVideoPlayer}
                onSelectShort={(sid) => {
                  setActiveShortId(sid);
                  setActiveView('shorts');
                }}
                onOpenChannel={openChannelPage}
              />
            )}
          </main>
        </div>

        {/* Mobile Bottom Tab Bar (under 15% viewport height cap) */}
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 dark:bg-[#0A0A0B]/95 backdrop-blur-md border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => setActiveView('home')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeView === 'home' ? 'text-rose-500' : 'text-zinc-500'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('shorts')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeView === 'shorts' ? 'text-rose-500' : 'text-zinc-500'
            }`}
          >
            <PlaySquare className="w-5 h-5" />
            <span>Shorts</span>
          </button>

          <button
            type="button"
            onClick={() => handleUploadTrigger('video')}
            aria-label="Upload video"
            className="flex items-center justify-center"
          >
            <span className="w-10 h-10 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-md">
              <Plus className="w-5 h-5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('library')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeView === 'library' ? 'text-rose-500' : 'text-zinc-500'
            }`}
          >
            <History className="w-5 h-5" />
            <span>Library</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('studio')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeView === 'studio' ? 'text-rose-500' : 'text-zinc-500'
            }`}
          >
            <LayoutDashboard className="w-5 h-5" />
            <span>Studio</span>
          </button>
        </nav>

        {/* Modals */}
        <AuthModal
          open={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          onSuccess={showToast}
        />

        <UploadModal
          open={showUploadModal}
          initialMode={uploadInitialMode}
          currentUser={currentUser}
          onClose={() => setShowUploadModal(false)}
          onPublished={(video) => {
            showToast(`Published "${video.title}"`);
            if (video.type === 'short') {
              setActiveShortId(video.id);
              setActiveView('shorts');
            } else {
              openVideoPlayer(video);
            }
          }}
        />

        <ProfileSettingsModal
          open={showSettingsModal}
          currentUser={currentUser}
          privateSettings={privateSettings}
          theme={theme}
          onThemeChange={handleThemeSwitch}
          onClose={() => setShowSettingsModal(false)}
          onToast={showToast}
        />

        {/* Toast Notification */}
        {toastMsg && (
          <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-semibold shadow-xl">
            {toastMsg}
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
