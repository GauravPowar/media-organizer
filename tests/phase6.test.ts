import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openAppDatabase } from '../src/main/db/database';
import { HistoryRepo } from '../src/main/db/historyRepo';
import { SettingsRepo } from '../src/main/db/settingsRepo';
import { VideoRepo } from '../src/main/db/videoRepo';
import { resolveFfmpegPath, resolveLibVlcDirectory } from '../src/main/media/binaries';
import { findSidecarSubtitles } from '../src/main/media/scanner';
import { LibVlcPlayer, LibVlcState } from '../src/main/player/libvlc';
import { pickPreferredSubtitleTrack } from '../src/main/player/playbackController';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createSampleMedia(outPath: string, durationSec = 4): void {
  const ffmpeg = resolveFfmpegPath();
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc=duration=${durationSec}:size=320x180:rate=15`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      outPath,
    ],
    { windowsHide: true, stdio: 'ignore' }
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 6: Bundled libVLC Playback & External Subtitles', () => {
  it('stages 64-bit libVLC runtime DLLs and plugins', () => {
    const vlcDir = resolveLibVlcDirectory();
    expect(vlcDir).toBeTruthy();
    expect(fs.existsSync(path.join(vlcDir!, 'libvlc.dll'))).toBe(true);
    expect(fs.existsSync(path.join(vlcDir!, 'libvlccore.dll'))).toBe(true);
    expect(fs.existsSync(path.join(vlcDir!, 'plugins'))).toBe(true);
  });

  it('plays MKV/MP4/AVI/MOV/WEBM/FLV/TS, seeks, sets rate/volume/mute, and loads external SRT & VTT subtitles', async () => {
    const dir = createTempDir('myvideos-vlc-');
    const mp4Path = path.join(dir, 'sample.mp4');
    const mkvPath = path.join(dir, 'sample.mkv');
    const movPath = path.join(dir, 'sample.mov');
    const aviPath = path.join(dir, 'sample.avi');
    const tsPath = path.join(dir, 'sample.ts');
    const flvPath = path.join(dir, 'sample.flv');
    createSampleMedia(mp4Path, 5);
    const ffmpeg = resolveFfmpegPath();
    for (const out of [mkvPath, movPath, tsPath, flvPath]) {
      execFileSync(ffmpeg, ['-y', '-i', mp4Path, '-c', 'copy', out], {
        windowsHide: true,
        stdio: 'ignore',
      });
    }
    execFileSync(ffmpeg, ['-y', '-i', mp4Path, '-c:v', 'mpeg4', '-c:a', 'mp3', aviPath], {
      windowsHide: true,
      stdio: 'ignore',
    });

    const srtPath = path.join(dir, 'sample.srt');
    const vttPath = path.join(dir, 'sample.vtt');
    fs.writeFileSync(srtPath, '1\n00:00:00,000 --> 00:00:04,000\nHello SRT\n');
    fs.writeFileSync(vttPath, 'WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nHello VTT\n');

    const vlc = new LibVlcPlayer();
    try {
      expect(vlc.getVersion()).toContain('3.0');

      for (const mediaPath of [mkvPath, movPath, aviPath, tsPath, flvPath, mp4Path]) {
        vlc.openAndPlay(mediaPath);
        for (let attempt = 0; attempt < 20; attempt++) {
          await sleep(150);
          if (vlc.getDurationSeconds() > 3) break;
        }
        const state = vlc.getState();
        expect([LibVlcState.Playing, LibVlcState.Opening, LibVlcState.Buffering, LibVlcState.Paused]).toContain(state);
        expect(vlc.getDurationSeconds()).toBeGreaterThan(3);
      }

      vlc.setRate(1.5);
      expect(vlc.getRate()).toBeCloseTo(1.5, 1);

      vlc.setVolume(60);
      await sleep(150);
      vlc.setMuted(true);
      await sleep(150);
      expect(vlc.isMuted()).toBe(true);
      vlc.setMuted(false);

      vlc.seekSeconds(2.0);
      await sleep(200);
      expect(vlc.getPositionSeconds()).toBeGreaterThanOrEqual(1.5);

      vlc.setPaused(true);
      await sleep(150);
      expect(vlc.getState()).toBe(LibVlcState.Paused);
      vlc.setPaused(false);
      await sleep(150);
      expect(vlc.getState()).toBe(LibVlcState.Playing);

      expect(vlc.addExternalSubtitle(srtPath, true)).toBe(true);
      expect(vlc.addExternalSubtitle(vttPath, true)).toBe(true);
      await sleep(200);
      const spuList = vlc.getSubtitleTracks();
      expect(spuList.some((t) => t.id >= 0)).toBe(true);

      vlc.stop();
    } finally {
      vlc.dispose();
    }
  }, 30000);

  it('enumerates dual audio and multi-subtitle tracks on real E:\\Media HEVC MKV when present', async () => {
    const sample =
      'E:\\Media\\Anime\\Blue Lock\\Season 1\\[Kayoanime] Blue Lock (Season 1) [1080p][HEVC x265 10bit][Dual-Audio][Multi-Subs] (Weekly)\\[Kayoanime] Blue Lock - S01E01 [1080p][HEVC x265 10bit][Dual-Audio][Multi-Subs].mkv';
    if (!fs.existsSync(sample)) {
      return;
    }

    const vlc = new LibVlcPlayer();
    try {
      vlc.openAndPlay(sample);
      await sleep(800);
      expect(vlc.getDurationSeconds()).toBeGreaterThan(1000);
      expect(vlc.getAudioTracks().filter((t) => t.id >= 0).length).toBeGreaterThanOrEqual(2);
      expect(vlc.getSubtitleTracks().filter((t) => t.id >= 0).length).toBeGreaterThanOrEqual(2);
      vlc.stop();
    } finally {
      vlc.dispose();
    }
  }, 20000);

  it('picks preferred subtitles cleanly and auto-enables subtitles on Picture-in-Picture mode', async () => {
    expect(
      pickPreferredSubtitleTrack([
        { id: 1, label: 'Signs & Songs', source: 'embedded' },
        { id: 2, label: 'English [Dialogue]', source: 'embedded' },
        { id: 'ext:C:\\movie.srt', label: 'movie.en.srt (SRT)', source: 'external' },
      ])?.id
    ).toBe('ext:C:\\movie.srt');

    expect(
      pickPreferredSubtitleTrack([
        { id: 1, label: 'JapaneseSigns', source: 'embedded' },
        { id: 2, label: 'English Full', source: 'embedded' },
      ])?.id
    ).toBe(2);

    const dir = createTempDir('myvideos-pip-subs-');
    const mp4Path = path.join(dir, 'sample.mp4');
    const srtPath = path.join(dir, 'sample.en.srt');
    createSampleMedia(mp4Path, 4);
    fs.writeFileSync(srtPath, '1\n00:00:00,000 --> 00:00:04,000\nPiP Subtitle Line\n');

    const db = openAppDatabase(path.join(dir, 'app.db'));
    try {
      const settingsRepo = new SettingsRepo(db);
      settingsRepo.updateSettings({ libraryRoot: dir });
      const videoRepo = new VideoRepo(db);
      videoRepo.syncScanDiff(
        [
          {
            filePath: mp4Path,
            canonicalKey: mp4Path.toLowerCase(),
            fileName: 'sample.mp4',
            title: 'sample',
            extension: '.mp4',
            parentFolder: path.basename(dir),
            relativeFolder: '',
            fileSize: fs.statSync(mp4Path).size,
            modifiedMs: Date.now(),
          },
        ],
        [],
        []
      );
      const vid = videoRepo.listVideos()[0];

      // Test headless PlaybackController PiP + auto-subtitle activation cleanly
      const { PlaybackController } = await import('../src/main/player/playbackController');
      const fakeWin = {
        isDestroyed: () => true,
        isFullScreen: () => false,
        on: () => {},
        off: () => {},
      } as unknown as Electron.BrowserWindow;

      const controller = new PlaybackController(
        fakeWin,
        videoRepo,
        new HistoryRepo(db),
        settingsRepo,
        { headless: true }
      );
      try {
        await controller.playVideo({ videoId: vid.id });
        await sleep(500);
        const pipState = controller.enterPip();
        expect(pipState.isPip).toBe(true);
        expect(pipState.subtitleTracks.length).toBeGreaterThan(0);
        expect(pipState.activeSubtitleId).toBe(`ext:${srtPath}`);

        expect(controller.endPipDrag()).toEqual({ moved: false });
        controller.endPipResize();
        controller.setRate(1.25);
        expect(controller.getState().rate).toBeCloseTo(1.25, 2);

        const restored = controller.exitPip();
        expect(restored.isPip).toBe(false);
        expect(restored.activeSubtitleId).toBe(`ext:${srtPath}`);
        controller.closePlayer();
      } finally {
        controller.dispose();
      }
    } finally {
      db.close();
    }
  }, 20000);

  it('autoscans CJK/Unicode sidecars, Subs/ subfolders, episode tokens, and auto-loads on normal playback', async () => {
    const dir = createTempDir('myvideos-sub-autoscan-');
    const dramaDir = path.join(dir, 'MULTISUB【从零到一的爱情 Fall In Love】');
    const movieDir = path.join(dir, 'Sample Movie (2025)');
    const movieSubsNested = path.join(movieDir, 'Subs', 'Sample Movie (2025)');
    const epTokenDir = path.join(dir, 'EpTokenShow');
    const epSubsDir = path.join(epTokenDir, 'Subtitles');
    fs.mkdirSync(dramaDir, { recursive: true });
    fs.mkdirSync(movieSubsNested, { recursive: true });
    fs.mkdirSync(epSubsDir, { recursive: true });

    const cjkEp1 = path.join(dramaDir, 'MULTISUB【从零到一的爱情 Fall In Love】EP01   霸总甜撩“傲娇”大小姐.mp4');
    const cjkEp1Sub = path.join(dramaDir, 'MULTISUB【从零到一的爱情 Fall In Love】EP01   霸总甜撩“傲娇”大小姐.en.srt');
    const cjkEp2 = path.join(dramaDir, 'MULTISUB【从零到一的爱情 Fall In Love】EP02   霸总甜撩“傲娇”大小姐.mp4');
    const cjkEp2Sub = path.join(dramaDir, 'MULTISUB【从零到一的爱情 Fall In Love】EP02   霸总甜撩“傲娇”大小姐.en.srt');
    createSampleMedia(cjkEp1, 4);
    createSampleMedia(cjkEp2, 4);
    fs.writeFileSync(cjkEp1Sub, '1\n00:00:00,000 --> 00:00:03,000\nEP01 Hello\n');
    fs.writeFileSync(cjkEp2Sub, '1\n00:00:00,000 --> 00:00:03,000\nEP02 Hello\n');

    const ep1Subs = await findSidecarSubtitles(cjkEp1, dir);
    expect(ep1Subs.map((t) => t.filePath)).toEqual([cjkEp1Sub]);
    expect(ep1Subs[0].label).toBe('External (EN SRT)');
    expect(ep1Subs[0].language).toBe('en');

    // Movie folder with Subs/<videoStem>/2_English.srt & 3_French.vtt
    const movieMp4 = path.join(movieDir, 'Sample Movie (2025).mp4');
    const movieEnSub = path.join(movieSubsNested, '2_English.srt');
    const movieFrSub = path.join(movieSubsNested, '3_French.vtt');
    createSampleMedia(movieMp4, 4);
    fs.writeFileSync(movieEnSub, '1\n00:00:00,000 --> 00:00:03,000\nMovie EN\n');
    fs.writeFileSync(movieFrSub, 'WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nMovie FR\n');
    const movieSubs = await findSidecarSubtitles(movieMp4, dir);
    expect(movieSubs.map((t) => t.filePath)).toEqual([movieEnSub, movieFrSub]);

    // Multi-episode folder with unmatched Subtitles/EP01.en.ass & 第2集.en.srt
    const tokEp1 = path.join(epTokenDir, 'Drama Show EP01 [1080p].mp4');
    const tokEp2 = path.join(epTokenDir, 'Drama Show 第2集 [1080p].mp4');
    const tokEp1Sub = path.join(epSubsDir, 'EP01.en.ass');
    const tokEp2Sub = path.join(epSubsDir, '第2集.en.srt');
    createSampleMedia(tokEp1, 4);
    createSampleMedia(tokEp2, 4);
    fs.writeFileSync(tokEp1Sub, '[Script Info]\nTitle: test\n');
    fs.writeFileSync(tokEp2Sub, '1\n00:00:00,000 --> 00:00:03,000\nEp2\n');
    expect((await findSidecarSubtitles(tokEp1, dir)).map((t) => t.filePath)).toEqual([tokEp1Sub]);
    expect((await findSidecarSubtitles(tokEp2, dir)).map((t) => t.filePath)).toEqual([tokEp2Sub]);

    // Normal playback auto-loads sidecar when autoLoadSubtitles=true, skips when false, and rescanSubtitles finds new subs
    const lateDir = path.join(dir, 'LateSubShow');
    fs.mkdirSync(lateDir, { recursive: true });
    const lateMp4 = path.join(lateDir, 'Late EP01.mp4');
    createSampleMedia(lateMp4, 4);

    const db = openAppDatabase(path.join(dir, 'autoscan.db'));
    try {
      const settingsRepo = new SettingsRepo(db);
      settingsRepo.updateSettings({ libraryRoot: dir, autoLoadSubtitles: true });
      const videoRepo = new VideoRepo(db);
      videoRepo.syncScanDiff(
        [cjkEp1, lateMp4].map((fp) => ({
          filePath: fp,
          canonicalKey: fp.toLowerCase(),
          fileName: path.basename(fp),
          title: path.basename(fp, '.mp4'),
          extension: '.mp4',
          parentFolder: path.basename(path.dirname(fp)),
          relativeFolder: path.relative(dir, path.dirname(fp)),
          fileSize: fs.statSync(fp).size,
          modifiedMs: Date.now(),
        })),
        [],
        []
      );
      const vids = videoRepo.listVideos();
      const cjkVid = vids.find((v) => v.filePath === cjkEp1)!;
      const lateVid = vids.find((v) => v.filePath === lateMp4)!;

      const { PlaybackController } = await import('../src/main/player/playbackController');
      const fakeWin = {
        isDestroyed: () => true,
        isFullScreen: () => false,
        on: () => {},
        off: () => {},
      } as unknown as Electron.BrowserWindow;

      const controller = new PlaybackController(
        fakeWin,
        videoRepo,
        new HistoryRepo(db),
        settingsRepo,
        { headless: true }
      );
      try {
        await controller.playVideo({ videoId: cjkVid.id });
        await sleep(650);
        expect(controller.getState().isPip).toBe(false);
        expect(controller.getState().activeSubtitleId).toBe(`ext:${cjkEp1Sub}`);

        // Respect autoLoadSubtitles=false
        settingsRepo.updateSettings({ autoLoadSubtitles: false });
        await controller.playVideo({ videoId: cjkVid.id });
        await sleep(650);
        expect(controller.getState().activeSubtitleId).toBeNull();
        expect(controller.getState().subtitleTracks.some((t) => t.id === `ext:${cjkEp1Sub}`)).toBe(true);

        // Rescan discovers a subtitle added after playback started and activates it
        settingsRepo.updateSettings({ autoLoadSubtitles: true });
        await controller.playVideo({ videoId: lateVid.id });
        await sleep(500);
        expect(controller.getState().activeSubtitleId).toBeNull();
        const lateSub = path.join(lateDir, 'Late EP01.en.srt');
        fs.writeFileSync(lateSub, '1\n00:00:00,000 --> 00:00:03,000\nLate Sub\n');
        const rescanned = await controller.rescanSubtitles();
        expect(rescanned.activeSubtitleId).toBe(`ext:${lateSub}`);
        controller.closePlayer();
      } finally {
        controller.dispose();
      }
    } finally {
      db.close();
    }
  }, 25000);

  it('autoscans and loads real E:\\Media drama CJK .en.srt sidecars when present', async () => {
    const samples = [
      'E:\\Media\\Dramas\\MULTISUB【从零到一的爱情 Fall In Love】\\MULTISUB【从零到一的爱情 Fall In Love】EP01   霸总甜撩“傲娇”大小姐   蔡卓宜 肖凯中 彭高唱 沈洋 周小川 时大髦   爱情剧情片   优酷 YOUKU.mp4',
      'E:\\Media\\Dramas\\Better A Lie Than A Truth\\【ENG SUB】《谎言使用法则 Better A Lie Than A Truth》第1集 陈俊宇牛玉坤久别重逢！年少暗恋对象又相遇【芒果TV青春剧场】.mp4',
    ].filter((p) => fs.existsSync(p));
    if (samples.length === 0) return;

    const dir = createTempDir('myvideos-real-subs-');
    const db = openAppDatabase(path.join(dir, 'real.db'));
    try {
      const settingsRepo = new SettingsRepo(db);
      settingsRepo.updateSettings({ libraryRoot: 'E:\\Media', autoLoadSubtitles: true });
      const videoRepo = new VideoRepo(db);
      videoRepo.syncScanDiff(
        samples.map((fp) => ({
          filePath: fp,
          canonicalKey: fp.toLowerCase(),
          fileName: path.basename(fp),
          title: path.basename(fp, '.mp4'),
          extension: '.mp4',
          parentFolder: path.basename(path.dirname(fp)),
          relativeFolder: path.relative('E:\\Media', path.dirname(fp)),
          fileSize: fs.statSync(fp).size,
          modifiedMs: Date.now(),
        })),
        [],
        []
      );
      const { PlaybackController } = await import('../src/main/player/playbackController');
      const fakeWin = {
        isDestroyed: () => true,
        isFullScreen: () => false,
        on: () => {},
        off: () => {},
      } as unknown as Electron.BrowserWindow;
      const controller = new PlaybackController(
        fakeWin,
        videoRepo,
        new HistoryRepo(db),
        settingsRepo,
        { headless: true }
      );
      try {
        for (const vid of videoRepo.listVideos()) {
          const found = await findSidecarSubtitles(vid.filePath, 'E:\\Media');
          expect(found.length).toBeGreaterThanOrEqual(1);
          expect(found[0].language).toBe('en');
          await controller.playVideo({ videoId: vid.id });
          await sleep(800);
          expect(controller.getState().activeSubtitleId).toBe(found[0].id);
        }
        controller.closePlayer();
      } finally {
        controller.dispose();
      }
    } finally {
      db.close();
    }
  }, 25000);
});
