import type { DatabaseSync } from 'node:sqlite';
import {
  AUDIO_LANGUAGE_OPTIONS,
  PROFILE_AVATAR_COLORS,
  PROFILE_AVATAR_STYLES,
} from '../../shared/constants';
import type {
  AudioLanguagePreference,
  AvatarStyleId,
  CreateProfileInput,
  UpdateProfileInput,
  UserProfile,
} from '../../shared/types';
import { runInTransaction } from './database';

interface RawProfileRow {
  id: number;
  name: string;
  avatar_style: string;
  avatar_color: string;
  is_kids: number;
  preferred_audio_lang: string;
  auto_load_subtitles: number;
  created_at: number;
  updated_at: number;
}

const VALID_STYLES = new Set<string>(PROFILE_AVATAR_STYLES);
const VALID_COLORS = new Set<string>(PROFILE_AVATAR_COLORS.map((c) => c.toLowerCase()));
const VALID_AUDIO_LANGS = new Set<string>(AUDIO_LANGUAGE_OPTIONS.map((o) => o.code));

function sanitizeName(raw: string): string {
  const trimmed = raw.trim().slice(0, 40);
  if (!trimmed) {
    throw new Error('Profile name cannot be empty.');
  }
  return trimmed;
}

function sanitizeAvatarStyle(raw: string | undefined): AvatarStyleId {
  return raw && VALID_STYLES.has(raw) ? (raw as AvatarStyleId) : 'classic-smile';
}

function sanitizeAvatarColor(raw: string | undefined): string {
  if (!raw) return PROFILE_AVATAR_COLORS[0];
  const lower = raw.trim().toLowerCase();
  if (VALID_COLORS.has(lower) || /^#[0-9a-f]{6}$/.test(lower)) {
    return lower;
  }
  return PROFILE_AVATAR_COLORS[0];
}

function sanitizeAudioLang(raw: string | undefined): AudioLanguagePreference {
  return raw && VALID_AUDIO_LANGS.has(raw) ? (raw as AudioLanguagePreference) : 'default';
}

