import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openAppDatabase } from '../src/main/db/database';
import { HistoryRepo } from '../src/main/db/historyRepo';
import { MetadataRepo } from '../src/main/db/metadataRepo';
import { PlaylistRepo } from '../src/main/db/playlistRepo';
import { SettingsRepo } from '../src/main/db/settingsRepo';
import { VideoRepo } from '../src/main/db/videoRepo';
import { MediaManager } from '../src/main/media/mediaManager';
import { buildFolderBrowseResult } from '../src/main/media/folderBrowser';
import { parseMediaFilename } from '../src/main/metadata/filenameParser';
import {
  analyzeLibraryHierarchy,
  buildVirtualLibraryOverview,
  parseSeasonFolderNumber,
} from '../src/main/metadata/hierarchyAnalyzer';
import { evaluateMatchCandidates, scoreMetadataCandidate } from '../src/main/metadata/matcher';
import { MetadataManager } from '../src/main/metadata/metadataManager';
import type { FetchLike, FetchResponseLike } from '../src/main/metadata/types';
import type { MetadataCandidate } from '../src/shared/types';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function jsonResponse(body: unknown, status = 200): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    headers: { get: () => null },
  };
}

function binaryResponse(bytes: Uint8Array, status = 200): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({}),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    headers: { get: () => null },
  };
}

