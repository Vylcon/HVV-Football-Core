import React from 'react';
import { ShopItem } from '../types/game';

interface ShopItemArtworkProps {
  item: ShopItem;
  size?: number;
}

export const ShopItemArtwork: React.FC<ShopItemArtworkProps> = ({ item, size = 128 }) => {
  const { primary, secondary, accent } = item.palette;

  if (item.category === 'boots') {
    return (
      <svg
        width={size}
        height={Math.round(size * 0.72)}
        viewBox="0 0 160 115"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none"
        aria-hidden="true"
      >
        <ellipse cx="80" cy="96" rx="56" ry="8" fill="#000000" opacity="0.45" />
        {/* Studs */}
        <rect x="28" y="88" width="6" height="8" rx="2" fill={accent} />
        <rect x="44" y="88" width="6" height="8" rx="2" fill={accent} />
        <rect x="94" y="88" width="6" height="8" rx="2" fill={accent} />
        <rect x="112" y="88" width="6" height="8" rx="2" fill={accent} />
        <rect x="128" y="87" width="6" height="7" rx="2" fill={accent} />

        {/* Soleplate */}
        <path
          d="M22 83C22 80 25 78 30 78H135C140 78 143 81 142 85C141 88 136 89 129 89H29C24 89 22 86 22 83Z"
          fill={secondary}
          stroke={accent}
          strokeWidth="1.4"
        />

        {/* Boot upper silhouette */}
        <path
          d="M27 78L24 44C24 38 30 34 36 36L52 44C62 49 74 52 88 55L124 62C136 65 142 71 141 78H27Z"
          fill={primary}
        />

        {/* Heel collar & sock knit */}
        <path
          d="M25 44C25 36 31 31 39 32L52 38C50 43 44 47 36 47L25 44Z"
          fill={secondary}
        />

        {/* Dynamic speed swoosh */}
        <path
          d="M42 66C66 64 94 59 124 66C101 70 72 74 44 72L42 66Z"
          fill={accent}
        />

        {/* Laces */}
        <path
          d="M66 47L74 44M75 51L83 48M84 54L92 51"
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (item.category === 'gloves') {
    return (
      <svg
        width={size}
        height={Math.round(size * 0.72)}
        viewBox="0 0 160 115"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none"
        aria-hidden="true"
      >
        <ellipse cx="80" cy="99" rx="46" ry="7" fill="#000000" opacity="0.45" />
        {/* Left glove */}
        <g transform="translate(26 12) rotate(-8 30 45)">
          <rect x="16" y="70" width="26" height="16" rx="4" fill={secondary} />
          <rect x="14" y="74" width="30" height="7" rx="3" fill={accent} />
          <path
            d="M14 42C14 36 18 33 21 36V19C21 15 26 15 26 19V35V14C26 10 32 10 32 14V35V16C32 12 38 12 38 16V37V22C38 18 43 18 43 22V56C43 66 36 72 28 72C20 72 14 66 14 56V42Z"
            fill={primary}
            stroke={secondary}
            strokeWidth="1.6"
          />
          <path d="M9 48C5 44 8 38 14 42V55C10 53 9 50 9 48Z" fill={primary} stroke={secondary} strokeWidth="1.5" />
        </g>

        {/* Right glove */}
        <g transform="translate(74 12) rotate(8 30 45)">
          <rect x="16" y="70" width="26" height="16" rx="4" fill={secondary} />
          <rect x="14" y="74" width="30" height="7" rx="3" fill={accent} />
          <path
            d="M15 22C15 18 20 18 20 22V37V16C20 12 26 12 26 16V35V14C26 10 32 10 32 14V35V19C32 15 37 15 37 19V36C40 33 44 36 44 42V56C44 66 38 72 30 72C22 72 15 66 15 56V22Z"
            fill={primary}
            stroke={secondary}
            strokeWidth="1.6"
          />
          <path d="M49 48C53 44 50 38 44 42V55C48 53 49 50 49 48Z" fill={primary} stroke={secondary} strokeWidth="1.5" />
        </g>
      </svg>
    );
  }

  if (item.accessorySlot === 'headband') {
    return (
      <svg
        width={size}
        height={Math.round(size * 0.72)}
        viewBox="0 0 160 115"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none"
        aria-hidden="true"
      >
        <ellipse cx="80" cy="90" rx="46" ry="7" fill="#000000" opacity="0.45" />
        <ellipse cx="80" cy="56" rx="44" ry="20" fill={secondary} stroke={accent} strokeWidth="2" />
        <path
          d="M36 56C36 67 56 76 80 76C104 76 124 67 124 56V42C124 53 104 62 80 62C56 62 36 53 36 42V56Z"
          fill={primary}
        />
        <rect x="70" y="64" width="20" height="6" rx="3" fill={accent} />
      </svg>
    );
  }

  if (item.accessorySlot === 'socks') {
    return (
      <svg
        width={size}
        height={Math.round(size * 0.72)}
        viewBox="0 0 160 115"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none"
        aria-hidden="true"
      >
        <ellipse cx="80" cy="96" rx="40" ry="7" fill="#000000" opacity="0.45" />
        {/* Pair of club socks with custom top cuff accent */}
        <g transform="translate(46 14)">
          <path d="M8 6H30V54L42 68C45 72 42 78 36 78H12C8 78 6 75 6 70V6H8Z" fill="#00A859" stroke="#0B1018" strokeWidth="1.5" />
          <rect x="7" y="6" width="23" height="12" rx="2" fill={primary} />
          <rect x="7" y="20" width="23" height="4" fill={accent} />
        </g>
        <g transform="translate(82 18)">
          <path d="M8 6H30V54L42 68C45 72 42 78 36 78H12C8 78 6 75 6 70V6H8Z" fill="#00A859" stroke="#0B1018" strokeWidth="1.5" />
          <rect x="7" y="6" width="23" height="12" rx="2" fill={primary} />
          <rect x="7" y="20" width="23" height="4" fill={accent} />
        </g>
      </svg>
    );
  }

  // Wristbands
  return (
    <svg
      width={size}
      height={Math.round(size * 0.72)}
      viewBox="0 0 160 115"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="select-none"
      aria-hidden="true"
    >
      <ellipse cx="80" cy="92" rx="44" ry="7" fill="#000000" opacity="0.45" />
      <g transform="translate(38 28)">
        <rect x="0" y="10" width="36" height="40" rx="10" fill={primary} stroke={secondary} strokeWidth="2" />
        <rect x="4" y="26" width="28" height="7" rx="3" fill={accent} />
      </g>
      <g transform="translate(86 24)">
        <rect x="0" y="10" width="36" height="40" rx="10" fill={primary} stroke={secondary} strokeWidth="2" />
        <rect x="4" y="26" width="28" height="7" rx="3" fill={accent} />
      </g>
    </svg>
  );
};
