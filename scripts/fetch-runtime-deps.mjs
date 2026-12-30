import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);

const VLC_ZIP_URL =
  'https://download.videolan.org/pub/videolan/vlc/3.0.24/win64/vlc-3.0.24-win64.zip';
const VLC_SHA256_URL =
  'https://download.videolan.org/pub/videolan/vlc/3.0.24/win64/vlc-3.0.24-win64.zip.sha256';

const BIN_ROOT = path.resolve(process.cwd(), 'resources', 'bin', 'win-x64');
const VLC_DIR = path.join(BIN_ROOT, 'vlc');

function copyFfmpegBinaries() {
  fs.mkdirSync(BIN_ROOT, { recursive: true });
  const ffmpegSrc = require('ffmpeg-static');
  const ffprobeSrc = require('ffprobe-static').path;

  const ffmpegDst = path.join(BIN_ROOT, 'ffmpeg.exe');
  const ffprobeDst = path.join(BIN_ROOT, 'ffprobe.exe');

  if (ffmpegSrc && fs.existsSync(ffmpegSrc)) {
    fs.copyFileSync(ffmpegSrc, ffmpegDst);
    console.log('Staged ffmpeg.exe ->', ffmpegDst);
  } else {
    throw new Error('ffmpeg-static binary missing');
  }

  if (ffprobeSrc && fs.existsSync(ffprobeSrc)) {
    fs.copyFileSync(ffprobeSrc, ffprobeDst);
    console.log('Staged ffprobe.exe ->', ffprobeDst);
  } else {
    throw new Error('ffprobe-static binary missing');
  }
}

function downloadAndStageVlc() {
  const marker = path.join(VLC_DIR, 'libvlc.dll');
  const coreMarker = path.join(VLC_DIR, 'libvlccore.dll');
  const pluginsMarker = path.join(VLC_DIR, 'plugins');
  if (fs.existsSync(marker) && fs.existsSync(coreMarker) && fs.existsSync(pluginsMarker)) {
    console.log('libVLC 64-bit runtime already staged at', VLC_DIR);
    return;
  }

  const cacheDir = path.resolve(BIN_ROOT, '.cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const zipPath = path.join(cacheDir, 'vlc-3.0.24-win64.zip');
  const shaPath = path.join(cacheDir, 'vlc-3.0.24-win64.zip.sha256');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'myvideos-vlc-'));
  const extractDir = path.join(tmpDir, 'extracted');

  try {
    console.log('Downloading official 64-bit libVLC checksum...');
    let res = spawnSync(
      'curl.exe',
      ['-fL', '--retry', '5', '--retry-all-errors', '-o', shaPath, VLC_SHA256_URL],
      { stdio: 'inherit' }
    );
    if (res.status !== 0) {
      throw new Error(`Failed to download VLC sha256 (exit ${res.status})`);
    }
    const expectedSha = fs.readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0].toLowerCase();

    console.log('Downloading official 64-bit libVLC archive...');
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      res = spawnSync(
        'curl.exe',
        [
          '-fL',
          '--retry',
          '5',
          '--retry-all-errors',
          '--speed-limit',
          '10240',
          '--speed-time',
          '15',
          '-C',
          '-',
          '-o',
          zipPath,
          VLC_ZIP_URL,
        ],
        { stdio: 'inherit' }
      );
      if (res.status === 0) break;
      console.log(`VLC download attempt ${attempt} interrupted (code ${res.status}); resuming...`);
    }
    if (res.status !== 0) {
      throw new Error(`Failed to download VLC zip (exit ${res.status})`);
    }

    const actualSha = crypto
      .createHash('sha256')
      .update(fs.readFileSync(zipPath))
      .digest('hex')
      .toLowerCase();
    if (expectedSha && actualSha !== expectedSha) {
      throw new Error(`VLC SHA256 mismatch! Expected ${expectedSha}, got ${actualSha}`);
    }
    console.log('Verified VLC SHA256:', actualSha);

    fs.mkdirSync(extractDir, { recursive: true });
    console.log('Extracting libVLC archive...');
    const tarRes = spawnSync('tar.exe', ['-xf', zipPath, '-C', extractDir], {
      stdio: 'inherit',
    });
    if (tarRes.status !== 0) {
      throw new Error(`tar.exe failed extracting VLC zip (exit ${tarRes.status})`);
    }

    const entries = fs.readdirSync(extractDir, { withFileTypes: true });
    const innerFolder = entries.find((e) => e.isDirectory() && e.name.startsWith('vlc-'));
    const sourceRoot = innerFolder ? path.join(extractDir, innerFolder.name) : extractDir;

    fs.rmSync(VLC_DIR, { recursive: true, force: true });
    fs.mkdirSync(VLC_DIR, { recursive: true });

    for (const fileName of ['libvlc.dll', 'libvlccore.dll', 'COPYING.txt', 'AUTHORS.txt']) {
      const src = path.join(sourceRoot, fileName);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(VLC_DIR, fileName));
      }
    }

    for (const folderName of ['plugins', 'lua']) {
      const src = path.join(sourceRoot, folderName);
      if (fs.existsSync(src)) {
        fs.cpSync(src, path.join(VLC_DIR, folderName), { recursive: true });
      }
    }

    // Generate plugins.dat cache if vlc-cache-gen.exe exists in archive
    const cacheGen = path.join(sourceRoot, 'vlc-cache-gen.exe');
    const pluginsDst = path.join(VLC_DIR, 'plugins');
    if (fs.existsSync(cacheGen) && fs.existsSync(pluginsDst)) {
      spawnSync(cacheGen, [pluginsDst], { windowsHide: true });
    }

    console.log('Staged 64-bit libVLC runtime ->', VLC_DIR);
    fs.rmSync(cacheDir, { recursive: true, force: true });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

copyFfmpegBinaries();
downloadAndStageVlc();