describe('Internet Metadata Enrichment', () => {
  describe('Filename parser', () => {
    it('parses [Kayoanime] Blue Lock - S01E01 with anime release tags', () => {
      const parsed = parseMediaFilename(
        '[Kayoanime] Blue Lock - S01E01 [1080p][HEVC x265 10bit][Dual-Audio][Multi-Subs].mkv',
        'Anime\\Blue Lock\\Season 1'
      );
      expect(parsed.parsedTitle).toBe('Blue Lock');
      expect(parsed.detectedType).toBe('anime');
      expect(parsed.season).toBe(1);
      expect(parsed.episode).toBe(1);
      expect(parsed.releaseGroup).toBe('Kayoanime');
    });

    it('parses alternate anime & TV episode patterns (1x01, hyphenated ep, folder hint)', () => {
      const f1 = parseMediaFilename(
        "[SubsPlease] Frieren - Beyond Journey's End - 01 (1080p) [9A2B3C4D].mkv",
        'Anime\\Frieren'
      );
      expect(f1.parsedTitle).toBe("Frieren - Beyond Journey's End");
      expect(f1.detectedType).toBe('anime');
      expect(f1.season).toBe(1);
      expect(f1.episode).toBe(1);

      const f2 = parseMediaFilename(
        'Breaking.Bad.1x01.Pilot.720p.BluRay.x264-RARBG.mkv',
        'Breaking Bad'
      );
      expect(f2.parsedTitle).toBe('Breaking Bad');
      expect(f2.detectedType).toBe('tv');
      expect(f2.season).toBe(1);
      expect(f2.episode).toBe(1);

      const f3 = parseMediaFilename('Ep 03.mp4', 'Put Your Head On My Shoulder');
      expect(f3.parsedTitle).toBe('Put Your Head On My Shoulder');
      expect(f3.detectedType).toBe('tv');
      expect(f3.season).toBe(1);
      expect(f3.episode).toBe(3);

      const f4 = parseMediaFilename(
        'ENG SUB   Put Your Head On My Shoulder    致我们暖暖的小时光   EP01    Xing Fei, Lin Yi.mp4',
        'Put Your Head On My Shoulder'
      );
      expect(f4.parsedTitle).toBe('Put Your Head On My Shoulder');
      expect(f4.detectedType).toBe('tv');
      expect(f4.season).toBe(1);
      expect(f4.episode).toBe(1);
    });

    it('parses movie titles with years and release tags', () => {
      const m1 = parseMediaFilename('Obsession - [2025].mkv', '');
      expect(m1.parsedTitle).toBe('Obsession');
      expect(m1.year).toBe(2025);
      expect(m1.detectedType).toBe('movie');
      expect(m1.episode).toBeNull();

      const m2 = parseMediaFilename('Inception.2010.1080p.BluRay.x264-YIFY.mp4', '');
      expect(m2.parsedTitle).toBe('Inception');
      expect(m2.year).toBe(2010);
      expect(m2.detectedType).toBe('movie');
    });
  });

  describe('Confidence scoring & ambiguous detection', () => {
    it('auto-accepts clear high-confidence match with margin and rejects weak matches', () => {
      const parsed = parseMediaFilename('Obsession - [2025].mkv');
      const strongCandidates: MetadataCandidate[] = [
        {
          provider: 'tmdb',
          externalId: '991',
          mediaType: 'movie',
          title: 'Obsession',
          alternativeTitles: [],
          releaseYear: 2025,
          synopsis: '2025 thriller',
          posterRemoteUrl: null,
          backdropRemoteUrl: null,
          rating: 7.4,
          confidence: 0,
        },
        {
          provider: 'tmdb',
          externalId: '502',
          mediaType: 'movie',
          title: 'Obsession',
          alternativeTitles: [],
          releaseYear: 1976,
          synopsis: 'Classic drama',
          posterRemoteUrl: null,
          backdropRemoteUrl: null,
          rating: 7.0,
          confidence: 0,
        },
      ];

      const evalRes = evaluateMatchCandidates(parsed, strongCandidates);
      expect(evalRes.decision).toBe('matched');
      expect(evalRes.selected?.externalId).toBe('991');
      expect(evalRes.selected?.confidence).toBeGreaterThanOrEqual(0.85);

      const weakScore = scoreMetadataCandidate(parsed, {
        ...strongCandidates[0],
        title: 'Completely Unrelated Documentary',
        releaseYear: 1998,
      });
      expect(weakScore).toBeLessThan(0.45);
    });

    it('marks same-title multi-year candidates without filename year as ambiguous', () => {
      const parsed = parseMediaFilename('Obsession.mkv');
      const candidates: MetadataCandidate[] = [
        {
          provider: 'tmdb',
          externalId: '991',
          mediaType: 'movie',
          title: 'Obsession',
          alternativeTitles: [],
          releaseYear: 2025,
          synopsis: '2025',
          posterRemoteUrl: null,
          backdropRemoteUrl: null,
          rating: 7.4,
          confidence: 0,
        },
        {
          provider: 'tmdb',
          externalId: '502',
          mediaType: 'movie',
          title: 'Obsession',
          alternativeTitles: [],
          releaseYear: 1976,
          synopsis: '1976',
          posterRemoteUrl: null,
          backdropRemoteUrl: null,
          rating: 7.0,
          confidence: 0,
        },
      ];

      const evalRes = evaluateMatchCandidates(parsed, candidates);
      expect(evalRes.decision).toBe('ambiguous');
      expect(evalRes.selected).toBeNull();
      expect(evalRes.scoredCandidates).toHaveLength(2);
    });
  });

  describe('MetadataManager end-to-end enrichment, deduplication & offline mode', () => {
    it('enriches anime + movies + TV, caches artwork locally, deduplicates episodes & duplicates, and works offline', async () => {
      const dir = createTempDir('myvideos-meta-');
      const db = openAppDatabase(path.join(dir, 'app.db'));
      const artworkDir = path.join(dir, 'artwork');

      try {
        const videoRepo = new VideoRepo(db);
        const settingsRepo = new SettingsRepo(db);
        const historyRepo = new HistoryRepo(db);
        const playlistRepo = new PlaylistRepo(db);

        // Save TMDB API key securely in main DB and verify renderer settings never expose raw key
        const updatedSettings = settingsRepo.updateSettings({ tmdbApiKey: 'secret-tmdb-key-9876' });
        expect(updatedSettings.hasTmdbApiKey).toBe(true);
        expect(updatedSettings.tmdbApiKeyMasked).toContain('9876');
        expect(updatedSettings.tmdbApiKeyMasked).not.toBe('secret-tmdb-key-9876');
        expect(settingsRepo.getTmdbApiKey()).toBe('secret-tmdb-key-9876');

        // Seed library records + watch history + playlist (simulating scanned files)
        videoRepo.syncScanDiff(
          [
            {
              filePath: 'E:\\Media\\Anime\\Blue Lock\\Season 1\\[Kayoanime] Blue Lock - S01E01.mkv',
              canonicalKey: 'e:\\media\\anime\\blue lock\\season 1\\[kayoanime] blue lock - s01e01.mkv',
              fileName: '[Kayoanime] Blue Lock - S01E01 [1080p][HEVC x265 10bit].mkv',
              title: '[Kayoanime] Blue Lock - S01E01 [1080p][HEVC x265 10bit]',
              extension: '.mkv',
              parentFolder: 'Season 1',
              relativeFolder: 'Anime\\Blue Lock\\Season 1',
              fileSize: 500_000_000,
              modifiedMs: 1_700_000_000_000,
            },
            {
              filePath: 'E:\\Media\\Anime\\Blue Lock\\Season 1\\[Kayoanime] Blue Lock - S01E02.mkv',
              canonicalKey: 'e:\\media\\anime\\blue lock\\season 1\\[kayoanime] blue lock - s01e02.mkv',
              fileName: '[Kayoanime] Blue Lock - S01E02 [1080p][HEVC x265 10bit].mkv',
              title: '[Kayoanime] Blue Lock - S01E02 [1080p][HEVC x265 10bit]',
              extension: '.mkv',
              parentFolder: 'Season 1',
              relativeFolder: 'Anime\\Blue Lock\\Season 1',
              fileSize: 510_000_000,
              modifiedMs: 1_700_000_100_000,
            },
            {
              filePath: 'E:\\Media\\Duplicates\\[Kayoanime] Blue Lock - S01E01.mkv',
              canonicalKey: 'e:\\media\\duplicates\\[kayoanime] blue lock - s01e01.mkv',
              fileName: '[Kayoanime] Blue Lock - S01E01 [1080p].mkv',
              title: '[Kayoanime] Blue Lock - S01E01 [1080p]',
              extension: '.mkv',
              parentFolder: 'Duplicates',
              relativeFolder: 'Duplicates',
              fileSize: 500_000_000,
              modifiedMs: 1_700_000_200_000,
            },
            {
              filePath: 'E:\\Media\\Obsession - [2025].mkv',
              canonicalKey: 'e:\\media\\obsession - [2025].mkv',
              fileName: 'Obsession - [2025].mkv',
              title: 'Obsession - [2025]',
              extension: '.mkv',
              parentFolder: 'Media',
              relativeFolder: '',
              fileSize: 1_500_000_000,
              modifiedMs: 1_700_000_300_000,
            },
            {
              filePath: 'E:\\Media\\Ambiguous.mkv',
              canonicalKey: 'e:\\media\\ambiguous.mkv',
              fileName: 'Dune.mkv',
              title: 'Dune',
              extension: '.mkv',
              parentFolder: 'Media',
              relativeFolder: '',
              fileSize: 1_200_000_000,
              modifiedMs: 1_700_000_400_000,
            },
            {
              filePath: 'E:\\Media\\NonExistentHomeClip.mp4',
              canonicalKey: 'e:\\media\\nonexistenthomeclip.mp4',
              fileName: 'Xzq991UnknownClip.mp4',
              title: 'Xzq991UnknownClip',
              extension: '.mp4',
              parentFolder: 'Media',
              relativeFolder: '',
              fileSize: 10_000_000,
              modifiedMs: 1_700_000_500_000,
            },
          ],
          [],
          []
        );

        const initialVideos = videoRepo.listVideos();
        const blEp1 = initialVideos.find((v) => v.filePath.includes('Season 1\\[Kayoanime] Blue Lock - S01E01'))!;
        const obsession = initialVideos.find((v) => v.fileName === 'Obsession - [2025].mkv')!;
        const duneNoYear = initialVideos.find((v) => v.fileName === 'Dune.mkv')!;

        // Save watch progress & playlist before metadata enrichment
        historyRepo.saveProgress(blEp1.id, 320, 1400, 95);
        const pl = playlistRepo.createPlaylist('Favorites');
        playlistRepo.addVideos(pl.id, [blEp1.id, obsession.id]);

        const counters = {
          anilistSearch: 0,
          anilistDetail: 0,
          tmdbSearch: 0,
          imageDownloads: 0,
        };

        const mockFetch: FetchLike = async (url, init) => {
          if (url === 'https://graphql.anilist.co') {
            const payload = JSON.parse(String(init?.body ?? '{}')) as {
              query?: string;
              variables?: { search?: string; id?: number };
            };
            if (payload.query?.includes('SearchAnime')) {
              counters.anilistSearch++;
              const q = payload.variables?.search?.toLowerCase() ?? '';
              if (q.includes('blue lock')) {
                return jsonResponse({
                  data: {
                    Page: {
                      media: [
                        {
                          id: 137822,
                          title: { romaji: 'Blue Lock', english: 'BLUELOCK', native: 'ブルーロック' },
                          synonyms: ['Blue Lock'],
                          description: 'Three hundred forwards compete to become Japan’s top striker.',
                          seasonYear: 2022,
                          averageScore: 82,
                          episodes: 24,
                          coverImage: { extraLarge: 'https://s4.anilist.co/bl-poster.jpg' },
                          bannerImage: 'https://s4.anilist.co/bl-banner.jpg',
                        },
                      ],
                    },
                  },
                });
              }
              return jsonResponse({ data: { Page: { media: [] } } });
            }
            if (payload.query?.includes('GetAnimeDetail')) {
              counters.anilistDetail++;
              return jsonResponse({
                data: {
                  Media: {
                    id: 137822,
                    title: { romaji: 'Blue Lock', english: 'BLUELOCK', native: 'ブルーロック' },
                    synonyms: ['Blue Lock'],
                    description: '<b>High-stakes soccer survival</b> drama.',
                    seasonYear: 2022,
                    genres: ['Action', 'Sports'],
                    duration: 24,
                    averageScore: 82,
                    episodes: 24,
                    coverImage: { extraLarge: 'https://s4.anilist.co/bl-poster.jpg' },
                    bannerImage: 'https://s4.anilist.co/bl-banner.jpg',
                    characters: { nodes: [{ name: { full: 'Yoichi Isagi' } }] },
                    streamingEpisodes: [
                      {
                        title: 'Episode 1 - Dream',
                        thumbnail: 'https://s4.anilist.co/bl-ep1.jpg',
                      },
                      {
                        title: 'Episode 2 - Monster',
                        thumbnail: 'https://s4.anilist.co/bl-ep2.jpg',
                      },
                    ],
                  },
                },
              });
            }
          }

          if (url.startsWith('https://api.themoviedb.org/3/search/movie')) {
            counters.tmdbSearch++;
            expect(url).toContain('api_key=secret-tmdb-key-9876');
            if (url.includes('Obsession')) {
              return jsonResponse({
                results: [
                  {
                    id: 77701,
                    title: 'Obsession',
                    release_date: '2025-05-10',
                    overview: 'A gripping 2025 mystery thriller.',
                    poster_path: '/obsession2025.jpg',
                    backdrop_path: '/obsession2025-bg.jpg',
                    vote_average: 7.6,
                  },
                ],
              });
            }
            if (url.includes('Dune')) {
              return jsonResponse({
                results: [
                  {
                    id: 438631,
                    title: 'Dune',
                    release_date: '2021-09-15',
                    overview: 'Denis Villeneuve adaptation.',
                    poster_path: '/dune2021.jpg',
                    backdrop_path: '/dune2021-bg.jpg',
                    vote_average: 7.9,
                  },
                  {
                    id: 841,
                    title: 'Dune',
                    release_date: '1984-12-14',
                    overview: 'David Lynch adaptation.',
                    poster_path: '/dune1984.jpg',
                    backdrop_path: '/dune1984-bg.jpg',
                    vote_average: 6.2,
                  },
                ],
              });
            }
            return jsonResponse({ results: [] });
          }

          if (url.startsWith('https://api.themoviedb.org/3/movie/77701')) {
            return jsonResponse({
              id: 77701,
              title: 'Obsession',
              release_date: '2025-05-10',
              overview: 'A gripping 2025 mystery thriller.',
              genres: [{ name: 'Thriller' }, { name: 'Mystery' }],
              runtime: 108,
              vote_average: 7.6,
              poster_path: '/obsession2025.jpg',
              backdrop_path: '/obsession2025-bg.jpg',
              credits: { cast: [{ name: 'Lead Actor' }] },
              alternative_titles: { titles: [] },
            });
          }

          if (url.startsWith('https://api.themoviedb.org/3/movie/438631')) {
            return jsonResponse({
              id: 438631,
              title: 'Dune',
              release_date: '2021-09-15',
              overview: 'Paul Atreides leads nomadic tribes in a battle to control Arrakis.',
              genres: [{ name: 'Sci-Fi' }],
              runtime: 155,
              vote_average: 7.9,
              poster_path: '/dune2021.jpg',
              backdrop_path: '/dune2021-bg.jpg',
              credits: { cast: [{ name: 'Timothee Chalamet' }] },
              alternative_titles: { titles: [] },
            });
          }

          if (url.startsWith('https://image.tmdb.org/') || url.startsWith('https://s4.anilist.co/')) {
            counters.imageDownloads++;
            return binaryResponse(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
          }

          return jsonResponse({}, 404);
        };

        const manager = new MetadataManager(db, {
          artworkDir,
          fetchFn: mockFetch,
          tmdbMinIntervalMs: 0,
          anilistMinIntervalMs: 0,
        });

        const progress = await manager.enrichLibrary(false);
        expect(progress.phase).toBe('complete');
        expect(progress.matchedCount).toBe(4); // 3 Blue Lock files + Obsession
        expect(progress.ambiguousCount).toBe(1); // Dune without year
        expect(progress.failedCount).toBe(1); // Unknown clip

        // Verify series deduplication across Ep 1, Ep 2, and duplicate Ep 1!
        expect(counters.anilistSearch).toBe(1);
        expect(counters.anilistDetail).toBe(1);

        // Verify hydrated records + local artwork cache URLs
        const enrichedVideos = videoRepo.listVideos();
        const enrichedBl1 = enrichedVideos.find((v) => v.id === blEp1.id)!;
        expect(enrichedBl1.enriched?.matchStatus).toBe('matched');
        expect(enrichedBl1.enriched?.officialTitle).toBe('BLUELOCK');
        expect(enrichedBl1.enriched?.episodeTitle).toBe('Dream');
        expect(enrichedBl1.enriched?.posterUrl).toMatch(/^media-thumb:\/\/art\/poster-/);
        expect(enrichedBl1.enriched?.backdropUrl).toMatch(/^media-thumb:\/\/art\/backdrop-/);
        expect(enrichedBl1.enriched?.episodeStillUrl).toMatch(/^media-thumb:\/\/art\/still-/);
        expect(fs.readdirSync(artworkDir).length).toBeGreaterThan(0);

        const enrichedObsession = enrichedVideos.find((v) => v.id === obsession.id)!;
        expect(enrichedObsession.enriched?.genres).toEqual(['Thriller', 'Mystery']);
        expect(enrichedObsession.enriched?.cast).toEqual(['Lead Actor']);
        expect(enrichedObsession.enriched?.runtimeMinutes).toBe(108);

        // Verify ambiguous candidate list preserved for Dune
        const enrichedDune = enrichedVideos.find((v) => v.id === duneNoYear.id)!;
        expect(enrichedDune.enriched?.matchStatus).toBe('ambiguous');
        expect(enrichedDune.enriched?.candidates).toHaveLength(2);

        // Apply manual selection to Dune
        await manager.applyManualMatch({
          videoId: duneNoYear.id,
          provider: 'tmdb',
          externalId: '438631',
          mediaType: 'movie',
        });
        const duneAfterManual = videoRepo.getById(duneNoYear.id)!;
        expect(duneAfterManual.enriched?.matchStatus).toBe('manual');
        expect(duneAfterManual.enriched?.officialTitle).toBe('Dune');
        expect(duneAfterManual.enriched?.releaseYear).toBe(2021);

        // Test offline behavior AFTER metadata & artwork were downloaded:
        const offlineManager = new MetadataManager(db, {
          artworkDir,
          fetchFn: async () => {
            const err = new Error('getaddrinfo ENOTFOUND api.themoviedb.org');
            throw err;
          },
          tmdbMinIntervalMs: 0,
          anilistMinIntervalMs: 0,
        });

        const offlineRefresh = await offlineManager.refreshVideo(blEp1.id);
        expect(offlineRefresh.offline).toBe(true);

        // Cached metadata and watch history must remain intact while offline!
        const blAfterOffline = videoRepo.getById(blEp1.id)!;
        expect(blAfterOffline.enriched?.officialTitle).toBe('BLUELOCK');
        expect(blAfterOffline.enriched?.posterUrl).toMatch(/^media-thumb:\/\/art\//);
        expect(blAfterOffline.positionSeconds).toBe(320);

        // Verify search includes official metadata title
        const searchMatches = videoRepo.listVideos('BLUELOCK');
        expect(searchMatches.length).toBe(3);

        // Clear all metadata and ensure watch history & playlists are preserved!
        manager.clearAllMetadata();
        expect(videoRepo.getById(blEp1.id)?.enriched).toBeNull();
        expect(videoRepo.getById(blEp1.id)?.positionSeconds).toBe(320);
        expect(playlistRepo.getPlaylistDetail(pl.id)?.items).toHaveLength(2);
        expect(new MetadataRepo(db).listReferencedArtworkFiles().size).toBe(0);
        expect(fs.readdirSync(artworkDir)).toHaveLength(0);
      } finally {
        db.close();
      }
    });

    it('enriches TV shows with season/episode details and supports applyToSeriesFolder manual matching', async () => {
      const dir = createTempDir('myvideos-tv-meta-');
      const db = openAppDatabase(path.join(dir, 'app.db'));
      const artworkDir = path.join(dir, 'artwork');

      try {
        const videoRepo = new VideoRepo(db);
        const settingsRepo = new SettingsRepo(db);
        settingsRepo.updateSettings({ tmdbApiKey: 'secret-tv-token-1122' });

        videoRepo.syncScanDiff(
          [
            {
              filePath: 'E:\\Media\\Put Your Head On My Shoulder\\EP01.mp4',
              canonicalKey: 'e:\\media\\put your head on my shoulder\\ep01.mp4',
              fileName: 'ENG SUB   Put Your Head On My Shoulder    致我们暖暖的小时光   EP01.mp4',
              title: 'ENG SUB Put Your Head On My Shoulder EP01',
              extension: '.mp4',
              parentFolder: 'Put Your Head On My Shoulder',
              relativeFolder: 'Put Your Head On My Shoulder',
              fileSize: 200_000_000,
              modifiedMs: 1_700_000_000_000,
            },
            {
              filePath: 'E:\\Media\\Put Your Head On My Shoulder\\EP02.mp4',
              canonicalKey: 'e:\\media\\put your head on my shoulder\\ep02.mp4',
              fileName: 'ENG SUB   Put Your Head On My Shoulder    致我们暖暖的小时光   EP02.mp4',
              title: 'ENG SUB Put Your Head On My Shoulder EP02',
              extension: '.mp4',
              parentFolder: 'Put Your Head On My Shoulder',
              relativeFolder: 'Put Your Head On My Shoulder',
              fileSize: 205_000_000,
              modifiedMs: 1_700_000_100_000,
            },
          ],
          [],
          []
        );

        const mockFetch: FetchLike = async (url) => {
          if (url.includes('/search/tv')) {
            return jsonResponse({
              results: [
                {
                  id: 88276,
                  name: 'Put Your Head on My Shoulder',
                  first_air_date: '2019-04-10',
                  overview: 'A warm college romantic comedy.',
                  poster_path: '/pyhoms.jpg',
                  backdrop_path: '/pyhoms-bg.jpg',
                  vote_average: 8.3,
                },
              ],
            });
          }
          if (url.includes('/tv/88276/season/1/episode/1')) {
            return jsonResponse({
              name: 'Meet by Accident',
              overview: 'Situ Mo and Gu Weiyi cross paths.',
              air_date: '2019-04-10',
              still_path: '/ep1-still.jpg',
            });
          }
          if (url.includes('/tv/88276/season/1/episode/2')) {
            return jsonResponse({
              name: 'Unexpected Roommates',
              overview: 'They share an apartment.',
              air_date: '2019-04-10',
              still_path: '/ep2-still.jpg',
            });
          }
          if (url.includes('/tv/88276?')) {
            return jsonResponse({
              id: 88276,
              name: 'Put Your Head on My Shoulder',
              first_air_date: '2019-04-10',
              overview: 'A warm college romantic comedy.',
              genres: [{ name: 'Comedy' }, { name: 'Romance' }],
              episode_run_time: [45],
              number_of_episodes: 24,
              number_of_seasons: 1,
              vote_average: 8.3,
              poster_path: '/pyhoms.jpg',
              backdrop_path: '/pyhoms-bg.jpg',
              credits: { cast: [{ name: 'Xing Fei' }, { name: 'Lin Yi' }] },
              alternative_titles: { results: [] },
            });
          }
          if (url.startsWith('https://image.tmdb.org/')) {
            return binaryResponse(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
          }
          return jsonResponse({}, 404);
        };

        const manager = new MetadataManager(db, {
          artworkDir,
          fetchFn: mockFetch,
          tmdbMinIntervalMs: 0,
        });

        const res = await manager.enrichLibrary(false);
        expect(res.matchedCount).toBe(2);

        const vids = videoRepo.listVideos();
        expect(vids[0].enriched?.episodeTitle).toBe('Meet by Accident');
        expect(vids[1].enriched?.episodeTitle).toBe('Unexpected Roommates');
        expect(vids[0].enriched?.episodeAirDate).toBe('2019-04-10');
        expect(vids[0].enriched?.episodeStillUrl).toMatch(/^media-thumb:\/\/art\/still-/);

        // Verify applyToSeriesFolder updates both episodes manually cleanly
        await manager.applyManualMatch({
          videoId: vids[0].id,
          provider: 'tmdb',
          externalId: '88276',
          mediaType: 'tv',
          applyToSeriesFolder: true,
        });
        const afterManual = videoRepo.listVideos();
        expect(afterManual[0].enriched?.matchStatus).toBe('manual');
        expect(afterManual[1].enriched?.matchStatus).toBe('manual');
      } finally {
        db.close();
      }
    });

    it('keeps E:\\Media untouched and read-only during scan and metadata indexing', async () => {
      const root = 'E:\\Media';
      if (!fs.existsSync(root)) return;

      const snapshotTree = (dir: string): Map<string, { size: number; mtimeMs: number }> => {
        const snap = new Map<string, { size: number; mtimeMs: number }>();
        const walk = (d: string) => {
          for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
            const full = path.join(d, entry.name);
            if (entry.isDirectory()) {
              walk(full);
            } else {
              const st = fs.statSync(full);
              snap.set(full, { size: st.size, mtimeMs: st.mtimeMs });
            }
          }
        };
        walk(dir);
        return snap;
      };

      const before = snapshotTree(root);
      expect(before.size).toBeGreaterThan(0);

      const tempDir = createTempDir('myvideos-readonly-check-');
      const db = openAppDatabase(path.join(tempDir, 'app.db'));
      try {
        new SettingsRepo(db).updateSettings({ libraryRoot: root });
        const mediaManager = new MediaManager(db, {});
        await mediaManager.scanLibrary({ waitForBackground: true });
        const videos = mediaManager.getVideos();
        expect(videos.length).toBeGreaterThan(0);

        const after = snapshotTree(root);
        expect(after.size).toBe(before.size);
        for (const [filePath, stat] of before.entries()) {
          expect(after.get(filePath)).toEqual(stat);
        }
      } finally {
        db.close();
      }
    }, 60000);
  });

  describe('Real-world E:\\Media folder hierarchy, season normalization & virtual library', () => {
    it('normalizes Season 1, Season 01, Season 001, S01, and Season 2 variants consistently', () => {
      expect(parseSeasonFolderNumber('Season 1')).toBe(1);
      expect(parseSeasonFolderNumber('Season 01')).toBe(1);
      expect(parseSeasonFolderNumber('Season 001')).toBe(1);
      expect(parseSeasonFolderNumber('S01')).toBe(1);
      expect(parseSeasonFolderNumber('S1')).toBe(1);
      expect(parseSeasonFolderNumber('Season 2')).toBe(2);
      expect(parseSeasonFolderNumber('Season 04')).toBe(4);
      expect(parseSeasonFolderNumber('Specials')).toBe(0);
    });

    it('analyzes multi-season anime, direct-in-series episodes, single-movie folders, loose category files, and unnumbered episodes without touching disk files', async () => {
      const dir = createTempDir('myvideos-hierarchy-');
      const libRoot = path.join(dir, 'Media');
      const thumbsDir = path.join(dir, 'thumbs');
      const artworkDir = path.join(dir, 'artwork');

      const filesToCreate = [
        // Multi-season anime with wrapper subfolder & zero-padded season variants
        'Anime\\Blue Lock\\Season 1\\[Kayoanime] Blue Lock (Season 1) [1080p]\\[Kayoanime] Blue Lock - S01E01.mkv',
        'Anime\\Blue Lock\\Season 01\\[Kayoanime] Blue Lock - S01E02.mkv',
        'Anime\\Blue Lock\\Season 2\\[Kayoanime] Blue Lock - S02E01.mkv',
        'Anime\\Blue Lock\\Season 2\\Bonus Preview Clip.mkv',
        // Direct episodes inside Anime series folder (no season subfolder -> NOT movies!)
        "Anime\\Chillin' in My 30s after Getting Fired from the Demon King's Army\\Chillin' in My 30s after Getting Fired from the Demon King's Army - 01.mkv",
        "Anime\\Chillin' in My 30s after Getting Fired from the Demon King's Army\\Chillin' in My 30s after Getting Fired from the Demon King's Army - 02.mkv",
        // High School DxD with 01..04
        'Anime\\High School DxD\\Season 01\\[Kayoanime] High School DxD - S01E01.mkv',
        'Anime\\High School DxD\\Season 001\\[Kayoanime] High School DxD - S01E02.mkv',
        'Anime\\High School DxD\\Season 02\\[Kayoanime] High School DxD - S02E01.mkv',
        'Anime\\High School DxD\\Season 03\\[Kayoanime] High School DxD - S03E01.mkv',
        'Anime\\High School DxD\\Season 04\\[Kayoanime] High School DxD - S04E01.mkv',
        // ReZero Season 2 + Season 3 (different folder vs filename formatting)
        'Anime\\ReZero\\Season 2\\ReZERO - S02E01 - Each One_s Promise.mkv',
        'Anime\\ReZero\\Season 3\\[Kayoanime] Re_ZERO - S03E01.mkv',
        // Loose video directly under Anime category -> never mistakes "Anime" for title!
        'Anime\\Loose Clip Video.mkv',
        // TV show with 3 direct episodes + 1 unnumbered clip inside series folder
        'Put Your Head On My Shoulder\\ENG SUB   Put Your Head On My Shoulder    致我们暖暖的小时光   EP01.mp4',
        'Put Your Head On My Shoulder\\ENG SUB   Put Your Head On My Shoulder   EP02.mp4',
        'Put Your Head On My Shoulder\\Unnumbered Interview.mp4',
        // Movies: root file AND single-movie folder
        'Obsession - [2025].mkv',
        'Interstellar (2014)\\Interstellar.2014.1080p.mkv',
      ];

      for (const rel of filesToCreate) {
        const full = path.join(libRoot, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, 'dummy media bytes');
      }

      const db = openAppDatabase(path.join(dir, 'app.db'));
      try {
        new SettingsRepo(db).updateSettings({ libraryRoot: libRoot, tmdbApiKey: 'key-12345' });
        const mediaManager = new MediaManager(db, { thumbnailsDir: thumbsDir });
        await mediaManager.scanLibrary({ waitForBackground: true });

        const scannedVideos = mediaManager.getVideos();
        expect(scannedVideos).toHaveLength(filesToCreate.length);

        const hierarchy = analyzeLibraryHierarchy(scannedVideos);

        // Verify category folder "Anime" is never treated as a show title
        const looseAnimeClip = scannedVideos.find((v) => v.fileName === 'Loose Clip Video.mkv')!;
        expect(hierarchy.get(looseAnimeClip.id)?.primaryTitle).toBe('Loose Clip Video');
        expect(hierarchy.get(looseAnimeClip.id)?.virtualSeriesTitle).not.toBe('Anime');

        // Build offline virtual library directly from SQLite links right after scan (no internet!)
        const offlineOverview = buildVirtualLibraryOverview(scannedVideos, []);

        // 4 Anime series: Blue Lock, Chillin'..., High School DxD, ReZero
        expect(offlineOverview.animeSeries.map((s) => s.folderTitle)).toEqual([
          'Blue Lock',
          "Chillin' in My 30s after Getting Fired from the Demon King's Army",
          'High School DxD',
          'ReZero',
        ]);

        // Blue Lock normalized Season 1 & Season 01 into Season 1 (2 eps), plus Season 2 (1 numbered + 1 unnumbered)
        const bl = offlineOverview.animeSeries.find((s) => s.folderTitle === 'Blue Lock')!;
        expect(bl.seasons.map((s) => s.seasonNumber)).toEqual([1, 2]);
        expect(bl.seasons[0].episodes).toHaveLength(2);
        expect(bl.seasons[1].episodes).toHaveLength(2);
        expect(bl.seasons[1].unnumberedCount).toBe(1);
        expect(bl.seasons[1].episodes[1].fileName).toBe('Bonus Preview Clip.mkv');
        expect(bl.seasons[1].episodes[1].enriched?.parsedEpisode).toBeNull();

        // Chillin'... episodes directly in series folder are grouped as episodes of Season 1, NOT movies
        const chillin = offlineOverview.animeSeries.find((s) => s.folderTitle.startsWith("Chillin'"))!;
        expect(chillin.seasons).toHaveLength(1);
        expect(chillin.seasons[0].seasonNumber).toBe(1);
        expect(chillin.seasons[0].episodes).toHaveLength(2);

        // High School DxD merges Season 01 & Season 001 cleanly into Season 1, plus Seasons 2, 3, 4
        const dxd = offlineOverview.animeSeries.find((s) => s.folderTitle === 'High School DxD')!;
        expect(dxd.seasons.map((s) => s.seasonNumber)).toEqual([1, 2, 3, 4]);
        expect(dxd.seasons[0].episodes).toHaveLength(2);

        // ReZero groups Season 2 and Season 3 under parent folder title "ReZero"
        const rezero = offlineOverview.animeSeries.find((s) => s.folderTitle === 'ReZero')!;
        expect(rezero.seasons.map((s) => s.seasonNumber)).toEqual([2, 3]);
        expect(rezero.title).toBe('ReZero');

        // Put Your Head On My Shoulder is TV Show Season 1 with 2 numbered + 1 unnumbered preserved episode
        expect(offlineOverview.tvSeries).toHaveLength(1);
        const pyhms = offlineOverview.tvSeries[0];
        expect(pyhms.title).toBe('Put Your Head On My Shoulder');
        expect(pyhms.episodeCount).toBe(3);
        expect(pyhms.unnumberedCount).toBe(1);

        // Movies: Obsession - [2025].mkv, Interstellar single-movie folder, Loose Clip Video
        const movieFileNames = offlineOverview.movies.map((m) => m.fileName);
        expect(movieFileNames).toContain('Obsession - [2025].mkv');
        expect(movieFileNames).toContain('Interstellar.2014.1080p.mkv');

        // Enrich ReZero, Blue Lock, Obsession, Interstellar via mock fetch combining folder + filename cues
        const queriesMade: string[] = [];
        const mockFetch: FetchLike = async (url, init) => {
          if (url === 'https://graphql.anilist.co') {
            const payload = JSON.parse(String(init?.body ?? '{}')) as {
              query?: string;
              variables?: { search?: string; id?: number };
            };
            if (payload.query?.includes('SearchAnime')) {
              const q = payload.variables?.search ?? '';
              queriesMade.push(`anilist:${q}`);
              if (/rezero|re zero/i.test(q)) {
                return jsonResponse({
                  data: {
                    Page: {
                      media: [
                        {
                          id: 21355,
                          title: {
                            romaji: 'Re:Zero kara Hajimeru Isekai Seikatsu',
                            english: 'Re:ZERO -Starting Life in Another World-',
                            native: 'Re:ゼロから始める異世界生活',
                          },
                          synonyms: ['ReZero'],
                          seasonYear: 2016,
                          averageScore: 81,
                          episodes: 25,
                          coverImage: { extraLarge: 'https://s4.anilist.co/rezero.jpg' },
                          bannerImage: 'https://s4.anilist.co/rezero-bg.jpg',
                        },
                      ],
                    },
                  },
                });
              }
              return jsonResponse({ data: { Page: { media: [] } } });
            }
            if (payload.query?.includes('GetAnimeDetail') && payload.variables?.id === 21355) {
              return jsonResponse({
                data: {
                  Media: {
                    id: 21355,
                    title: {
                      romaji: 'Re:Zero kara Hajimeru Isekai Seikatsu',
                      english: 'Re:ZERO -Starting Life in Another World-',
                      native: 'Re:ゼロから始める異世界生活',
                    },
                    synonyms: ['ReZero'],
                    description: 'Subaru is transported to another world.',
                    seasonYear: 2016,
                    genres: ['Drama', 'Fantasy'],
                    duration: 25,
                    averageScore: 81,
                    episodes: 25,
                    coverImage: { extraLarge: 'https://s4.anilist.co/rezero.jpg' },
                    bannerImage: 'https://s4.anilist.co/rezero-bg.jpg',
                    characters: { nodes: [{ name: { full: 'Subaru Natsuki' } }] },
                    streamingEpisodes: [],
                  },
                },
              });
            }
          }
          if (url.includes('/search/movie') || url.includes('/search/tv')) {
            queriesMade.push(url);
            return jsonResponse({ results: [] });
          }
          if (url.startsWith('https://s4.anilist.co/')) {
            return binaryResponse(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
          }
          return jsonResponse({}, 404);
        };

        const metadataManager = new MetadataManager(db, {
          artworkDir,
          fetchFn: mockFetch,
          tmdbMinIntervalMs: 0,
          anilistMinIntervalMs: 0,
        });

        await metadataManager.enrichLibrary(false);
        // Folder title "ReZero" searched ONCE across BOTH Season 2 & Season 3!
        expect(queriesMade.filter((q) => q.includes('ReZero'))).toHaveLength(1);

        const postEnrichVideos = mediaManager.getVideos();
        const postOverview = buildVirtualLibraryOverview(postEnrichVideos, []);
        const enrichedRezero = postOverview.animeSeries.find((s) => s.folderTitle === 'ReZero')!;
        expect(enrichedRezero.title).toBe('Re:ZERO -Starting Life in Another World-');
        expect(enrichedRezero.posterUrl).toMatch(/^media-thumb:\/\/art\//);
        expect(enrichedRezero.seasons.map((s) => s.seasonNumber)).toEqual([2, 3]);

        // Test manual virtual episode assignment for unnumbered video in SQLite without altering disk file
        const unnumberedInterview = postEnrichVideos.find(
          (v) => v.fileName === 'Unnumbered Interview.mp4'
        )!;
        metadataManager.updateVideoOrganization({
          videoId: unnumberedInterview.id,
          detectedType: 'tv',
          virtualSeriesTitle: 'Put Your Head On My Shoulder',
          seasonNumber: 1,
          episodeNumber: 25,
        });

        const afterOverrideOverview = buildVirtualLibraryOverview(mediaManager.getVideos(), []);
        const pyhmsAfter = afterOverrideOverview.tvSeries[0];
        expect(pyhmsAfter.unnumberedCount).toBe(0);
        expect(pyhmsAfter.seasons[0].episodes[2].fileName).toBe('Unnumbered Interview.mp4');
        expect(pyhmsAfter.seasons[0].episodes[2].enriched?.parsedEpisode).toBe(25);

        // Verify original folder browser hierarchy and physical files on disk are completely intact
        const folderView = buildFolderBrowseResult(libRoot, '', mediaManager.getVideos());
        expect(folderView.subfolders.map((f) => f.name)).toEqual([
          'Anime',
          'Interstellar (2014)',
          'Put Your Head On My Shoulder',
        ]);
        for (const rel of filesToCreate) {
          expect(fs.existsSync(path.join(libRoot, rel))).toBe(true);
        }
      } finally {
        db.close();
      }
    });
  });
});
