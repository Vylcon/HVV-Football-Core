import React, { useId } from 'react';
import { ShopItem } from '../types/game';

interface ShopItemArtworkProps {
  item: ShopItem;
  size?: number;
}

export const ShopItemArtwork: React.FC<ShopItemArtworkProps> = ({ item, size = 168 }) => {
  const uid = useId().replace(/:/g, '');
  const { primary, secondary, accent } = item.palette;
  const height = Math.round(size * 0.72);

  if (item.category === 'boots') {
    const upperGrad = `boot-upper-${uid}`;
    const soleGrad = `boot-sole-${uid}`;
    const glowGrad = `boot-glow-${uid}`;
    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 200 144"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={glowGrad} cx="50%" cy="55%" r="50%">
            <stop offset="0%" stopColor={accent} stopOpacity="0.22" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={upperGrad} x1="40" y1="36" x2="164" y2="108" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={primary} />
            <stop offset="70%" stopColor={primary} />
            <stop offset="100%" stopColor={secondary} stopOpacity="0.88" />
          </linearGradient>
          <linearGradient id={soleGrad} x1="28" y1="98" x2="176" y2="112" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={secondary} />
            <stop offset="50%" stopColor="#1E293B" />
            <stop offset="100%" stopColor={secondary} />
          </linearGradient>
        </defs>

        <circle cx="102" cy="74" r="64" fill={`url(#${glowGrad})`} />
        <ellipse cx="100" cy="126" rx="72" ry="9" fill="#000000" opacity="0.55" />

        {/* FG Studs with bevels */}
        {[
          { x: 34, y: 112, w: 8, h: 12 },
          { x: 54, y: 113, w: 8, h: 11 },
          { x: 118, y: 113, w: 8, h: 11 },
          { x: 139, y: 113, w: 8, h: 11 },
          { x: 159, y: 110, w: 8, h: 10 },
        ].map((st, idx) => (
          <g key={idx}>
            <rect x={st.x} y={st.y} width={st.w} height={st.h} rx="2.5" fill={secondary} stroke={accent} strokeWidth="1.2" />
            <rect x={st.x + 1.5} y={st.y + st.h - 4} width={st.w - 3} height="3" rx="1" fill={accent} />
          </g>
        ))}

        {/* Carbon-look Soleplate */}
        <path
          d="M27 104C27 99 32 97 38 97H167C174 97 178 101 177 107C176 112 169 114 159 114H38C31 114 27 110 27 104Z"
          fill={`url(#${soleGrad})`}
          stroke={accent}
          strokeWidth="1.5"
        />
        <path d="M50 105H156" stroke={accent} strokeOpacity="0.45" strokeWidth="1.2" strokeDasharray="6 4" />

        {/* Knitted Ankle Collar */}
        <path
          d="M32 52C32 41 40 34 51 36L69 44C66 51 58 56 47 56L32 52Z"
          fill={secondary}
          stroke={accent}
          strokeOpacity="0.55"
          strokeWidth="1.2"
        />
        <path d="M36 45C42 42 52 42 61 46" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="1.5" strokeLinecap="round" />

        {/* Sculpted Boot Upper */}
        <path
          d="M34 97L31 54C31 46 38 42 46 45L66 54C79 60 93 64 111 68L154 76C169 79 177 87 175 97H34Z"
          fill={`url(#${upperGrad})`}
        />

        {/* Heel Counter Reinforcement */}
        <path
          d="M33 97L31 64C39 63 48 69 52 80L56 97H33Z"
          fill={secondary}
          fillOpacity="0.48"
        />

        {/* Textured Strike Zone Mesh Lines */}
        <path d="M126 74L142 93M137 76L153 94M148 78L164 95" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="1.6" strokeLinecap="round" />

        {/* Dynamic Speed Wing */}
        <path
          d="M49 82C77 79 112 72 153 81C124 87 88 92 52 90L49 82Z"
          fill={accent}
        />
        <path
          d="M54 84C82 81 114 76 144 82"
          stroke="#FFFFFF"
          strokeOpacity="0.5"
          strokeWidth="1.2"
          strokeLinecap="round"
        />

        {/* Instep Highlight */}
        <path
          d="M72 56C89 63 108 67 148 75"
          stroke="#FFFFFF"
          strokeOpacity="0.35"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* Criss-cross Laces */}
        <path
          d="M79 58L90 54M91 62L102 58M103 66L114 62M81 54L91 61M93 58L103 65"
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (item.category === 'gloves') {
    const palmGrad = `glove-palm-${uid}`;
    const glowGrad = `glove-glow-${uid}`;

    // Anatomically accurate 5-finger palm path (Left glove: thumb on outer left + Index, Middle, Ring, Pinky)
    const renderLeftGlove = () => (
      <g transform="translate(26 8) rotate(-7 36 60)">
        {/* Wrist Cuff & Neoprene Sleeve */}
        <rect x="21" y="92" width="32" height="24" rx="5" fill={secondary} stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1.2" />
        {/* Velcro Wrist Strap */}
        <rect x="17" y="98" width="40" height="10" rx="4" fill={accent} stroke={secondary} strokeWidth="1.4" />
        <rect x="46" y="100.5" width="7" height="5" rx="1.5" fill={secondary} opacity="0.65" />

        {/* Thumb (Digit 1) — angled naturally from outer left palm */}
        <path
          d="M18 68L8 55C5 51 9 44 15 47L24 55Z"
          fill={`url(#${palmGrad})`}
          stroke={secondary}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M12 52L18 60" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="1.6" strokeLinecap="round" />

        {/* Palm + 4 Fingers (Digits 2-5: Index, Middle, Ring, Pinky) */}
        <path
          d="M18 52
             V25C18 20.5 24.5 20.5 24.5 25V46
             C24.5 46 25.5 46 25.5 46
             V16C25.5 11.2 32.5 11.2 32.5 16V45
             C32.5 45 33.5 45 33.5 45
             V18.5C33.5 13.8 40.5 13.8 40.5 18.5V46
             C40.5 46 41.5 46 41.5 46
             V29C41.5 24.5 48 24.5 48 29V69
             C48 82 43 93 33 93
             C23 93 18 82 18 69Z"
          fill={`url(#${palmGrad})`}
          stroke={secondary}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />

        {/* Roll-finger seams & Latex Grip Zone */}
        <path
          d="M24.5 34V47M33 32V46M41 34V47"
          stroke={secondary}
          strokeOpacity="0.55"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        {/* Fingertip latex highlights */}
        <circle cx="21.2" cy="25.5" r="1.8" fill="#FFFFFF" fillOpacity="0.35" />
        <circle cx="29" cy="16.5" r="1.9" fill="#FFFFFF" fillOpacity="0.35" />
        <circle cx="37" cy="19" r="1.8" fill="#FFFFFF" fillOpacity="0.35" />
        <circle cx="44.7" cy="29.5" r="1.6" fill="#FFFFFF" fillOpacity="0.35" />

        {/* Grip Latex Palm Embossing */}
        <path
          d="M24 58L33 53L42 58M24 67L33 62L42 67M26 76L33 72L40 76"
          stroke={secondary}
          strokeOpacity="0.45"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Accent Palm Patch */}
        <path
          d="M23 82C28 85 38 85 43 82"
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </g>
    );

    // Mirrored anatomically accurate 5-finger palm path (Right glove: Pinky, Ring, Middle, Index + thumb on outer right)
    const renderRightGlove = () => (
      <g transform="translate(106 8) rotate(7 32 60)">
        {/* Wrist Cuff & Neoprene Sleeve */}
        <rect x="17" y="92" width="32" height="24" rx="5" fill={secondary} stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1.2" />
        {/* Velcro Wrist Strap */}
        <rect x="13" y="98" width="40" height="10" rx="4" fill={accent} stroke={secondary} strokeWidth="1.4" />
        <rect x="17" y="100.5" width="7" height="5" rx="1.5" fill={secondary} opacity="0.65" />

        {/* Thumb (Digit 1) — angled naturally from outer right palm */}
        <path
          d="M52 68L62 55C65 51 61 44 55 47L46 55Z"
          fill={`url(#${palmGrad})`}
          stroke={secondary}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M58 52L52 60" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="1.6" strokeLinecap="round" />

        {/* Palm + 4 Fingers (Digits 2-5: Pinky, Ring, Middle, Index) */}
        <path
          d="M22 69V29C22 24.5 28.5 24.5 28.5 29V46
             C28.5 46 29.5 46 29.5 46
             V18.5C29.5 13.8 36.5 13.8 36.5 18.5V45
             C36.5 45 37.5 45 37.5 45
             V16C37.5 11.2 44.5 11.2 44.5 16V46
             C44.5 46 45.5 46 45.5 46
             V25C45.5 20.5 52 20.5 52 25V69
             C52 82 47 93 37 93
             C27 93 22 82 22 69Z"
          fill={`url(#${palmGrad})`}
          stroke={secondary}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />

        {/* Roll-finger seams */}
        <path
          d="M29 34V47M37 32V46M45 34V47"
          stroke={secondary}
          strokeOpacity="0.55"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        {/* Fingertip latex highlights */}
        <circle cx="25.2" cy="29.5" r="1.6" fill="#FFFFFF" fillOpacity="0.35" />
        <circle cx="33" cy="19" r="1.8" fill="#FFFFFF" fillOpacity="0.35" />
        <circle cx="41" cy="16.5" r="1.9" fill="#FFFFFF" fillOpacity="0.35" />
        <circle cx="48.8" cy="25.5" r="1.8" fill="#FFFFFF" fillOpacity="0.35" />

        {/* Grip Latex Palm Embossing */}
        <path
          d="M28 58L37 53L46 58M28 67L37 62L46 67M30 76L37 72L44 76"
          stroke={secondary}
          strokeOpacity="0.45"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M27 82C32 85 42 85 47 82"
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </g>
    );

    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 200 144"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={glowGrad} cx="50%" cy="50%" r="52%">
            <stop offset="0%" stopColor={primary} stopOpacity="0.2" />
            <stop offset="100%" stopColor={primary} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={palmGrad} x1="0" y1="12" x2="0" y2="94" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={primary} />
            <stop offset="78%" stopColor={primary} />
            <stop offset="100%" stopColor={secondary} stopOpacity="0.72" />
          </linearGradient>
        </defs>

        <circle cx="100" cy="70" r="64" fill={`url(#${glowGrad})`} />
        <ellipse cx="100" cy="126" rx="64" ry="8" fill="#000000" opacity="0.52" />
        {renderLeftGlove()}
        {renderRightGlove()}
      </svg>
    );
  }

  if (item.accessorySlot === 'headband') {
    const bandGrad = `hb-grad-${uid}`;
    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 200 144"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={bandGrad} x1="42" y1="74" x2="158" y2="74" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={secondary} />
            <stop offset="28%" stopColor={primary} />
            <stop offset="50%" stopColor={primary} />
            <stop offset="72%" stopColor={primary} />
            <stop offset="100%" stopColor={secondary} />
          </linearGradient>
        </defs>
        <ellipse cx="100" cy="116" rx="58" ry="9" fill="#000000" opacity="0.5" />

        {/* Back interior rim */}
        <ellipse cx="100" cy="60" rx="56" ry="24" fill="#090D14" stroke={secondary} strokeWidth="2.5" />
        <ellipse cx="100" cy="60" rx="52" ry="20" fill={secondary} fillOpacity="0.45" />

        {/* Sculpted Front Band */}
        <path
          d="M44 60C44 74 69 84 100 84C131 84 156 74 156 60V82C156 96 131 106 100 106C69 106 44 96 44 82V60Z"
          fill={`url(#${bandGrad})`}
          stroke={secondary}
          strokeWidth="1.5"
        />

        {/* Woven rib stripes */}
        <path d="M50 75C68 85 132 85 150 75" stroke="#FFFFFF" strokeOpacity="0.24" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M50 92C68 102 132 102 150 92" stroke={accent} strokeOpacity="0.7" strokeWidth="1.6" strokeLinecap="round" />

        {/* Center Embroidered Club Emblem */}
        <rect x="82" y="83" width="36" height="13" rx="4" fill={secondary} stroke={accent} strokeWidth="1.6" />
        <path d="M90 89.5H110" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (item.accessorySlot === 'socks') {
    const sockGrad = `sock-body-${uid}`;
    const renderSock = (x: number, y: number, rot: number) => (
      <g transform={`translate(${x} ${y}) rotate(${rot} 28 50)`}>
        {/* Ribbed sock leg */}
        <path
          d="M12 6H42V66L58 84C63 90 59 99 50 99H18C12 99 9 94 9 87V6H12Z"
          fill={`url(#${sockGrad})`}
          stroke="#090D14"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* Anatomical Heel & Toe Reinforcement */}
        <path d="M9 69C16 69 20 75 18 83H9V69Z" fill="#0F172A" opacity="0.6" />
        <path d="M47 82C53 82 59 87 58 93C56 97 52 99 47 99L43 87L47 82Z" fill="#0F172A" opacity="0.55" />

        {/* Top Fold-over Cuff Accent */}
        <rect x="9.5" y="6" width="32" height="16" rx="2.5" fill={primary} stroke="#090D14" strokeWidth="1.2" />
        <rect x="9.5" y="25" width="32" height="4.5" rx="1" fill={accent} />
        <rect x="9.5" y="32" width="32" height="2.5" rx="1" fill={accent} opacity="0.7" />

        {/* Vertical compression knit highlights */}
        <path d="M18 39V68M26 39V70M34 39V68" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1.4" strokeLinecap="round" />
      </g>
    );

    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 200 144"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="select-none drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={sockGrad} x1="9" y1="6" x2="58" y2="99" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#00C46B" />
            <stop offset="65%" stopColor="#00A859" />
            <stop offset="100%" stopColor="#065F46" />
          </linearGradient>
        </defs>
        <ellipse cx="100" cy="126" rx="54" ry="8" fill="#000000" opacity="0.5" />
        {renderSock(52, 16, -4)}
        {renderSock(98, 21, 5)}
      </svg>
    );
  }

  // Wristbands
  const wbGrad = `wb-grad-${uid}`;
  const renderWristband = (x: number, y: number, rot: number) => (
    <g transform={`translate(${x} ${y}) rotate(${rot} 25 32)`}>
      {/* Top inner hole rim */}
      <ellipse cx="25" cy="13" rx="22" ry="6.5" fill="#090D14" stroke={secondary} strokeWidth="1.5" />
      {/* Terry-cloth body */}
      <path
        d="M3 13C3 17 13 20 25 20C37 20 47 17 47 13V51C47 56 37 60 25 60C13 60 3 56 3 51V13Z"
        fill={`url(#${wbGrad})`}
        stroke={secondary}
        strokeWidth="1.6"
      />
      {/* Vertical knit ribs */}
      <path d="M11 21V54M18 22V56M25 22V57M32 22V56M39 21V54" stroke="#FFFFFF" strokeOpacity="0.16" strokeWidth="1.4" strokeLinecap="round" />
      {/* Center Pro Stripe */}
      <path
        d="M3 33C3 37 13 40 25 40C37 40 47 37 47 33V42C47 46 37 49 25 49C13 49 3 46 3 42V33Z"
        fill={accent}
      />
      <path d="M10 38C18 41 32 41 40 38" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />
    </g>
  );

  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 200 144"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="select-none drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={wbGrad} x1="3" y1="36" x2="47" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={secondary} />
          <stop offset="32%" stopColor={primary} />
          <stop offset="68%" stopColor={primary} />
          <stop offset="100%" stopColor={secondary} />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="118" rx="58" ry="9" fill="#000000" opacity="0.5" />
      {renderWristband(44, 34, -8)}
      {renderWristband(106, 30, 8)}
    </svg>
  );
};
