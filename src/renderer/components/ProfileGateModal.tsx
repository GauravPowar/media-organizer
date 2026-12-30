import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { AUDIO_LANGUAGE_OPTIONS } from '@shared/constants';
import type { CreateProfileInput, UpdateProfileInput, UserProfile } from '@shared/types';
import { ProfileAvatar } from './ProfileAvatar';
import { ProfileEditorModal } from './ProfileEditorModal';

interface ProfileGateModalProps {
  profiles: UserProfile[];
  activeProfileId: number;
  askProfileOnLaunch: boolean;
  onSelectProfile: (profileId: number) => Promise<void>;
  onCreateProfile: (input: CreateProfileInput) => Promise<void>;
  onUpdateProfile: (input: UpdateProfileInput) => Promise<void>;
  onDeleteProfile: (profileId: number) => Promise<void>;
  onToggleAskOnLaunch: (enabled: boolean) => Promise<void>;
}

export function ProfileGateModal({
  profiles,
  activeProfileId,
  askProfileOnLaunch,
  onSelectProfile,
  onCreateProfile,
  onUpdateProfile,
  onDeleteProfile,
  onToggleAskOnLaunch,
}: ProfileGateModalProps) {
  const [manageMode, setManageMode] = useState(false);
  const [editorTarget, setEditorTarget] = useState<{ mode: 'create' | 'edit'; profile: UserProfile | null } | null>(null);

  const langLabel = (code: string) =>
    AUDIO_LANGUAGE_OPTIONS.find((o) => o.code === code)?.label ?? null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 110,
        background:
          'radial-gradient(circle at 50% 0%, rgba(229, 9, 20, 0.16), transparent 45%), #111111',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '40px 28px',
        gap: 36,
      }}
    >
      <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h1
          style={{
            margin: 0,
            fontSize: 'clamp(30px, 4vw, 48px)',
            fontWeight: 700,
            letterSpacing: '-0.025em',
            color: '#fff',
          }}
        >
          {manageMode ? 'Manage Profiles' : "Who's watching?"}
        </h1>
        <p style={{ margin: 0, fontSize: 15, color: 'var(--text-secondary)' }}>
          {manageMode
            ? 'Select a profile to edit name, avatar, audio language, or subtitle defaults.'
            : 'Each profile keeps its own Continue Watching, history, playlists, and audio preference.'}
        </p>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'flex-start',
          gap: 28,
          maxWidth: 960,
        }}
      >
        {profiles.map((profile) => {
          const isCurrent = profile.id === activeProfileId;
          const audioPref =
            profile.preferredAudioLang !== 'default' ? langLabel(profile.preferredAudioLang) : null;

          return (
            <button
              key={profile.id}
              type="button"
              data-profile-id={profile.id}
              onClick={() => {
                if (manageMode) {
                  setEditorTarget({ mode: 'edit', profile });
                } else {
                  void onSelectProfile(profile.id);
                }
              }}
              className="profile-tile-btn"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
                cursor: 'pointer',
                width: 146,
                color: '#d4d4d4',
              }}
            >
              <div
                className="profile-tile-avatar"
                style={{
                  position: 'relative',
                  borderRadius: 12,
                  padding: 3,
                  border: isCurrent && !manageMode ? '3px solid rgba(255,255,255,0.65)' : '3px solid transparent',
                  transition: 'transform 180ms ease, border-color 180ms ease',
                }}
              >
                <ProfileAvatar
                  styleId={profile.avatarStyle}
                  color={profile.avatarColor}
                  size={134}
                  isKids={profile.isKids}
                  borderRadius={9}
                />
                {manageMode && (
                  <div
                    style={{
                      position: 'absolute',
                      inset: 3,
                      borderRadius: 9,
                      background: 'rgba(0,0,0,0.52)',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 999,
                        border: '2px solid #fff',
                        display: 'grid',
                        placeItems: 'center',
                        color: '#fff',
                      }}
                    >
                      <Pencil size={20} />
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, maxWidth: '100%' }}>
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: 600,
                    color: '#f5f5f5',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: '100%',
                  }}
                >
                  {profile.name}
                </span>
                {audioPref && (
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Audio: {audioPref}
                  </span>
                )}
              </div>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setEditorTarget({ mode: 'create', profile: null })}
          className="profile-tile-btn"
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
            cursor: 'pointer',
            width: 146,
            color: 'var(--text-secondary)',
          }}
        >
          <div
            className="profile-tile-avatar"
            style={{
              width: 140,
              height: 140,
              borderRadius: 12,
              border: '2px dashed rgba(255,255,255,0.28)',
              background: 'rgba(255,255,255,0.04)',
              display: 'grid',
              placeItems: 'center',
              transition: 'transform 180ms ease, border-color 180ms ease, background 180ms ease',
            }}
          >
            <Plus size={44} color="rgba(255,255,255,0.72)" />
          </div>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Add Profile</span>
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <button
          type="button"
          className={manageMode ? 'btn btn-primary' : 'btn btn-secondary'}
          onClick={() => setManageMode((v) => !v)}
          style={{ padding: '11px 28px', fontSize: 14.5, letterSpacing: '0.02em' }}
        >
          {manageMode ? 'Done' : 'Manage Profiles'}
        </button>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            color: 'var(--text-muted)',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={askProfileOnLaunch}
            onChange={(e) => void onToggleAskOnLaunch(e.target.checked)}
            style={{ width: 15, height: 15, accentColor: 'var(--accent-red)' }}
          />
          Ask who&apos;s watching on launch
        </label>
      </div>

      {editorTarget && (
        <ProfileEditorModal
          profile={editorTarget.profile}
          canDelete={profiles.length > 1}
          onClose={() => setEditorTarget(null)}
          onSave={async (payload, isEdit) => {
            if (isEdit) {
              await onUpdateProfile(payload as UpdateProfileInput);
            } else {
              await onCreateProfile(payload as CreateProfileInput);
            }
          }}
          onDelete={async (id) => {
            await onDeleteProfile(id);
          }}
        />
      )}
    </div>
  );
}
