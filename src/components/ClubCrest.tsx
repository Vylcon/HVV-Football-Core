import React from 'react';

interface ClubCrestProps {
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  label?: string;
  size?: number;
  isHouthalen?: boolean;
}

export const ClubCrest: React.FC<ClubCrestProps> = ({
  primaryColor = '#00A859',
  secondaryColor = '#F4C430',
  accentColor = '#D92B2B',
  label = 'HVV',
  size = 40,
  isHouthalen = true,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label={label}
      className="shrink-0 drop-shadow-sm"
    >
      <path
        d="M10 10C10 8.5 11.2 7 13 7H51C52.8 7 54 8.5 54 10V31C54 45.5 41.5 54.5 32 58C22.5 54.5 10 45.5 10 31V10Z"
        fill="#0F172A"
        stroke={secondaryColor}
        strokeWidth="3"
      />
      {isHouthalen ? (
        <>
          <clipPath id="hvv-shield-clip">
            <path d="M13 10H51V31C51 43.2 40.2 51.4 32 54.6C23.8 51.4 13 43.2 13 31V10Z" />
          </clipPath>
          <g clipPath="url(#hvv-shield-clip)">
            <rect x="12" y="9" width="13.5" height="47" fill={accentColor} />
            <rect x="25.5" y="9" width="13" height="47" fill={secondaryColor} />
            <rect x="38.5" y="9" width="13.5" height="47" fill={primaryColor} />
            <rect x="12" y="9" width="40" height="47" fill="url(#hvv-gloss)" opacity="0.22" />
          </g>
          <circle cx="32" cy="27" r="10.5" fill="#0B1018" stroke={secondaryColor} strokeWidth="2" />
          <text
            x="32"
            y="31"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="10.5"
            fontWeight="800"
            fontFamily="Barlow Condensed, sans-serif"
            letterSpacing="0.5"
          >
            HVV
          </text>
          <text
            x="32"
            y="47"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="7"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            2402
          </text>
        </>
      ) : (
        <>
          <path
            d="M13 10H51V31C51 43.2 40.2 51.4 32 54.6C23.8 51.4 13 43.2 13 31V10Z"
            fill={primaryColor}
          />
          <path d="M13 24H51V32H13V24Z" fill={secondaryColor} opacity="0.9" />
          <text
            x="32"
            y="46"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="11"
            fontWeight="800"
            fontFamily="Barlow Condensed, sans-serif"
          >
            {label.slice(0, 3)}
          </text>
        </>
      )}
      <defs>
        <linearGradient id="hvv-gloss" x1="12" y1="9" x2="52" y2="56" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#000000" />
        </linearGradient>
      </defs>
    </svg>
  );
};
