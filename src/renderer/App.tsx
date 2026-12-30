import { useCallback, useEffect, useMemo, useState } from 'react';
import { Maximize2, Pause, PictureInPicture2, Play, X } from 'lucide-react';
import type {
  AppRuntimeInfo,
  AppSettings,
  CreateProfileInput,
  FolderBrowseResult,
  MetadataEnrichmentProgress,
  NavSection,
  PlaybackState,
  PlaylistDetail,
  PlaylistSummary,
  ScanProgress,
  SettingsUpdateInput,
  UiPreferences,
  UpdateProfileInput,
  UserProfile,
  VideoRecord,
  VirtualLibraryOverview,
} from '@shared/types';
import { MetadataMatchModal } from './components/MetadataMatchModal';
import { ProfileGateModal } from './components/ProfileGateModal';
import { TopNav } from './components/TopNav';
import { VideoCard } from './components/VideoCard';
import { VideoDetailModal } from './components/VideoDetailModal';
import { ContinueWatchingPage } from './pages/ContinueWatchingPage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { PlaylistsPage } from './pages/PlaylistsPage';
import { SettingsPage, type SettingsTab } from './pages/SettingsPage';
import { applyUiTheme, DEFAULT_UI_PREFERENCES } from './utils/theme';

export function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [info, setInfo] = useState<AppRuntimeInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [activeProfile, setActiveProfile] = useState<UserProfile | null>(null);
  const [showProfileGate, setShowProfileGate] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [continueWatching, setContinueWatching] = useState<VideoRecord[]>([]);
  const [completedVideos, setCompletedVideos] = useState<VideoRecord[]>([]);
  const [virtualLibrary, setVirtualLibrary] = useState<VirtualLibraryOverview | null>(null);
  const [selectedSeriesKey, setSelectedSeriesKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentFolderRel, setCurrentFolderRel] = useState('');
  const [folderData, setFolderData] = useState<FolderBrowseResult | null>(null);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<number | null>(null);
  const [selectedPlaylist, setSelectedPlaylist] = useState<PlaylistDetail | null>(null);
  const [detailVideo, setDetailVideo] = useState<VideoRecord | null>(null);
  const [matchModalTarget, setMatchModalTarget] = useState<{
    video: VideoRecord;
    seriesKey?: string | null;
    seriesTitle?: string | null;
  } | null>(null);
  const [metadataProgress, setMetadataProgress] = useState<MetadataEnrichmentProgress | null>(null);
  const [playbackState, setPlaybackState] = useState<PlaybackState | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playbackErrorToast, setPlaybackErrorToast] = useState<string | null>(null);

  const ambiguousVideos = useMemo(
    () => videos.filter((v) => v.enriched?.matchStatus === 'ambiguous'),
    [videos]
  );

  const uiPrefs: UiPreferences = useMemo(
    () =>
      settings
        ? {
            showFileInfoTags: settings.showFileInfoTags,
            showDurationBadges: settings.showDurationBadges,
            showCardActionBar: settings.showCardActionBar,
            showMediaTypeBadges: settings.showMediaTypeBadges,
            showRatingsAndYear: settings.showRatingsAndYear,
            accentColor: settings.accentColor,
            cardDensity: settings.cardDensity,
          }
        : DEFAULT_UI_PREFERENCES,
    [settings]
  );

  useEffect(() => {
    applyUiTheme(uiPrefs.accentColor, uiPrefs.cardDensity);
  }, [uiPrefs.accentColor, uiPrefs.cardDensity]);

  const refreshLibraryData = useCallback(
    async (query: string, folderRel: string, playlistId: number | null) => {
      const [allVids, cw, completed, folder, virtualView, allPlaylists, activePl] =
        await Promise.all([
          window.myVideosApi.getVideos(query),
          window.myVideosApi.getContinueWatching(),
          window.myVideosApi.getCompletedVideos(),
          window.myVideosApi.browseFolder(folderRel),
          window.myVideosApi.getVirtualLibrary(),
          window.myVideosApi.listPlaylists(),
          playlistId !== null ? window.myVideosApi.getPlaylistDetail(playlistId) : Promise.resolve(null),
        ]);
      setVideos(allVids);
      setContinueWatching(cw);
      setCompletedVideos(completed);
      setFolderData(folder);
      setCurrentFolderRel(folder.currentRelativePath);
      setVirtualLibrary(virtualView);
      setPlaylists(allPlaylists);
      setSelectedPlaylist(activePl);
      setDetailVideo((prev) => (prev ? allVids.find((v) => v.id === prev.id) ?? prev : null));
    },
    []
  );

  const triggerScan = useCallback(async () => {
    const progress = await window.myVideosApi.scanLibrary();
    setScanProgress(progress);
    await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
  }, [currentFolderRel, refreshLibraryData, searchQuery, selectedPlaylistId]);

  useEffect(() => {
    const unsubProgress = window.myVideosApi.onScanProgress((progress) => {
      setScanProgress(progress);
    });
    const unsubMetaProgress = window.myVideosApi.onMetadataProgress((progress) => {
      setMetadataProgress(progress);
    });
    const unsubPlayback = window.myVideosApi.onPlaybackState((pb) => {
      setPlaybackState(pb);
      setIsFullscreen(pb.isFullscreen);
    });

    void (async () => {
      const [
        runtimeInfo,
        currentSettings,
        allProfiles,
        currentProfile,
        fullscreenState,
        currentScan,
        currentMeta,
        currentPlayback,
      ] = await Promise.all([
        window.myVideosApi.getAppInfo(),
        window.myVideosApi.getSettings(),
        window.myVideosApi.listProfiles(),
        window.myVideosApi.getActiveProfile(),
        window.myVideosApi.isFullscreen(),
        window.myVideosApi.getScanProgress(),
        window.myVideosApi.getMetadataProgress(),
        window.myVideosApi.getPlaybackState(),
      ]);
      setInfo(runtimeInfo);
      setSettings(currentSettings);
      setProfiles(allProfiles);
      setActiveProfile(currentProfile);
      setShowProfileGate(currentSettings.askProfileOnLaunch);
      setPlaybackState(currentPlayback);
      setIsFullscreen(fullscreenState);
      setScanProgress(currentScan);
      setMetadataProgress(currentMeta);
      await refreshLibraryData('', '', null);
      if (currentSettings.autoScanOnLaunch) {
        await window.myVideosApi.scanLibrary();
        await refreshLibraryData('', '', null);
      }
    })();

    return () => {
      unsubProgress();
      unsubMetaProgress();
      unsubPlayback();
    };
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return window.myVideosApi.onLibraryUpdated(() => {
      void refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
    });
  }, [currentFolderRel, refreshLibraryData, searchQuery, selectedPlaylistId]);

  useEffect(() => {
    void (async () => {
      const list = await window.myVideosApi.getVideos(searchQuery);
      setVideos(list);
    })();
  }, [searchQuery]);

  const handleSelectFolder = useCallback(async (relPath: string) => {
    const res = await window.myVideosApi.browseFolder(relPath);
    setFolderData(res);
    setCurrentFolderRel(res.currentRelativePath);
  }, []);

  const handleSelectPlaylist = useCallback(async (playlistId: number | null) => {
    setSelectedPlaylistId(playlistId);
    if (playlistId === null) {
      setSelectedPlaylist(null);
      return;
    }
    const detail = await window.myVideosApi.getPlaylistDetail(playlistId);
    setSelectedPlaylist(detail);
  }, []);

  const handleChooseLibraryFolder = useCallback(async () => {
    const res = await window.myVideosApi.chooseLibraryFolder();
    setSettings(res.settings);
    if (!res.canceled) {
      const nextInfo = await window.myVideosApi.getAppInfo();
      setInfo(nextInfo);
      setCurrentFolderRel('');
      await refreshLibraryData(searchQuery, '', selectedPlaylistId);
    }
  }, [refreshLibraryData, searchQuery, selectedPlaylistId]);

  const refreshProfiles = useCallback(async () => {
    const [allProfiles, current] = await Promise.all([
      window.myVideosApi.listProfiles(),
      window.myVideosApi.getActiveProfile(),
    ]);
    setProfiles(allProfiles);
    setActiveProfile(current);
  }, []);

  const handleSwitchProfile = useCallback(
    async (profileId: number) => {
      const switched = await window.myVideosApi.switchProfile(profileId);
      setActiveProfile(switched);
      setShowProfileGate(false);
      setSelectedPlaylistId(null);
      setSelectedPlaylist(null);
      const allProfiles = await window.myVideosApi.listProfiles();
      setProfiles(allProfiles);
      await refreshLibraryData(searchQuery, currentFolderRel, null);
    },
    [currentFolderRel, refreshLibraryData, searchQuery]
  );

  const handleCreateProfile = useCallback(
    async (input: CreateProfileInput) => {
      await window.myVideosApi.createProfile(input);
      await refreshProfiles();
    },
    [refreshProfiles]
  );

  const handleUpdateProfile = useCallback(
    async (input: UpdateProfileInput) => {
      await window.myVideosApi.updateProfile(input);
      await refreshProfiles();
    },
    [refreshProfiles]
  );

  const handleDeleteProfile = useCallback(
    async (profileId: number) => {
      await window.myVideosApi.deleteProfile(profileId);
      setSelectedPlaylistId(null);
      setSelectedPlaylist(null);
      await refreshProfiles();
      await refreshLibraryData(searchQuery, currentFolderRel, null);
    },
    [currentFolderRel, refreshLibraryData, refreshProfiles, searchQuery]
  );

  const handleUpdateSettings = useCallback(
    async (patch: SettingsUpdateInput) => {
      const updated = await window.myVideosApi.updateSettings(patch);
      setSettings(updated);
      await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
    },
    [currentFolderRel, refreshLibraryData, searchQuery, selectedPlaylistId]
  );

  const handleEnrichMetadata = useCallback(
    async (forceRefresh = false) => {
      const prog = await window.myVideosApi.enrichMetadata(forceRefresh);
      setMetadataProgress(prog);
      await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
    },
    [currentFolderRel, refreshLibraryData, searchQuery, selectedPlaylistId]
  );

  const handleClearAllMetadata = useCallback(async () => {
    await window.myVideosApi.clearAllMetadata();
    const prog = await window.myVideosApi.getMetadataProgress();
    setMetadataProgress(prog);
    await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
  }, [currentFolderRel, refreshLibraryData, searchQuery, selectedPlaylistId]);

  const handlePlayVideo = useCallback(
    async (
      video: VideoRecord,
      queue?: VideoRecord[],
      playlistId: number | null = null,
      restart = false,
      pip = false
    ) => {
      setDetailVideo(null);
      setPlaybackErrorToast(null);
      const queueList = queue && queue.length > 0 ? queue : videos.length > 0 ? videos : [video];
      try {
        await window.myVideosApi.playVideo({
          videoId: video.id,
          queueVideoIds: queueList.map((v) => v.id),
          playlistId,
          restart,
          pip,
        });
      } catch (err) {
        setPlaybackErrorToast(
          err instanceof Error ? err.message : 'Unable to start playback for this file.'
        );
      }
    },
    [videos]
  );

  const isIndexing =
    scanProgress?.phase === 'scanning' ||
    scanProgress?.phase === 'probing' ||
    scanProgress?.phase === 'thumbnails';

  return (
    <div className="app-shell">
      <TopNav
        activeSection={activeSection}
        onSelectSection={(sec) => {
          setActiveSection(sec);
          if (searchQuery.trim()) {
            setSearchQuery('');
          }
          if (sec === 'settings' && settingsTab === 'folders') {
            void handleSelectFolder(currentFolderRel);
          }
        }}
        searchQuery={searchQuery}
        onSearchChange={(q) => setSearchQuery(q)}
        scanProgress={scanProgress}
        onRescan={() => void triggerScan()}
        isFullscreen={isFullscreen}
        onToggleFullscreen={async () => {
          const next = await window.myVideosApi.toggleFullscreen();
          setIsFullscreen(next);
        }}
        continueWatchingCount={continueWatching.length}
        profiles={profiles}
        activeProfile={activeProfile}
        onSwitchProfile={(id) => void handleSwitchProfile(id)}
        onOpenProfileGate={() => setShowProfileGate(true)}
        onManageProfiles={() => {
          setSettingsTab('profiles');
          setActiveSection('settings');
        }}
      />

        {isIndexing && scanProgress?.message && (
        <div
          style={{
            padding: '9px 32px',
            background: 'rgba(229, 9, 20, 0.14)',
            borderBottom: '1px solid rgba(229, 9, 20, 0.35)',
            fontSize: 13,
            color: '#ffd1d4',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span>{scanProgress.message}</span>
          {scanProgress.currentFile && (
            <span style={{ opacity: 0.78, fontSize: 12 }}>{scanProgress.currentFile}</span>
          )}
        </div>
      )}

      {metadataProgress?.phase === 'enriching' && (
        <div
          style={{
            padding: '9px 32px',
            background: 'rgba(229, 9, 20, 0.12)',
            borderBottom: '1px solid rgba(229, 9, 20, 0.35)',
            fontSize: 13,
            color: '#ffd1d4',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span>
            Enriching metadata ({metadataProgress.processedCount}/{metadataProgress.totalCount})
          </span>
          {metadataProgress.currentFile && (
            <span style={{ opacity: 0.78, fontSize: 12 }}>{metadataProgress.currentFile}</span>
          )}
        </div>
      )}

      {playbackErrorToast && (
        <div
          style={{
            padding: '10px 32px',
            background: 'rgba(229, 9, 20, 0.2)',
            borderBottom: '1px solid rgba(229, 9, 20, 0.5)',
            fontSize: 13.5,
            color: '#ffd1d4',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span>{playbackErrorToast}</span>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => setPlaybackErrorToast(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {playbackState?.isOpen && playbackState.isPip && playbackState.video && (
        <div
          style={{
            padding: '9px 32px',
            background: 'rgba(229, 9, 20, 0.14)',
            borderBottom: '1px solid rgba(229, 9, 20, 0.35)',
            fontSize: 13,
            color: '#fff',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <PictureInPicture2 size={15} color="#e50914" />
            <span>
              <strong>Playing in Picture-in-Picture:</strong>{' '}
              {playbackState.video.enriched?.officialTitle || playbackState.video.title}
              {playbackState.activeSubtitleId !== null ? ' (Subtitles On)' : ''}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => void window.myVideosApi.togglePause()}
            >
              {playbackState.isPlaying ? <Pause size={13} /> : <Play size={13} />}
              {playbackState.isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => void window.myVideosApi.exitPip()}
            >
              <Maximize2 size={13} />
              Back to Player Window
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '4px 8px', fontSize: 12 }}
              onClick={() => void window.myVideosApi.closePlayer()}
              title="Close Player"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      <main className="main-content">
        {searchQuery.trim() ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h1 className="section-title" style={{ fontSize: 26 }}>
                  Search Results for &ldquo;{searchQuery.trim()}&rdquo;
                </h1>
                <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                  {videos.length} matching {videos.length === 1 ? 'video' : 'videos'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSearchQuery('')}
              >
                Clear Search
              </button>
            </div>
            {videos.length === 0 ? (
              <div
                style={{
                  padding: 48,
                  textAlign: 'center',
                  background: 'var(--bg-card)',
                  borderRadius: 14,
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                No matching videos found.
              </div>
            ) : (
              <div className="video-grid">
                {videos.map((video) => (
                  <VideoCard
                    key={video.id}
                    video={video}
                    uiPrefs={uiPrefs}
                    onOpenDetails={setDetailVideo}
                    onPlay={(v) => void handlePlayVideo(v, videos)}
                    onAddToPlaylist={setDetailVideo}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
        <>
        {activeSection === 'home' && (
          <HomePage
            videos={videos}
            continueWatching={continueWatching}
            virtualLibrary={virtualLibrary}
            uiPrefs={uiPrefs}
            onNavigate={(sec) => {
              if (sec === 'library') setSelectedSeriesKey(null);
              setActiveSection(sec);
            }}
            onOpenFolders={() => {
              setSettingsTab('folders');
              setActiveSection('settings');
              void handleSelectFolder(currentFolderRel);
            }}
            onOpenSeries={(key) => {
              setSelectedSeriesKey(key);
              setActiveSection('library');
            }}
            onOpenDetails={setDetailVideo}
            onAddToPlaylist={setDetailVideo}
            onPlay={(v) => void handlePlayVideo(v)}
          />
        )}

        {activeSection === 'library' && (
          <LibraryPage
            library={virtualLibrary}
            allVideos={videos}
            uiPrefs={uiPrefs}
            selectedSeriesKey={selectedSeriesKey}
            onSelectSeriesKey={setSelectedSeriesKey}
            onOpenDetails={setDetailVideo}
            onAddToPlaylist={setDetailVideo}
            onPlay={(v, queue, playlistId, restart) =>
              void handlePlayVideo(v, queue, playlistId, restart)
            }
            onEnrichMetadata={() => handleEnrichMetadata(false)}
            onOpenMatchForSeries={(video, series) =>
              setMatchModalTarget({
                video,
                seriesKey: series.seriesKey,
                seriesTitle: series.folderTitle || series.title,
              })
            }
            onRefreshVideoMetadata={async (videoId) => {
              const prog = await window.myVideosApi.refreshVideoMetadata(videoId);
              setMetadataProgress(prog);
              await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
            }}
            onUpdateOrganization={async (req) => {
              await window.myVideosApi.updateVideoOrganization(req);
              await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
            }}
          />
        )}

        {activeSection === 'continue-watching' && (
          <ContinueWatchingPage
            continueWatching={continueWatching}
            completedVideos={completedVideos}
            uiPrefs={uiPrefs}
            onOpenDetails={setDetailVideo}
            onAddToPlaylist={setDetailVideo}
            onPlay={(v) => void handlePlayVideo(v, continueWatching)}
            onRemoveContinueWatching={async (v) => {
              await window.myVideosApi.removeFromContinueWatching(v.id);
              await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
            }}
            onReplayCompleted={async (v) => {
              await handlePlayVideo(v, [v], null, true);
            }}
          />
        )}

        {activeSection === 'playlists' && (
          <PlaylistsPage
            playlists={playlists}
            selectedPlaylist={selectedPlaylist}
            allVideos={videos}
            uiPrefs={uiPrefs}
            onSelectPlaylist={(id) => void handleSelectPlaylist(id)}
            onCreatePlaylist={async (name) => {
              const created = await window.myVideosApi.createPlaylist(name);
              await refreshLibraryData(searchQuery, currentFolderRel, created.id);
              setSelectedPlaylistId(created.id);
            }}
            onRenamePlaylist={async (id, name) => {
              await window.myVideosApi.renamePlaylist(id, name);
              await refreshLibraryData(searchQuery, currentFolderRel, id);
            }}
            onDeletePlaylist={async (id) => {
              await window.myVideosApi.deletePlaylist(id);
              setSelectedPlaylistId(null);
              setSelectedPlaylist(null);
              await refreshLibraryData(searchQuery, currentFolderRel, null);
            }}
            onAddVideos={async (playlistId, videoIds) => {
              await window.myVideosApi.addVideosToPlaylist(playlistId, videoIds);
              await refreshLibraryData(searchQuery, currentFolderRel, playlistId);
            }}
            onRemoveItem={async (playlistId, itemId) => {
              await window.myVideosApi.removePlaylistItem(playlistId, itemId);
              await refreshLibraryData(searchQuery, currentFolderRel, playlistId);
            }}
            onReorderItems={async (playlistId, orderedItemIds) => {
              await window.myVideosApi.reorderPlaylistItems(playlistId, orderedItemIds);
              await refreshLibraryData(searchQuery, currentFolderRel, playlistId);
            }}
            onPlayPlaylist={(pl, startIndex = 0) => {
              const queue = pl.items.map((i) => i.video);
              const startVideo = queue[startIndex] ?? queue[0];
              if (startVideo) {
                void handlePlayVideo(startVideo, queue, pl.id);
              }
            }}
          />
        )}

        {activeSection === 'settings' && (
          <SettingsPage
            info={info}
            settings={settings}
            uiPrefs={uiPrefs}
            profiles={profiles}
            activeProfile={activeProfile}
            activeTab={settingsTab}
            onSelectTab={(tab) => {
              setSettingsTab(tab);
              if (tab === 'folders') {
                void handleSelectFolder(currentFolderRel);
              }
            }}
            folderData={folderData}
            onSelectFolder={(rel) => void handleSelectFolder(rel)}
            onOpenDetails={setDetailVideo}
            onAddToPlaylist={setDetailVideo}
            onPlayVideo={(v, queue) => void handlePlayVideo(v, queue)}
            scanProgress={scanProgress}
            metadataProgress={metadataProgress}
            ambiguousVideos={ambiguousVideos}
            onChooseLibraryFolder={handleChooseLibraryFolder}
            onUpdateSettings={handleUpdateSettings}
            onSwitchProfile={handleSwitchProfile}
            onCreateProfile={handleCreateProfile}
            onUpdateProfile={handleUpdateProfile}
            onDeleteProfile={handleDeleteProfile}
            onOpenProfileGate={() => setShowProfileGate(true)}
            onRescan={triggerScan}
            onRegenerateThumbnails={async () => {
              await window.myVideosApi.regenerateThumbnails();
              await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
            }}
            onEnrichMetadata={handleEnrichMetadata}
            onClearAllMetadata={handleClearAllMetadata}
            onReviewAmbiguous={(video) =>
              setMatchModalTarget({
                video,
                seriesKey: video.enriched?.virtualSeriesKey ?? null,
                seriesTitle: video.enriched?.virtualSeriesTitle ?? null,
              })
            }
          />
        )}
        </>
        )}
      </main>

      {detailVideo && (
        <VideoDetailModal
          video={detailVideo}
          playlists={playlists}
          uiPrefs={uiPrefs}
          onClose={() => setDetailVideo(null)}
          onPlay={(v, restart, pip) =>
            void handlePlayVideo(v, videos, null, Boolean(restart), Boolean(pip))
          }
          onAddToPlaylist={async (playlistId, videoId) => {
            await window.myVideosApi.addVideosToPlaylist(playlistId, [videoId]);
            await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
          }}
          onCreatePlaylistWithVideo={async (name, videoId) => {
            const created = await window.myVideosApi.createPlaylist(name);
            await window.myVideosApi.addVideosToPlaylist(created.id, [videoId]);
            await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
          }}
          onRefreshMetadata={async (video) => {
            const prog = await window.myVideosApi.refreshVideoMetadata(video.id);
            setMetadataProgress(prog);
            await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
          }}
          onOpenMatchModal={(video) =>
            setMatchModalTarget({
              video,
              seriesKey: video.enriched?.virtualSeriesKey ?? null,
              seriesTitle: video.enriched?.virtualSeriesTitle ?? null,
            })
          }
          onClearMetadata={async (video) => {
            await window.myVideosApi.clearVideoMetadata(video.id);
            await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
          }}
          onUpdateOrganization={async (req) => {
            await window.myVideosApi.updateVideoOrganization(req);
            await refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId);
          }}
        />
      )}

      {matchModalTarget && (
        <MetadataMatchModal
          video={matchModalTarget.video}
          seriesKey={matchModalTarget.seriesKey}
          seriesTitle={matchModalTarget.seriesTitle}
          onClose={() => setMatchModalTarget(null)}
          onApplied={() => refreshLibraryData(searchQuery, currentFolderRel, selectedPlaylistId)}
        />
      )}

      {showProfileGate && activeProfile && profiles.length > 0 && (
        <ProfileGateModal
          profiles={profiles}
          activeProfileId={activeProfile.id}
          askProfileOnLaunch={settings?.askProfileOnLaunch ?? true}
          onSelectProfile={handleSwitchProfile}
          onCreateProfile={handleCreateProfile}
          onUpdateProfile={handleUpdateProfile}
          onDeleteProfile={handleDeleteProfile}
          onToggleAskOnLaunch={(enabled) => handleUpdateSettings({ askProfileOnLaunch: enabled })}
        />
      )}
    </div>
  );
}