function mapProfile(row: RawProfileRow): UserProfile {
  return {
    id: row.id,
    name: row.name,
    avatarStyle: sanitizeAvatarStyle(row.avatar_style),
    avatarColor: sanitizeAvatarColor(row.avatar_color),
    isKids: row.is_kids === 1,
    preferredAudioLang: sanitizeAudioLang(row.preferred_audio_lang),
    autoLoadSubtitles: row.auto_load_subtitles === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getActiveProfileId(db: DatabaseSync): number {
  const settingRow = db
    .prepare(`SELECT value FROM settings WHERE key = 'activeProfileId'`)
    .get() as { value: string } | undefined;
  const candidate = settingRow ? Number(settingRow.value) : NaN;
  if (Number.isInteger(candidate)) {
    const exists = db
      .prepare('SELECT id FROM profiles WHERE id = ?')
      .get(candidate) as { id: number } | undefined;
    if (exists) {
      return exists.id;
    }
  }

  const first = db
    .prepare('SELECT id FROM profiles ORDER BY id ASC LIMIT 1')
    .get() as { id: number } | undefined;
  if (first) {
    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('activeProfileId', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(String(first.id));
    return first.id;
  }

  const now = Date.now();
  const info = db
    .prepare(
      `INSERT INTO profiles (
        name, avatar_style, avatar_color, is_kids, preferred_audio_lang,
        auto_load_subtitles, created_at, updated_at
      ) VALUES ('Main', 'classic-smile', '#e50914', 0, 'default', 1, ?, ?)`
    )
    .run(now, now);
  const newId = Number(info.lastInsertRowid);
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('activeProfileId', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(String(newId));
  return newId;
}

export class ProfileRepo {
  constructor(private readonly db: DatabaseSync) {}

  listProfiles(): UserProfile[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, avatar_style, avatar_color, is_kids, preferred_audio_lang,
                auto_load_subtitles, created_at, updated_at
         FROM profiles
         ORDER BY id ASC`
      )
      .all() as unknown as RawProfileRow[];
    return rows.map(mapProfile);
  }

  getById(id: number): UserProfile | null {
    const row = this.db
      .prepare(
        `SELECT id, name, avatar_style, avatar_color, is_kids, preferred_audio_lang,
                auto_load_subtitles, created_at, updated_at
         FROM profiles
         WHERE id = ?`
      )
      .get(id) as unknown as RawProfileRow | undefined;
    return row ? mapProfile(row) : null;
  }

  getActiveProfileId(): number {
    return getActiveProfileId(this.db);
  }

  getActiveProfile(): UserProfile {
    const id = getActiveProfileId(this.db);
    const profile = this.getById(id);
    if (!profile) {
      throw new Error('Active profile could not be resolved.');
    }
    return profile;
  }

  setActiveProfile(id: number): UserProfile {
    const target = this.getById(id);
    if (!target) {
      throw new Error(`Profile #${id} not found.`);
    }
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES ('activeProfileId', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(String(target.id));
    return target;
  }

  createProfile(input: CreateProfileInput): UserProfile {
    const name = sanitizeName(input.name);
    const avatarStyle = sanitizeAvatarStyle(input.avatarStyle);
    const avatarColor = sanitizeAvatarColor(input.avatarColor);
    const isKids = input.isKids === true ? 1 : 0;
    const preferredAudioLang = sanitizeAudioLang(input.preferredAudioLang);
    const autoLoadSubtitles = input.autoLoadSubtitles === false ? 0 : 1;
    const now = Date.now();

    const info = this.db
      .prepare(
        `INSERT INTO profiles (
          name, avatar_style, avatar_color, is_kids, preferred_audio_lang,
          auto_load_subtitles, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(name, avatarStyle, avatarColor, isKids, preferredAudioLang, autoLoadSubtitles, now, now);

    const created = this.getById(Number(info.lastInsertRowid));
    if (!created) {
      throw new Error('Failed to create profile.');
    }
    return created;
  }

  updateProfile(input: UpdateProfileInput): UserProfile {
    const existing = this.getById(input.id);
    if (!existing) {
      throw new Error(`Profile #${input.id} not found.`);
    }
    const name = input.name !== undefined ? sanitizeName(input.name) : existing.name;
    const avatarStyle =
      input.avatarStyle !== undefined
        ? sanitizeAvatarStyle(input.avatarStyle)
        : existing.avatarStyle;
    const avatarColor =
      input.avatarColor !== undefined
        ? sanitizeAvatarColor(input.avatarColor)
        : existing.avatarColor;
    const isKids = input.isKids !== undefined ? (input.isKids ? 1 : 0) : existing.isKids ? 1 : 0;
    const preferredAudioLang =
      input.preferredAudioLang !== undefined
        ? sanitizeAudioLang(input.preferredAudioLang)
        : existing.preferredAudioLang;
    const autoLoadSubtitles =
      input.autoLoadSubtitles !== undefined
        ? input.autoLoadSubtitles
          ? 1
          : 0
        : existing.autoLoadSubtitles
          ? 1
          : 0;
    const now = Date.now();

    this.db
      .prepare(
        `UPDATE profiles
         SET name = ?,
             avatar_style = ?,
             avatar_color = ?,
             is_kids = ?,
             preferred_audio_lang = ?,
             auto_load_subtitles = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        name,
        avatarStyle,
        avatarColor,
        isKids,
        preferredAudioLang,
        autoLoadSubtitles,
        now,
        input.id
      );

    return this.getById(input.id)!;
  }

  deleteProfile(id: number): UserProfile {
    return runInTransaction(this.db, () => {
      const countRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM profiles')
        .get() as { cnt: number };
      if (countRow.cnt <= 1) {
        throw new Error('At least one profile must remain.');
      }
      const existing = this.getById(id);
      if (!existing) {
        throw new Error(`Profile #${id} not found.`);
      }
      const wasActive = this.getActiveProfileId() === id;
      this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
      if (wasActive) {
        const next = this.listProfiles()[0];
        this.setActiveProfile(next.id);
        return next;
      }
      return this.getActiveProfile();
    });
  }
}
