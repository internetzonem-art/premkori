interface BrandMarkProps {
  size?: number;
  className?: string;
}

export const PREMKORI_APP_LOGO_URL =
  '/assets/aistudio/Glossy_Green_Prem_Kori_Call_Logo_51530630.png';

/**
 * Displays the official PREM KORI app logo image provided by the owner.
 */
export function PremkoriLogoIcon({ size = 36, className = '' }: BrandMarkProps) {
  return (
    <img
      src={PREMKORI_APP_LOGO_URL}
      width={size}
      height={size}
      alt="PREMKORI logo"
      className={`object-contain rounded-xl select-none ${className}`}
      style={{ width: size, height: size }}
      draggable={false}
    />
  );
}
