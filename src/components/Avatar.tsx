import { useState } from 'react';
import { formatSafeAvatarUrl, getInitials } from '../lib/format';

interface AvatarProps {
  name: string;
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showOnline?: boolean;
  isOnline?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-24 w-24 text-2xl',
};

const DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-2 w-2',
  sm: 'h-2.5 w-2.5',
  md: 'h-3 w-3',
  lg: 'h-3.5 w-3.5',
  xl: 'h-4 w-4',
};

export function Avatar({
  name,
  src,
  size = 'md',
  showOnline = false,
  isOnline = false,
  className = '',
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeSrc = formatSafeAvatarUrl(src);
  const shouldShowImage = Boolean(safeSrc) && !imgFailed;

  return (
    <div className={`relative shrink-0 ${className}`}>
      <div
        className={`${SIZE_CLASSES[size]} rounded-full overflow-hidden flex items-center justify-center font-display font-semibold bg-[#E2EFE6] text-[#15803D] border border-[#CFE3D6] select-none`}
      >
        {shouldShowImage ? (
          <img
            src={safeSrc!}
            alt={`${name} profile photo`}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span>{getInitials(name)}</span>
        )}
      </div>
      {showOnline && isOnline && (
        <span
          title="Online"
          className={`${DOT_CLASSES[size]} absolute bottom-0 right-0 rounded-full bg-[#16A34A] ring-2 ring-white`}
        />
      )}
    </div>
  );
}
