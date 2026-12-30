import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  AUDIO_LANGUAGE_OPTIONS,
  PROFILE_AVATAR_COLORS,
  PROFILE_AVATAR_STYLES,
} from '@shared/constants';
import type {
  AudioLanguagePreference,
  AvatarStyleId,
  CreateProfileInput,
  UpdateProfileInput,
  UserProfile,
} from '@shared/types';
import { ProfileAvatar } from './ProfileAvatar';

interface ProfileEditorModalProps {
  profile: UserProfile | null;
  canDelete: boolean;
  onClose: () => void;
  onSave: (payload: CreateProfileInput | UpdateProfileInput, isEdit: boolean) => Promise<void>;
  onDelete?: (profileId: number) => Promise<void>;
}

const STYLE_LABELS: Record<AvatarStyleId, string> = {
  'classic-smile': 'Classic',
  sunglasses: 'Cool',
  visor: 'Visor',
  whiskers: 'Cat',
  robot: 'Bot',
  bolt: 'Bolt',
  star: 'Star',
  minimal: 'Calm',
};

export function ProfileEditorModal({
  profile,
  canDelete,
  onClose,
  onSave,
  onDelete,
}: ProfileEditorModalProps) {
  const isEdit = Boolean(profile);
  const [name, setName] = useState(profile?.name ?? '');
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyleId>(
    profile?.avatarStyle ?? 'classic-smile'
  );
  const [avatarColor, setAvatarColor] = useState<string>(
    profile?.avatarColor ?? PROFILE_AVATAR_COLORS[1]
  );
  const [isKids, setIsKids] = useState(profile?.isKids ?? false);
  const [preferredAudioLang, setPreferredAudioLang] = useState<AudioLanguagePreference>(
    profile?.preferredAudioLang ?? 'default'
  );
  const [autoLoadSubtitles, setAutoLoadSubtitles] = useState(
    profile?.autoLoadSubtitles ?? true
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a profile name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (isEdit && profile) {
        await onSave(
          {
            id: profile.id,
            name: trimmed,
            avatarStyle,
            avatarColor,
            isKids,
            preferredAudioLang,
            autoLoadSubtitles,
          },
          true
        );
      } else {
        await onSave(
          {
            name: trimmed,
            avatarStyle,
            avatarColor,
            isKids,
            preferredAudioLang,
            autoLoadSubtitles,
          },
          false
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!profile || !onDelete || !canDelete) return;
    setSaving(true);
    setError(null);
    try {
      await onDelete(profile.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      style={{ zIndex: 130 }}
    >
      <div
        className="modal-panel"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 560, padding: 26, display: 'flex', flexDirection: 'column', gap: 20 }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>
            {isEdit ? 'Edit Profile' : 'Add Profile'}
          </h2>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            aria-label="Close profile editor"
            style={{ padding: 6 }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <ProfileAvatar
              styleId={avatarStyle}
              color={avatarColor}
              size={92}
              isKids={isKids}
              borderRadius={12}
            />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label htmlFor="profile-name-input" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Profile Name
              </label>
              <input
                id="profile-name-input"
                type="text"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Alex, Sam, Family, Kids"
                autoFocus
                style={{
                  padding: '10px 14px',
                  borderRadius: 8,
                  background: '#141414',
                  border: '1px solid var(--border-strong)',
                  color: '#fff',
                  fontSize: 15,
                  outline: 'none',
                }}
              />
              {error && <div style={{ fontSize: 12.5, color: '#ff8a8f' }}>{error}</div>}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Avatar Style
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {PROFILE_AVATAR_STYLES.map((styleId) => {
                const selected = avatarStyle === styleId;
                return (
                  <button
                    key={styleId}
                    type="button"
                    onClick={() => setAvatarStyle(styleId)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 5,
                      padding: 8,
                      borderRadius: 10,
                      background: selected ? 'rgba(255,255,255,0.12)' : '#141414',
                      border: selected ? '2px solid #fff' : '1px solid var(--border-subtle)',
                      color: '#fff',
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <ProfileAvatar styleId={styleId} color={avatarColor} size={42} borderRadius={8} />
                    <span>{STYLE_LABELS[styleId]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Avatar Color
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {PROFILE_AVATAR_COLORS.map((hex) => {
                const selected = avatarColor.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAvatarColor(hex)}
                    aria-label={`Color ${hex}`}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 8,
                      background: hex,
                      border: selected ? '2.5px solid #fff' : '2px solid transparent',
                      boxShadow: selected ? '0 0 0 2px rgba(255,255,255,0.3)' : 'none',
                      cursor: 'pointer',
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div style={dividerRowStyle}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Preferred Audio Language</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Auto-select matching audio track on multi-audio videos
              </div>
            </div>
            <select
              value={preferredAudioLang}
              onChange={(e) => setPreferredAudioLang(e.target.value as AudioLanguagePreference)}
              style={selectStyle}
            >
              {AUDIO_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <label style={{ ...dividerRowStyle, cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Auto-load sidecar subtitles</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Automatically load matching external subtitles for this profile
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoLoadSubtitles}
              onChange={(e) => setAutoLoadSubtitles(e.target.checked)}
              style={{ width: 17, height: 17, accentColor: 'var(--accent-red)' }}
            />
          </label>

          <label style={{ ...dividerRowStyle, cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Kids profile badge</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Marks this profile tile with a Kids badge on the switcher
              </div>
            </div>
            <input
              type="checkbox"
              checked={isKids}
              onChange={(e) => setIsKids(e.target.checked)}
              style={{ width: 17, height: 17, accentColor: '#eab308' }}
            />
          </label>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              paddingTop: 12,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <div>
              {isEdit && onDelete && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={!canDelete || saving}
                  onClick={() => void handleDelete()}
                  title={canDelete ? 'Delete profile and its watch history/playlists' : 'At least one profile must remain'}
                  style={{ color: canDelete ? '#ff8a8f' : 'var(--text-muted)' }}
                >
                  <Trash2 size={15} />
                  Delete Profile
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Profile'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

const dividerRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 14,
  paddingTop: 12,
  borderTop: '1px solid var(--border-subtle)',
};

const selectStyle: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 8,
  background: '#141414',
  border: '1px solid var(--border-strong)',
  color: '#fff',
  fontSize: 13.5,
};
