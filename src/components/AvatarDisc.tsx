import { useState } from 'react';
import { getAvatarOption } from '../lib/avatars.ts';
import type { AvatarId } from '../shared/types.ts';

interface AvatarDiscProps {
  avatarId: AvatarId;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  className?: string;
  label?: string;
}

const sizeMap = {
  xs: 'h-6 w-6',
  sm: 'h-8 w-8',
  md: 'h-11 w-11',
  lg: 'h-14 w-14',
  xl: 'h-20 w-20',
};

const dotSizeMap = {
  xs: 'h-2 w-2 border-[1.5px]',
  sm: 'h-2.5 w-2.5 border-2',
  md: 'h-3 w-3 border-2',
  lg: 'h-3.5 w-3.5 border-2',
  xl: 'h-4 w-4 border-2',
};

export function AvatarDisc({ avatarId, size = 'md', online, className = '', label }: AvatarDiscProps) {
  const option = getAvatarOption(avatarId);
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className={`relative shrink-0 ${sizeMap[size]} ${className}`}>
      <div
        className="h-full w-full overflow-hidden rounded-full border border-[var(--border-hairline)] shadow-sm"
        style={{ background: option.gradient }}
        aria-label={label ?? option.label}
      >
        {option.image && !imgFailed ? (
          <img
            src={option.image}
            alt={label ?? option.label}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <div
              className="h-1/2 w-1/2 rounded-full opacity-40 blur-[2px]"
              style={{ background: option.accent }}
            />
          </div>
        )}
      </div>
      {typeof online === 'boolean' && (
        <span
          aria-label={online ? 'Online now' : 'Offline'}
          title={online ? 'Online now' : 'Offline'}
          className={`absolute bottom-0 right-0 rounded-full border-[var(--bg-canvas)] ${dotSizeMap[size]} ${
            online ? 'bg-emerald-400' : 'bg-[var(--text-muted)]/60'
          }`}
        />
      )}
    </div>
  );
}
