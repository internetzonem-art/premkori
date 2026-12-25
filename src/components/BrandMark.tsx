interface BrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * Custom vector emblem: green chat bubble with white video camera icon inside.
 */
export function PremkoriLogoIcon({ size = 36, className = '' }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="PREMKORI logo"
      role="img"
    >
      <defs>
        <linearGradient id="pkBubbleGrad" x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22C55E" />
          <stop offset="100%" stopColor="#15803D" />
        </linearGradient>
      </defs>
      <path
        d="M24 4C12.954 4 4 12.059 4 22c0 4.462 1.808 8.545 4.802 11.682L6 43l10.217-3.284A21.39 21.39 0 0 0 24 40c11.046 0 20-8.059 20-18S35.046 4 24 4Z"
        fill="url(#pkBubbleGrad)"
      />
      <rect x="13" y="16.5" width="15.2" height="11" rx="2.6" fill="#FFFFFF" />
      <path d="M29.6 19.7L35.4 16.4V27.6L29.6 24.3V19.7Z" fill="#FFFFFF" />
    </svg>
  );
}
