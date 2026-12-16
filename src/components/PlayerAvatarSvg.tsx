import React from 'react';
import { AvatarStyle } from '../types/game';

interface PlayerAvatarSvgProps {
  avatar: AvatarStyle;
  number: number;
  size?: number;
}

/**
 * Stylized, intentionally vague U12 player avatar in official Houthalen VV colors
 * (Emerald green kit #00A859 for outfielders, neon lime-yellow #D4E830 for keepers).
 * Keeps youth players stylized and privacy-friendly without real facial photography.
 */
export const PlayerAvatarSvg: React.FC<PlayerAvatarSvgProps> = ({
  avatar,
  number,
  size = 96,
}) => {
  const jerseyColor = avatar.isGoalie ? '#D4E830' : '#00A859';
  const jerseyShade = avatar.isGoalie ? '#A3B814' : '#007E43';
  const collarColor = avatar.isGoalie ? '#111827' : '#F4C430';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="select-none"
      aria-hidden="true"
    >
      {/* Subtle stadium spotlight halo */}
      <circle cx="60" cy="54" r="46" fill={jerseyColor} opacity="0.14" />

      {/* Jersey torso & shoulders */}
      <path
        d="M22 114C24 89 36 77 60 77C84 77 96 89 98 114H22Z"
        fill={jerseyColor}
      />
      <path
        d="M60 77C84 77 96 89 98 114H60V77Z"
        fill={jerseyShade}
        opacity="0.45"
      />

      {/* Collar */}
      <path d="M46 77L60 88L74 77H46Z" fill={collarColor} />

      {/* Mini Houthalen crest on chest */}
      <path
        d="M74 88H84V95C84 99 79 102 79 102C79 102 74 99 74 95V88Z"
        fill="#F4C430"
        stroke="#0B1018"
        strokeWidth="1.2"
      />

      {/* Neck */}
      <rect x="52" y="64" width="16" height="16" rx="6" fill={avatar.skinTone} />

      {/* Stylized vague head silhouette (minimalist sport illustration) */}
      <ellipse cx="60" cy="48" rx="18" ry="21" fill={avatar.skinTone} />

      {/* Hair silhouette variants */}
      {avatar.hairStyle === 'curly' && (
        <path
          d="M40 44C39 30 48 22 60 22C72 22 81 30 80 44C77 37 71 34 60 34C49 34 43 37 40 44Z"
          fill={avatar.hairColor}
        />
      )}
      {avatar.hairStyle === 'fade' && (
        <path
          d="M42 43C42 29 50 24 60 24C70 24 78 29 78 43C74 37 68 35 60 35C52 35 46 37 42 43Z"
          fill={avatar.hairColor}
        />
      )}
      {avatar.hairStyle === 'short' && (
        <path
          d="M42 45C42 30 50 25 60 25C70 25 78 30 78 45C72 36 66 34 60 34C54 34 48 36 42 45Z"
          fill={avatar.hairColor}
        />
      )}
      {avatar.hairStyle === 'spiky' && (
        <path
          d="M42 44L45 27L53 31L60 21L67 31L75 27L78 44C72 37 66 35 60 35C54 35 48 37 42 44Z"
          fill={avatar.hairColor}
        />
      )}
      {avatar.hairStyle === 'ponytail' && (
        <>
          <circle cx="60" cy="24" r="9" fill={avatar.hairColor} />
          <path
            d="M42 44C42 30 50 25 60 25C70 25 78 30 78 44C72 36 66 34 60 34C54 34 48 36 42 44Z"
            fill={avatar.hairColor}
          />
        </>
      )}
      {avatar.hairStyle === 'braids' && (
        <path
          d="M40 48C40 30 49 23 60 23C71 23 80 30 80 48V62H74V44C70 37 65 35 60 35C55 35 50 37 46 44V62H40V48Z"
          fill={avatar.hairColor}
        />
      )}

      {/* Optional equipped sport headband */}
      {avatar.headbandColor && (
        <path
          d="M42 36C48 33.5 54 32.5 60 32.5C66 32.5 72 33.5 78 36V40.5C72 38.2 66 37.2 60 37.2C54 37.2 48 38.2 42 40.5V36Z"
          fill={avatar.headbandColor}
          stroke="#0B1018"
          strokeWidth="0.9"
        />
      )}

      {/* Minimal stylized visor/brow line — intentionally abstract */}
      <path
        d="M50 47C52 45.8 55 45.8 57 47M63 47C65 45.8 68 45.8 70 47"
        stroke="#1E293B"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.55"
      />
      <path
        d="M55 57C58 59 62 59 65 57"
        stroke="#1E293B"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.45"
      />

      {/* Optional equipped wristband / sleeve accent */}
      {avatar.wristbandColor && !avatar.isGoalie && (
        <>
          <rect x="22" y="106" width="11" height="5" rx="2.5" fill={avatar.wristbandColor} />
          <rect x="87" y="106" width="11" height="5" rx="2.5" fill={avatar.wristbandColor} />
        </>
      )}

      {/* Subtle shirt number on chest */}
      <text
        x="43"
        y="104"
        fill={avatar.isGoalie ? '#111827' : '#FFFFFF'}
        fontSize="15"
        fontWeight="800"
        fontFamily="Barlow Condensed, sans-serif"
        opacity="0.92"
      >
        {number}
      </text>
    </svg>
  );
};
