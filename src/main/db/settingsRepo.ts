import type { DatabaseSync, StatementSync } from 'node:sqlite';
import {
  COMPLETION_THRESHOLD_PERCENT,
  DEFAULT_LIBRARY_ROOT,
  RESUME_THRESHOLD_SECONDS,
} from '../../shared/constants';
import type {
  AccentColorId,
  AppSettings,
  CardDensity,
  SettingsUpdateInput,
} from '../../shared/types';
import { runInTransaction } from './database';
import { getActiveProfileId } from './profileRepo';

const VALID_ACCENTS = new Set<AccentColorId>(['red', 'blue', 'emerald', 'amber', 'violet']);
const VALID_DENSITIES = new Set<CardDensity>(['compact', 'comfortable', 'large']);

function sanitizeAccent(raw: string | undefined): AccentColorId {
  return raw && VALID_ACCENTS.has(raw as AccentColorId) ? (raw as AccentColorId) : 'red';
}

function sanitizeDensity(raw: string | undefined): CardDensity {
  return raw && VALID_DENSITIES.has(raw as CardDensity) ? (raw as CardDensity) : 'comfortable';
}

function maskSecret(raw: string | undefined): string | null {
  if (!raw || raw.trim().length === 0) return null;
  const trimmed = raw.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export class SettingsRepo {
  private readonly getStmt: StatementSync;
  private readonly setStmt: StatementSync;
  private readonly delStmt: StatementSync;
  private readonly allStmt: StatementSync;

  constructor(private readonly db: DatabaseSync) {
    this.getStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
    this.setStmt = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    this.delStmt = db.prepare('DELETE FROM settings WHERE key = ?');
    this.allStmt = db.prepare('SELECT key, value FROM settings');
  }

  getString(key: string, fallback: string): string {
    const row = this.getStmt.get(key) as { value: string } | undefined;
    return row ? row.value : fallback;
  }

  setString(key: string, value: string): void {
    this.setStmt.run(key, value);
  }

  getTmdbApiKey(): string | null {
    const row = this.getStmt.get('tmdbApiKey') as { value: string } | undefined;
    const trimmed = row?.value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
  }

  getAllSettings(): AppSettings {
    const rows = this.allStmt.all() as Array<{ key: string; value: string }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const rawTmdb = map.get('tmdbApiKey')?.trim();

    return {
      libraryRoot: map.get('libraryRoot') ?? DEFAULT_LIBRARY_ROOT,
      autoScanOnLaunch: (map.get('autoScanOnLaunch') ?? 'true') === 'true',
      autoLoadSubtitles: (map.get('autoLoadSubtitles') ?? 'true') === 'true',
      askProfileOnLaunch: (map.get('askProfileOnLaunch') ?? 'true') === 'true',
      activeProfileId: getActiveProfileId(this.db),
      showFileInfoTags: (map.get('showFileInfoTags') ?? 'false') === 'true',
      showDurationBadges: (map.get('showDurationBadges') ?? 'true') === 'true',
      showCardActionBar: (map.get('showCardActionBar') ?? 'true') === 'true',
      showMediaTypeBadges: (map.get('showMediaTypeBadges') ?? 'true') === 'true',
      showRatingsAndYear: (map.get('showRatingsAndYear') ?? 'true') === 'true',
      accentColor: sanitizeAccent(map.get('accentColor')),
      cardDensity: sanitizeDensity(map.get('cardDensity')),
      defaultVolume: clampNumber(Number(map.get('defaultVolume') ?? 85), 0, 100, 85),
      defaultRate: clampNumber(Number(map.get('defaultRate') ?? 1), 0.25, 4, 1),
      resumeThresholdSeconds: clampNumber(
        Number(map.get('resumeThresholdSeconds') ?? RESUME_THRESHOLD_SECONDS),
        0,
        120,
        RESUME_THRESHOLD_SECONDS
      ),
      completionThresholdPercent: clampNumber(
        Number(map.get('completionThresholdPercent') ?? COMPLETION_THRESHOLD_PERCENT),
        50,
        100,
        COMPLETION_THRESHOLD_PERCENT
      ),
      hasTmdbApiKey: Boolean(rawTmdb && rawTmdb.length > 0),
      tmdbApiKeyMasked: maskSecret(rawTmdb),
    };
  }

  updateSettings(patch: SettingsUpdateInput & { libraryRoot?: string }): AppSettings {
    runInTransaction(this.db, () => {
      if (patch.libraryRoot !== undefined) {
        this.setString('libraryRoot', patch.libraryRoot);
      }
      if (patch.autoScanOnLaunch !== undefined) {
        this.setString('autoScanOnLaunch', String(patch.autoScanOnLaunch));
      }
      if (patch.autoLoadSubtitles !== undefined) {
        this.setString('autoLoadSubtitles', String(patch.autoLoadSubtitles));
      }
      if (patch.askProfileOnLaunch !== undefined) {
        this.setString('askProfileOnLaunch', String(patch.askProfileOnLaunch));
      }
      if (patch.showFileInfoTags !== undefined) {
        this.setString('showFileInfoTags', String(patch.showFileInfoTags));
      }
      if (patch.showDurationBadges !== undefined) {
        this.setString('showDurationBadges', String(patch.showDurationBadges));
      }
      if (patch.showCardActionBar !== undefined) {
        this.setString('showCardActionBar', String(patch.showCardActionBar));
      }
      if (patch.showMediaTypeBadges !== undefined) {
        this.setString('showMediaTypeBadges', String(patch.showMediaTypeBadges));
      }
      if (patch.showRatingsAndYear !== undefined) {
        this.setString('showRatingsAndYear', String(patch.showRatingsAndYear));
      }
      if (patch.accentColor !== undefined) {
        this.setString('accentColor', sanitizeAccent(patch.accentColor));
      }
      if (patch.cardDensity !== undefined) {
        this.setString('cardDensity', sanitizeDensity(patch.cardDensity));
      }
      if (patch.defaultVolume !== undefined) {
        this.setString('defaultVolume', String(clampNumber(patch.defaultVolume, 0, 100, 85)));
      }
      if (patch.defaultRate !== undefined) {
        this.setString('defaultRate', String(clampNumber(patch.defaultRate, 0.25, 4, 1)));
      }
      if (patch.resumeThresholdSeconds !== undefined) {
        this.setString(
          'resumeThresholdSeconds',
          String(clampNumber(patch.resumeThresholdSeconds, 0, 120, RESUME_THRESHOLD_SECONDS))
        );
      }
      if (patch.completionThresholdPercent !== undefined) {
        this.setString(
          'completionThresholdPercent',
          String(
            clampNumber(patch.completionThresholdPercent, 50, 100, COMPLETION_THRESHOLD_PERCENT)
          )
        );
      }
      if (patch.tmdbApiKey !== undefined) {
        const cleaned = patch.tmdbApiKey ? patch.tmdbApiKey.trim() : '';
        if (!cleaned) {
          this.delStmt.run('tmdbApiKey');
        } else {
          this.setString('tmdbApiKey', cleaned);
        }
      }
    });
    return this.getAllSettings();
  }
}

function clampNumber(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}
