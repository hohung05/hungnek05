import { memo, useId, type ReactElement } from 'react';
import {
  PALETTES,
  RING_COLORS,
  sanitizeAvatar,
} from '@shared/cosmetics.js';
import type { AvatarConfig } from '@shared/types.d.ts';

export type AvatarMood = 'idle' | 'happy' | 'sad' | 'shock' | 'jail';

export interface MascotAvatarProps {
  avatar: AvatarConfig;
  size?: number;
  mood?: AvatarMood;
  showRing?: boolean;
  active?: boolean;
  animated?: boolean;
  className?: string;
}

const INK = '#3A261D';
const SW = 3.6;

const STROKE_PROPS = {
  stroke: INK,
  strokeWidth: SW,
  strokeLinejoin: 'round' as const,
  strokeLinecap: 'round' as const,
};

const STROKE_THIN = {
  stroke: INK,
  strokeWidth: 2.5,
  strokeLinejoin: 'round' as const,
  strokeLinecap: 'round' as const,
};

interface PaletteDef {
  id: string;
  name: string;
  base: string;
  shade: string;
  ear: string;
  cheek: string;
  belly: string;
}

interface RingDef {
  id: string;
  name: string;
  hex: string;
  soft: string;
}

const TALL_HATS = new Set(['tophat', 'witch', 'chef', 'crown', 'sprout']);
const WIDE_HATS = new Set(['tophat', 'witch', 'cap', 'chef', 'beret']);

function Star4({
  cx,
  cy,
  r,
  fill = '#FFC947',
  stroke = INK,
  sw = 1.6,
}: {
  cx: number;
  cy: number;
  r: number;
  fill?: string;
  stroke?: string;
  sw?: number;
}) {
  const i = r * 0.36;
  const d = `M ${cx} ${cy - r} Q ${cx} ${cy - i} ${cx + r} ${cy} Q ${cx} ${cy + i} ${cx} ${cy + r} Q ${cx} ${cy + i} ${cx - r} ${cy} Q ${cx} ${cy - i} ${cx} ${cy - r} Z`;
  return <path d={d} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
}

function Star5({
  cx,
  cy,
  r,
  fill,
  stroke = INK,
  sw = 2.4,
  rotation = 0,
}: {
  cx: number;
  cy: number;
  r: number;
  fill: string;
  stroke?: string;
  sw?: number;
  rotation?: number;
}) {
  const inner = r * 0.48;
  const pts: string[] = [];
  for (let k = 0; k < 10; k++) {
    const rad = ((k * 36 - 90 + rotation) * Math.PI) / 180;
    const dist = k % 2 === 0 ? r : inner;
    pts.push(`${(cx + Math.cos(rad) * dist).toFixed(1)},${(cy + Math.sin(rad) * dist).toFixed(1)}`);
  }
  return (
    <polygon
      points={pts.join(' ')}
      fill={fill}
      stroke={stroke}
      strokeWidth={sw}
      strokeLinejoin="round"
    />
  );
}

function renderBackEars(species: string, p: PaletteDef, hat: string) {
  switch (species) {
    case 'cat':
      return (
        <g>
          {/* Left perky ear */}
          <path
            d="M 30 52 C 25 38, 25 25, 31 22 C 37 20, 47 30, 51 40 Z"
            fill={p.base}
            {...STROKE_PROPS}
          />
          <path
            d="M 32 45 C 30 36, 30 29, 33 27 C 37 26, 42 32, 45 39 Z"
            fill={p.ear}
          />
          {/* Right perky ear */}
          <path
            d="M 90 52 C 95 38, 95 25, 89 22 C 83 20, 73 30, 69 40 Z"
            fill={p.base}
            {...STROKE_PROPS}
          />
          <path
            d="M 88 45 C 90 36, 90 29, 87 27 C 83 26, 78 32, 75 39 Z"
            fill={p.ear}
          />
        </g>
      );

    case 'bunny':
      return (
        <g>
          {/* Left tall upright ear */}
          <g transform="rotate(-14 43 40)">
            <ellipse cx="42" cy="24" rx="9" ry="19.5" fill={p.base} {...STROKE_PROPS} />
            <ellipse cx="42" cy="25.5" rx="4.5" ry="12.5" fill={p.ear} />
          </g>
          {/* Right tall slightly-tipped ear */}
          <g transform="rotate(14 77 40)">
            <path
              d="M 70 42 C 68 25, 72 8, 82 10 C 90 11, 95 22, 91 31 C 88 36, 85 38, 83 43 Z"
              fill={p.base}
              {...STROKE_PROPS}
            />
            <path
              d="M 74 37 C 73 25, 76 15, 81 16 C 85 16.5, 86 24, 83 34 Z"
              fill={p.ear}
            />
            {/* Cute folded tip crease */}
            <path
              d="M 81 17 C 87 19, 89 24, 86 29"
              fill="none"
              stroke={INK}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>
        </g>
      );

    case 'bear':
      return (
        <g>
          <circle cx="34" cy="39" r="11.5" fill={p.base} {...STROKE_PROPS} />
          <circle cx="34.5" cy="39.5" r="6" fill={p.ear} />
          <circle cx="86" cy="39" r="11.5" fill={p.base} {...STROKE_PROPS} />
          <circle cx="85.5" cy="39.5" r="6" fill={p.ear} />
        </g>
      );

    case 'frog':
      return (
        <g>
          <circle cx="42" cy="46" r="12.5" fill={p.base} {...STROKE_PROPS} />
          <circle cx="78" cy="46" r="12.5" fill={p.base} {...STROKE_PROPS} />
        </g>
      );

    case 'duck':
      if (hat !== 'none' && hat !== 'headphones' && hat !== 'sprout') {
        // Tiny peek of sunny tuft beside hat
        return (
          <path
            d="M 54 38 C 48 31, 49 24, 55 26 C 57 27, 58 31, 58 36"
            fill={p.base}
            {...STROKE_PROPS}
          />
        );
      }
      return (
        <path
          d="M 54 39 C 50 30, 52 22, 57 24 C 60 25, 60 30, 61 31 C 62 24, 67 20, 70 24 C 73 28, 69 34, 66 39 Z"
          fill={p.base}
          {...STROKE_PROPS}
        />
      );

    default:
      return null;
  }
}

function renderOutfit(outfit: string, p: PaletteDef, torsoClipId: string) {
  switch (outfit) {
    case 'none':
      return (
        <g clipPath={`url(#${torsoClipId})`}>
          <ellipse cx="60" cy="94" rx="13.5" ry="10.5" fill={p.belly} opacity="0.92" />
        </g>
      );

    case 'tuxedo':
      return (
        <g>
          <g clipPath={`url(#${torsoClipId})`}>
            <rect x="30" y="76" width="60" height="34" fill="#3B3136" />
            {/* White crisp shirt V */}
            <polygon points="48,79 72,79 60,104" fill="#FFFFFF" stroke={INK} strokeWidth="2" />
            {/* Lapels */}
            <polygon points="48,79 42,91 52,93 56,87" fill="#52454B" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
            <polygon points="72,79 78,91 68,93 64,87" fill="#52454B" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
            {/* Tiny gold buttons */}
            <circle cx="60" cy="95" r="1.7" fill="#FFC947" stroke={INK} strokeWidth="1" />
            <circle cx="60" cy="101" r="1.7" fill="#FFC947" stroke={INK} strokeWidth="1" />
          </g>
          {/* Cute coral bow tie */}
          <polygon points="60,86.5 52,82.5 52,90.5" fill="#FF5E7E" {...STROKE_THIN} />
          <polygon points="60,86.5 68,82.5 68,90.5" fill="#FF5E7E" {...STROKE_THIN} />
          <circle cx="60" cy="86.5" r="2.8" fill="#FF8AA1" {...STROKE_THIN} />
        </g>
      );

    case 'hoodie':
      return (
        <g>
          <g clipPath={`url(#${torsoClipId})`}>
            <rect x="30" y="76" width="60" height="34" fill="#6EC1FF" />
            {/* Soft lower shade */}
            <path d="M 32 98 Q 60 106 88 98 L 88 110 L 32 110 Z" fill="#4DA8FF" />
            {/* Front pocket */}
            <path
              d="M 48 95 L 72 95 L 75 104 Q 60 107 45 104 Z"
              fill="#4DA8FF"
              stroke={INK}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            {/* Collar rim */}
            <path
              d="M 42 82 Q 60 92 78 82"
              fill="none"
              stroke="#3A8FE0"
              strokeWidth="5"
              strokeLinecap="round"
            />
          </g>
          {/* Hood strings */}
          <path d="M 55 86 L 54 94" stroke="#FFFDF7" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M 55 86 L 54 94" stroke={INK} strokeWidth="1.2" strokeLinecap="round" />
          <path d="M 65 86 L 66 94" stroke="#FFFDF7" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M 65 86 L 66 94" stroke={INK} strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="54" cy="94.5" r="2.1" fill="#FFC947" stroke={INK} strokeWidth="1.6" />
          <circle cx="66" cy="94.5" r="2.1" fill="#FFC947" stroke={INK} strokeWidth="1.6" />
        </g>
      );

    case 'princess':
      return (
        <g>
          <g clipPath={`url(#${torsoClipId})`}>
            <rect x="30" y="76" width="60" height="34" fill="#FF8FB8" />
            {/* Cream center panel */}
            <polygon points="52,82 68,82 72,107 48,107" fill="#FFF0F5" />
            {/* Golden sash */}
            <rect x="34" y="92" width="52" height="4.5" fill="#FFC947" stroke={INK} strokeWidth="1.6" />
            {/* Scalloped lace hem */}
            <path
              d="M 35 103 Q 41 98 47 103 Q 53 98 60 103 Q 67 98 73 103 Q 79 98 85 103 L 85 110 L 35 110 Z"
              fill="#FFFFFF"
              stroke={INK}
              strokeWidth="1.6"
            />
          </g>
          {/* Jewel brooch */}
          <circle cx="60" cy="87.5" r="3.4" fill="#4DA8FF" stroke="#FFC947" strokeWidth="2" />
          <circle cx="60" cy="87.5" r="4.6" fill="none" stroke={INK} strokeWidth="1.5" />
        </g>
      );

    case 'sailor':
      return (
        <g>
          <g clipPath={`url(#${torsoClipId})`}>
            <rect x="30" y="76" width="60" height="34" fill="#FFFFFF" />
            {/* Subtle stripe tint at hem */}
            <rect x="32" y="100" width="56" height="4" fill="#2E66B8" />
            {/* Sailor V collar */}
            <path
              d="M 38 80 L 46 95 L 60 88 L 74 95 L 82 80 Z"
              fill="#2E66B8"
              stroke={INK}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path
              d="M 42 82 L 48 92 L 60 86 L 72 92 L 78 82"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </g>
          {/* Red neckerchief knot */}
          <path d="M 60 88 L 54 96 L 60 94 L 66 96 Z" fill="#FF5E7E" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          <circle cx="60" cy="88" r="2.7" fill="#FF5E7E" stroke={INK} strokeWidth="1.8" />
        </g>
      );

    case 'cape':
      return (
        <g>
          <g clipPath={`url(#${torsoClipId})`}>
            <rect x="30" y="76" width="60" height="34" fill="#FFF8E8" />
            <ellipse cx="60" cy="97" rx="11" ry="8" fill={p.belly} opacity="0.6" />
            {/* Red shoulder mantle */}
            <path
              d="M 33 80 Q 48 93 60 86 Q 72 93 87 80 L 87 75 L 33 75 Z"
              fill="#FF5272"
              stroke={INK}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
          </g>
          {/* Golden clasp */}
          <circle cx="60" cy="86.5" r="4" fill="#FFC947" {...STROKE_THIN} />
          <circle cx="59" cy="85.5" r="1.1" fill="#FFFDF7" />
        </g>
      );

    case 'overalls':
      return (
        <g clipPath={`url(#${torsoClipId})`}>
          {/* Warm butter tee */}
          <rect x="30" y="76" width="60" height="34" fill="#FFF0B8" />
          {/* Denim straps */}
          <rect x="44" y="78" width="6.5" height="16" fill="#4E8FE0" stroke={INK} strokeWidth="2" />
          <rect x="69.5" y="78" width="6.5" height="16" fill="#4E8FE0" stroke={INK} strokeWidth="2" />
          {/* Denim bib & shorts */}
          <path
            d="M 43 89 L 77 89 L 86 108 L 34 108 Z"
            fill="#4E8FE0"
            stroke={INK}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Front pocket */}
          <path
            d="M 53 93 L 67 93 L 67 100 Q 60 103 53 100 Z"
            fill="#3B79C8"
            stroke={INK}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Gold buttons */}
          <circle cx="47.2" cy="91.2" r="2.2" fill="#FFC947" stroke={INK} strokeWidth="1.5" />
          <circle cx="72.8" cy="91.2" r="2.2" fill="#FFC947" stroke={INK} strokeWidth="1.5" />
        </g>
      );

    case 'kimono':
      return (
        <g clipPath={`url(#${torsoClipId})`}>
          <rect x="30" y="76" width="60" height="34" fill="#FF9EBB" />
          {/* Tiny sakura dots */}
          <circle cx="45" cy="90" r="2.2" fill="#FFE6EE" />
          <circle cx="75" cy="91" r="2.2" fill="#FFE6EE" />
          <circle cx="47" cy="103" r="2" fill="#FFE6EE" />
          <circle cx="73" cy="103" r="2" fill="#FFE6EE" />
          {/* White juban inner collar */}
          <polygon points="49,78 71,78 60,92" fill="#FFFFFF" stroke={INK} strokeWidth="1.8" />
          {/* Left-over-right kimono lapel */}
          <path d="M 46 79 L 65 96" stroke="#FF6B98" strokeWidth="4" strokeLinecap="round" />
          <path d="M 74 79 L 58 92" stroke="#FF6B98" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M 46 79 L 65 96" stroke={INK} strokeWidth="2" strokeLinecap="round" />
          <path d="M 74 79 L 58 92" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
          {/* Mint obi sash */}
          <rect x="34" y="94" width="52" height="7" fill="#52D19C" stroke={INK} strokeWidth="2" />
          <line x1="35" y1="97.5" x2="85" y2="97.5" stroke="#FFC947" strokeWidth="2" />
          <circle cx="60" cy="97.5" r="2.5" fill="#FF5E7E" stroke={INK} strokeWidth="1.4" />
        </g>
      );

    case 'vest':
      return (
        <g clipPath={`url(#${torsoClipId})`}>
          {/* Crisp white shirt */}
          <rect x="30" y="76" width="60" height="34" fill="#FFFFFF" />
          {/* Cozy honey-mustard knit vest */}
          <path
            d="M 40 80 L 49 80 L 60 93 L 71 80 L 80 80 L 84 108 L 36 108 Z"
            fill="#F6C14B"
            stroke={INK}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Subtle argyle diamonds */}
          <polygon points="49,96 53,92 57,96 53,100" fill="#FFE49E" />
          <polygon points="63,96 67,92 71,96 67,100" fill="#FFE49E" />
          <polygon points="56,102 60,98 64,102 60,106" fill="#E39B24" />
          {/* V-neck trim */}
          <path d="M 49 80 L 60 93 L 71 80" fill="none" stroke="#955436" strokeWidth="2.4" strokeLinejoin="round" />
        </g>
      );

    case 'pajama':
      return (
        <g>
          <g clipPath={`url(#${torsoClipId})`}>
            <rect x="30" y="76" width="60" height="34" fill="#A5D1FF" />
            {/* Center button line */}
            <line x1="60" y1="84" x2="60" y2="108" stroke={INK} strokeWidth="1.8" />
            <circle cx="60" cy="92" r="1.8" fill="#FFFFFF" stroke={INK} strokeWidth="1.2" />
            <circle cx="60" cy="99" r="1.8" fill="#FFFFFF" stroke={INK} strokeWidth="1.2" />
            {/* Little stars */}
            <Star4 cx={47} cy={95} r={3.2} fill="#FFE07A" stroke={INK} sw={1} />
            <Star4 cx={73} cy={94} r={3.2} fill="#FFE07A" stroke={INK} sw={1} />
            <Star4 cx={50} cy={103} r={2.2} fill="#FFFDF7" stroke="none" sw={0} />
            <Star4 cx={71} cy={102} r={2.2} fill="#FFFDF7" stroke="none" sw={0} />
          </g>
          {/* Rounded Peter-Pan collar */}
          <path
            d="M 46 82 Q 50 90 59 86 Q 53 81 46 82 Z"
            fill="#FFFFFF"
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M 74 82 Q 70 90 61 86 Q 67 81 74 82 Z"
            fill="#FFFFFF"
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </g>
      );

    default:
      return null;
  }
}

function renderEyes(
  expression: string,
  mood: AvatarMood,
  lx: number,
  rx: number,
  ey: number,
) {
  if (mood === 'happy') {
    return (
      <g>
        <path
          d={`M ${lx - 5.5} ${ey + 1.5} Q ${lx} ${ey - 6.5} ${lx + 5.5} ${ey + 1.5}`}
          fill="none"
          stroke={INK}
          strokeWidth="3.8"
          strokeLinecap="round"
        />
        <path
          d={`M ${rx - 5.5} ${ey + 1.5} Q ${rx} ${ey - 6.5} ${rx + 5.5} ${ey + 1.5}`}
          fill="none"
          stroke={INK}
          strokeWidth="3.8"
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (mood === 'sad') {
    return (
      <g>
        {[lx, rx].map((x, idx) => (
          <g key={x}>
            <circle cx={x} cy={ey + 0.8} r="4.8" fill={INK} />
            <circle cx={x - 1.5} cy={ey - 1} r="1.9" fill="#FFFFFF" />
            <circle cx={x + 1.8} cy={ey + 2.4} r="0.9" fill="#A5E1FF" />
            {/* Drooping worried brow */}
            <path
              d={
                idx === 0
                  ? `M ${x - 5.5} ${ey - 5} Q ${x} ${ey - 7.5} ${x + 4.5} ${ey - 8.5}`
                  : `M ${x - 4.5} ${ey - 8.5} Q ${x} ${ey - 7.5} ${x + 5.5} ${ey - 5}`
              }
              fill="none"
              stroke={INK}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>
        ))}
        {/* Cute teardrop */}
        <path
          d={`M ${lx - 5.5} ${ey + 4.5} C ${lx - 8.5} ${ey + 9.5}, ${lx - 3} ${ey + 12}, ${lx - 3} ${ey + 8.5} C ${lx - 3} ${ey + 6.8}, ${lx - 4.2} ${ey + 5.5}, ${lx - 5.5} ${ey + 4.5} Z`}
          fill="#7AD3FF"
          stroke={INK}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </g>
    );
  }

  if (mood === 'shock') {
    return (
      <g>
        {[lx, rx].map((x) => (
          <g key={x}>
            <circle cx={x} cy={ey} r="5.6" fill="#FFFFFF" stroke={INK} strokeWidth="2.8" />
            <circle cx={x} cy={ey} r="2.2" fill={INK} />
          </g>
        ))}
        {/* Cute shock sweat drop */}
        <path
          d={`M ${rx + 12} ${ey - 9} C ${rx + 15.5} ${ey - 3.5}, ${rx + 9.5} ${ey - 0.5}, ${rx + 9.5} ${ey - 4.2} C ${rx + 9.5} ${ey - 6.2}, ${rx + 10.8} ${ey - 7.8}, ${rx + 12} ${ey - 9} Z`}
          fill="#7AD3FF"
          stroke={INK}
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </g>
    );
  }

  switch (expression) {
    case 'happy':
      return (
        <g>
          <path
            d={`M ${lx - 5.2} ${ey + 1.2} Q ${lx} ${ey - 5.8} ${lx + 5.2} ${ey + 1.2}`}
            fill="none"
            stroke={INK}
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <path
            d={`M ${rx - 5.2} ${ey + 1.2} Q ${rx} ${ey - 5.8} ${rx + 5.2} ${ey + 1.2}`}
            fill="none"
            stroke={INK}
            strokeWidth="3.6"
            strokeLinecap="round"
          />
        </g>
      );

    case 'sleepy':
      return (
        <g>
          <path
            d={`M ${lx - 5.5} ${ey - 0.8} Q ${lx} ${ey + 4.2} ${lx + 5.5} ${ey - 0.8}`}
            fill="none"
            stroke={INK}
            strokeWidth="3.4"
            strokeLinecap="round"
          />
          <path
            d={`M ${rx - 5.5} ${ey - 0.8} Q ${rx} ${ey + 4.2} ${rx + 5.5} ${ey - 0.8}`}
            fill="none"
            stroke={INK}
            strokeWidth="3.4"
            strokeLinecap="round"
          />
          <line x1={lx - 4.5} y1={ey + 1.5} x2={lx - 6.8} y2={ey + 3} stroke={INK} strokeWidth="2" strokeLinecap="round" />
          <line x1={rx + 4.5} y1={ey + 1.5} x2={rx + 6.8} y2={ey + 3} stroke={INK} strokeWidth="2" strokeLinecap="round" />
        </g>
      );

    case 'smug':
      return (
        <g>
          {[lx, rx].map((x, idx) => (
            <g key={x}>
              <path
                d={`M ${x - 5.2} ${ey - 0.8} A 5.2 5.2 0 0 0 ${x + 5.2} ${ey - 0.8} Z`}
                fill={INK}
              />
              <line
                x1={x - 6}
                y1={ey - 0.8}
                x2={x + 6}
                y2={idx === 0 ? ey - 0.2 : ey - 1.6}
                stroke={INK}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx={x + 1.2} cy={ey + 1.2} r="1.4" fill="#FFFFFF" />
            </g>
          ))}
          {/* Cheeky raised brow */}
          <path
            d={`M ${rx - 4} ${ey - 6.5} Q ${rx + 1} ${ey - 9.5} ${rx + 5.5} ${ey - 6.5}`}
            fill="none"
            stroke={INK}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </g>
      );

    case 'star':
      return (
        <g>
          {[lx, rx].map((x) => (
            <g key={x}>
              <circle cx={x} cy={ey} r="5.6" fill={INK} />
              <Star4 cx={x} cy={ey} r={4.6} fill="#FFE066" stroke="none" sw={0} />
              <circle cx={x} cy={ey} r="1.2" fill="#FFFFFF" />
            </g>
          ))}
        </g>
      );

    case 'blush':
      return (
        <g>
          {[lx, rx].map((x, idx) => (
            <g key={x}>
              <ellipse cx={x + (idx === 0 ? 0.6 : -0.6)} cy={ey} rx="4.7" ry="5.1" fill={INK} />
              <circle cx={x - 1.1} cy={ey - 1.7} r="2" fill="#FFFFFF" />
              <circle cx={x + 1.6} cy={ey + 1.8} r="0.9" fill="#FFFFFF" />
            </g>
          ))}
        </g>
      );

    case 'sparkle':
    default:
      return (
        <g>
          {[lx, rx].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={ey} rx="5.1" ry="5.4" fill={INK} />
              <ellipse cx={x} cy={ey + 2.2} rx="2.7" ry="1.4" fill="#7D5340" opacity="0.65" />
              <circle cx={x - 1.7} cy={ey - 1.9} r="2.1" fill="#FFFFFF" />
              <circle cx={x + 1.9} cy={ey + 1.6} r="0.95" fill="#FFFFFF" />
            </g>
          ))}
        </g>
      );
  }
}

function renderMouthAndNose(species: string, expression: string, mood: AvatarMood) {
  if (species === 'duck') {
    const isOpen = mood === 'happy' || mood === 'shock';
    return (
      <g>
        {isOpen && (
          <ellipse
            cx="60"
            cy="71"
            rx={mood === 'shock' ? 5.2 : 6.8}
            ry={mood === 'shock' ? 4.4 : 4.2}
            fill="#FF6B8A"
            stroke={INK}
            strokeWidth="2.6"
          />
        )}
        <path
          d="M 49 66.5 C 49 62, 54 60, 60 60 C 66 60, 71 62, 71 66.5 C 71 70.5, 66 72.2, 60 72.2 C 54 72.2, 49 70.5, 49 66.5 Z"
          fill="#FF9F2E"
          stroke={INK}
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <ellipse cx="56.5" cy="63.8" rx="3.4" ry="1.3" fill="#FFD384" opacity="0.9" />
      </g>
    );
  }

  if (species === 'frog') {
    return (
      <g>
        <circle cx="56" cy="59.5" r="1.2" fill={INK} opacity="0.6" />
        <circle cx="64" cy="59.5" r="1.2" fill={INK} opacity="0.6" />
        {mood === 'sad' ? (
          <path d="M 52 70 Q 60 64 68 70" fill="none" stroke={INK} strokeWidth="2.9" strokeLinecap="round" />
        ) : mood === 'shock' ? (
          <ellipse cx="60" cy="67.5" rx="4.2" ry="4.8" fill="#FF7597" stroke={INK} strokeWidth="2.6" />
        ) : mood === 'happy' ? (
          <path d="M 48 64 Q 60 75 72 64 Z" fill="#FF7597" stroke={INK} strokeWidth="2.6" strokeLinejoin="round" />
        ) : expression === 'smug' ? (
          <path d="M 52 67 Q 62 71 70 63.5" fill="none" stroke={INK} strokeWidth="2.9" strokeLinecap="round" />
        ) : (
          <path d="M 47 65 Q 60 74 73 65" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />
        )}
      </g>
    );
  }

  // Nose for cat, bunny, puppy, bear
  const nose =
    species === 'cat' || species === 'bunny' ? (
      <path
        d="M 57 64.2 Q 60 62.6 63 64.2 Q 60 67.6 57 64.2 Z"
        fill="#FF7D9B"
        stroke={INK}
        strokeWidth="2"
        strokeLinejoin="round"
      />
    ) : (
      <g>
        <ellipse
          cx="60"
          cy="64.5"
          rx={species === 'bear' ? 4.4 : 3.9}
          ry="2.9"
          fill={INK}
        />
        <circle cx="58.7" cy="63.5" r="0.95" fill="#FFFFFF" opacity="0.7" />
      </g>
    );

  let mouth: ReactElement;
  if (mood === 'sad') {
    mouth = (
      <path d="M 55.5 72.5 Q 60 68.2 64.5 72.5" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
    );
  } else if (mood === 'shock') {
    mouth = (
      <ellipse cx="60" cy="71.2" rx="3.4" ry="4" fill="#FF7597" stroke={INK} strokeWidth="2.4" />
    );
  } else if (mood === 'happy') {
    mouth = (
      <g>
        <path
          d="M 54 68.5 Q 60 76.2 66 68.5 Q 63 70 60 68.5 Q 57 70 54 68.5 Z"
          fill="#FF7597"
          stroke={INK}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </g>
    );
  } else if (expression === 'smug') {
    mouth = (
      <path d="M 55 70.2 Q 62 72.5 66.5 67.8" fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
    );
  } else if (expression === 'blush') {
    mouth = (
      <path d="M 57 69.8 Q 60 72.8 63 69.8" fill="none" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
    );
  } else {
    mouth = (
      <g>
        <path
          d="M 53.5 69.2 Q 56.8 73 60 69.2 Q 63.2 73 66.5 69.2"
          fill="none"
          stroke={INK}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {species === 'puppy' && expression === 'sparkle' && (
          <path
            d="M 57.6 71.2 C 57.6 74.8, 62.4 74.8, 62.4 71.2 Z"
            fill="#FF7D9B"
            stroke={INK}
            strokeWidth="1.6"
          />
        )}
      </g>
    );
  }

  return (
    <g>
      {mouth}
      {nose}
    </g>
  );
}

function renderAccessory(
  accessory: string,
  lx: number,
  rx: number,
  ey: number,
  cheekY: number,
  species: string,
) {
  const isFrog = species === 'frog';
  const lensR = isFrog ? 8.6 : 9.4;

  switch (accessory) {
    case 'glasses':
      return (
        <g>
          <circle cx={lx} cy={ey} r={lensR} fill="rgba(255,255,255,0.28)" stroke={INK} strokeWidth="2.8" />
          <circle cx={rx} cy={ey} r={lensR} fill="rgba(255,255,255,0.28)" stroke={INK} strokeWidth="2.8" />
          <path
            d={`M ${lx + lensR} ${ey - 0.5} Q 60 ${ey - 3.5} ${rx - lensR} ${ey - 0.5}`}
            fill="none"
            stroke={INK}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          {!isFrog && (
            <>
              <line x1={lx - lensR} y1={ey - 1} x2={lx - lensR - 4.5} y2={ey - 2.5} stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
              <line x1={rx + lensR} y1={ey - 1} x2={rx + lensR + 4.5} y2={ey - 2.5} stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
            </>
          )}
          {/* Subtle glass glint */}
          <line x1={lx - 4} y1={ey - 4} x2={lx - 1} y2={ey - 1} stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
          <line x1={rx - 4} y1={ey - 4} x2={rx - 1} y2={ey - 1} stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
        </g>
      );

    case 'starshades':
      return (
        <g>
          <line x1={lx + 6} y1={ey - 1} x2={rx - 6} y2={ey - 1} stroke="#FFC947" strokeWidth="4.2" strokeLinecap="round" />
          <line x1={lx + 6} y1={ey - 1} x2={rx - 6} y2={ey - 1} stroke={INK} strokeWidth="2" strokeLinecap="round" />
          <Star5 cx={lx} cy={ey} r={isFrog ? 11.5 : 12.8} fill="#FFC947" stroke={INK} sw={2.6} />
          <Star5 cx={lx} cy={ey} r={isFrog ? 8 : 8.8} fill="#44304A" stroke="none" sw={0} />
          <Star5 cx={rx} cy={ey} r={isFrog ? 11.5 : 12.8} fill="#FFC947" stroke={INK} sw={2.6} />
          <Star5 cx={rx} cy={ey} r={isFrog ? 8 : 8.8} fill="#44304A" stroke="none" sw={0} />
          <line x1={lx - 3.5} y1={ey - 2.5} x2={lx + 1} y2={ey + 2} stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
          <line x1={rx - 3.5} y1={ey - 2.5} x2={rx + 1} y2={ey + 2} stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.65" />
        </g>
      );

    case 'monocle':
      return (
        <g>
          {/* Draping gold chain */}
          <path
            d={`M ${rx + lensR - 1} ${ey + 3} Q ${rx + lensR + 7} ${ey + 18} ${rx + 1} ${ey + 29}`}
            fill="none"
            stroke="#FFC947"
            strokeWidth="2.4"
            strokeDasharray="2.8 2.2"
            strokeLinecap="round"
          />
          <circle cx={rx} cy={ey} r={lensR} fill="rgba(220,242,255,0.34)" stroke="#FFC947" strokeWidth="4.2" />
          <circle cx={rx} cy={ey} r={lensR + 1.5} fill="none" stroke={INK} strokeWidth="1.9" />
          <circle cx={rx} cy={ey} r={lensR - 1.5} fill="none" stroke={INK} strokeWidth="1.4" />
          <line x1={rx - 4} y1={ey - 4} x2={rx - 0.5} y2={ey - 0.5} stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.78" />
        </g>
      );

    case 'hearts': {
      const renderHeart = (cx: number, cy: number, rot: number) => (
        <g transform={`translate(${cx} ${cy}) rotate(${rot})`}>
          <path
            d="M 0 3.6 C -4.8 0.2, -5.8 -3.8, -2.6 -4.6 C -1 -5, 0 -3.6, 0 -2.6 C 0 -3.6, 1 -5, 2.6 -4.6 C 5.8 -3.8, 4.8 0.2, 0 3.6 Z"
            fill="#FF5E7E"
            stroke={INK}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <circle cx="-1.8" cy="-2.4" r="0.85" fill="#FFFFFF" opacity="0.85" />
        </g>
      );
      return (
        <g>
          {renderHeart(32, cheekY + 0.5, -14)}
          {renderHeart(88, cheekY + 0.5, 14)}
        </g>
      );
    }

    case 'moneybag':
      return (
        <g transform="translate(94 87) rotate(10)">
          {/* Fluffy pinched top */}
          <path
            d="M -4 -9 L -7 -14 L -1 -12 L 2 -15 L 6 -12 L 4 -9 Z"
            fill="#F3D6A4"
            stroke={INK}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {/* Plump sack */}
          <path
            d="M -4 -9 C -12 -6, -14 4, -10 10 C -6 14, 6 14, 10 10 C 14 4, 12 -6, 4 -9 Z"
            fill="#F3D6A4"
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path
            d="M -9 7 C -5 11, 5 11, 9 7 C 7 11.5, -7 11.5, -9 7 Z"
            fill="#DEC08B"
          />
          {/* Red tie */}
          <rect x="-5.5" y="-10" width="11" height="3.2" rx="1.5" fill="#FF5E7E" stroke={INK} strokeWidth="1.8" />
          {/* Crisp green dollar sign */}
          <text
            x="0"
            y="6.8"
            textAnchor="middle"
            fontSize="13.5"
            fontWeight="900"
            fontFamily="Baloo 2, Nunito, sans-serif"
            fill="#1D8A4B"
            stroke={INK}
            strokeWidth="0.9"
          >
            $
          </text>
        </g>
      );

    case 'boba':
      return (
        <g transform="translate(95 85) rotate(11)">
          {/* Wide boba straw */}
          <rect x="-1.8" y="-21" width="4.2" height="12" rx="1.5" fill="#FF6B8A" stroke={INK} strokeWidth="2.2" />
          {/* Cup body */}
          <polygon
            points="-9,-6 9,-6 6.8,13 -6.8,13"
            fill="#FFFDF7"
            stroke={INK}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          {/* Warm milk tea liquid */}
          <polygon points="-7.6,-2 7.6,-2 5.9,11.6 -5.9,11.6" fill="#E6B88A" />
          {/* Glossy stripe */}
          <line x1="-4.5" y1="0" x2="-3.5" y2="9" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
          {/* Tapioca pearls */}
          <circle cx="-3" cy="9.5" r="2" fill={INK} />
          <circle cx="1.2" cy="10" r="2" fill={INK} />
          <circle cx="3.8" cy="7.2" r="1.8" fill={INK} />
          <circle cx="-0.6" cy="6.6" r="1.7" fill={INK} />
          {/* Dome lid */}
          <path
            d="M -10 -6 C -10 -12, 10 -12, 10 -6 Z"
            fill="#FFEAF0"
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <rect x="-10.8" y="-7.5" width="21.6" height="3" rx="1.5" fill="#FFFFFF" stroke={INK} strokeWidth="2" />
        </g>
      );

    case 'daisy':
      return (
        <g transform="translate(94 82) rotate(16)">
          {/* Stem & leaf */}
          <path d="M 0 2 Q -2 12 -4 20" fill="none" stroke="#2CC36B" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M 0 2 Q -2 12 -4 20" fill="none" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
          <path
            d="M -1 12 C 6 9, 9 13, 5 16 C 2 17, 0 15, -1 12 Z"
            fill="#2CC36B"
            stroke={INK}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Petals */}
          {[0, 60, 120, 180, 240, 300].map((deg) => (
            <ellipse
              key={deg}
              cx="0"
              cy="-6.5"
              rx="3.4"
              ry="5.2"
              fill="#FFFFFF"
              stroke={INK}
              strokeWidth="2"
              transform={`rotate(${deg})`}
            />
          ))}
          <circle cx="0" cy="0" r="4.2" fill="#FFC947" stroke={INK} strokeWidth="2.2" />
          <circle cx="-1.1" cy="-1.1" r="1" fill="#FFFDF7" />
        </g>
      );

    default:
      return null;
  }
}

function renderHat(hat: string, species: string) {
  if (hat === 'none') return null;

  // Headphones wrap naturally around the sides of the head
  if (hat === 'headphones') {
    const isFrog = species === 'frog';
    const cupY = isFrog ? 63 : 60;
    return (
      <g>
        <path
          d={isFrog ? 'M 22 63 C 16 12, 104 12, 98 63' : 'M 23 58 C 22 22, 98 22, 97 58'}
          fill="none"
          stroke={INK}
          strokeWidth="9.5"
          strokeLinecap="round"
        />
        <path
          d={isFrog ? 'M 22 63 C 16 12, 104 12, 98 63' : 'M 23 58 C 22 22, 98 22, 97 58'}
          fill="none"
          stroke="#4DA8FF"
          strokeWidth="4.6"
          strokeLinecap="round"
        />
        {/* Left cup */}
        <rect x="16" y={cupY - 10} width="12" height="20" rx="6" fill="#FF708D" {...STROKE_PROPS} />
        <rect x="24" y={cupY - 8} width="4.5" height="16" rx="2.2" fill="#FFFDF7" stroke={INK} strokeWidth="2" />
        {/* Right cup */}
        <rect x="92" y={cupY - 10} width="12" height="20" rx="6" fill="#FF708D" {...STROKE_PROPS} />
        <rect x="91.5" y={cupY - 8} width="4.5" height="16" rx="2.2" fill="#FFFDF7" stroke={INK} strokeWidth="2" />
      </g>
    );
  }

  let anchorY = 37;
  let scale = 0.98;
  if (species === 'cat') {
    anchorY = 37;
    scale = 0.94;
  } else if (species === 'bunny') {
    anchorY = 37;
    scale = 0.9;
  } else if (species === 'frog') {
    anchorY = WIDE_HATS.has(hat) ? 32 : 37;
    scale = WIDE_HATS.has(hat) ? 0.78 : 0.85;
  }

  let content: ReactElement | null = null;
  switch (hat) {
    case 'crown':
      content = (
        <g transform="rotate(-3)">
          <path
            d="M -16 2 L -19 -13 L -7 -5 L 0 -17 L 7 -5 L 19 -13 L 16 2 Z"
            fill="#FFC947"
            {...STROKE_PROPS}
          />
          <circle cx="-19" cy="-14.5" r="2.6" fill="#FFE89E" stroke={INK} strokeWidth="2.2" />
          <circle cx="0" cy="-18.5" r="3" fill="#FFE89E" stroke={INK} strokeWidth="2.2" />
          <circle cx="19" cy="-14.5" r="2.6" fill="#FFE89E" stroke={INK} strokeWidth="2.2" />
          <circle cx="0" cy="-4.5" r="2.5" fill="#FF5E7E" stroke={INK} strokeWidth="1.5" />
          <circle cx="-9.5" cy="-3.2" r="1.9" fill="#4DA8FF" stroke={INK} strokeWidth="1.3" />
          <circle cx="9.5" cy="-3.2" r="1.9" fill="#2CC36B" stroke={INK} strokeWidth="1.3" />
        </g>
      );
      break;

    case 'tophat':
      content = (
        <g transform="translate(0 -1) rotate(-6)">
          {/* Tall silk cylinder */}
          <path
            d="M -13 0 L -15 -22 C -15 -25, 15 -25, 15 -22 L 13 0 Z"
            fill="#342A30"
            {...STROKE_PROPS}
          />
          {/* Subtle silk sheen */}
          <line x1="-8" y1="-19" x2="-7" y2="-7" stroke="#685761" strokeWidth="2.8" strokeLinecap="round" />
          {/* Coral ribbon */}
          <path d="M -13.5 -6 L 13.5 -6 L 13 -1 L -13 -1 Z" fill="#FF5E7E" stroke={INK} strokeWidth="2.2" />
          <rect x="-3.2" y="-6.2" width="6.4" height="5.4" rx="1" fill="#FFC947" stroke={INK} strokeWidth="1.6" />
          {/* Crisp brim */}
          <ellipse cx="0" cy="0.5" rx="22" ry="5" fill="#342A30" {...STROKE_PROPS} />
        </g>
      );
      break;

    case 'beret':
      content = (
        <g transform="translate(1 1) rotate(-9)">
          <path d="M 0 -15 L 1 -20" stroke={INK} strokeWidth="3.6" strokeLinecap="round" />
          <path
            d="M -21 -1 C -23 -12, -10 -17, 2 -16 C 16 -15, 24 -7, 20 1 C 14 4, -14 4, -21 -1 Z"
            fill="#FF6B8A"
            {...STROKE_PROPS}
          />
          <path
            d="M -12 -9 C -6 -12, 4 -12, 10 -9"
            fill="none"
            stroke="#FFA3B7"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </g>
      );
      break;

    case 'bow':
      content = (
        <g transform="translate(0 -1)">
          {/* Left loop */}
          <path
            d="M -2 -2 C -14 -14, -24 -7, -20 3 C -17 10, -7 7, -2 1 Z"
            fill="#FF7597"
            {...STROKE_PROPS}
          />
          {/* Right loop */}
          <path
            d="M 2 -2 C 14 -14, 24 -7, 20 3 C 17 10, 7 7, 2 1 Z"
            fill="#FF7597"
            {...STROKE_PROPS}
          />
          <circle cx="-12" cy="-2" r="2" fill="#FFE6EE" />
          <circle cx="12" cy="-2" r="2" fill="#FFE6EE" />
          {/* Center knot */}
          <rect x="-5.5" y="-5.5" width="11" height="10" rx="4.5" fill="#FF98B1" {...STROKE_PROPS} />
        </g>
      );
      break;

    case 'witch':
      content = (
        <g transform="translate(0 -1) rotate(-5)">
          {/* Pointed storybook cone */}
          <path
            d="M -15 0 C -12 -12, -4 -20, 8 -25 C 12 -26.5, 14 -21, 9 -18 C 6 -15, 11 -7, 15 0 Z"
            fill="#6D5E9E"
            {...STROKE_PROPS}
          />
          {/* Gold band */}
          <path d="M -14.5 -4.5 Q 0 -2 14.5 -4.5 L 15 0.5 Q 0 3 -15 0.5 Z" fill="#FFC947" stroke={INK} strokeWidth="2.1" />
          <rect x="-3.4" y="-5" width="6.8" height="5.5" rx="1" fill="#FFF4CC" stroke={INK} strokeWidth="1.6" />
          {/* Wavy wide brim */}
          <path
            d="M -25 1 Q -12 -3 0 -1 Q 12 -3 25 1 Q 14 7 0 5 Q -14 7 -25 1 Z"
            fill="#6D5E9E"
            {...STROKE_PROPS}
          />
          <Star4 cx={10} cy={-22} r={4.2} fill="#FFE066" stroke={INK} sw={1.4} />
        </g>
      );
      break;

    case 'cap':
      content = (
        <g transform="translate(0 1)">
          {/* Dome */}
          <path
            d="M -19 1 C -19 -14, -10 -19, 0 -19 C 10 -19, 19 -14, 19 1 Z"
            fill="#4DA8FF"
            {...STROKE_PROPS}
          />
          {/* Front cream panel */}
          <path
            d="M -9 0 C -9 -11, -5 -17, 0 -17 C 5 -17, 9 -11, 9 0 Z"
            fill="#FFFDF7"
          />
          <Star5 cx={0} cy={-7.5} r={4.6} fill="#FFC947" stroke={INK} sw={1.5} />
          {/* Top button */}
          <circle cx="0" cy="-19.5" r="2.6" fill="#FFC947" stroke={INK} strokeWidth="2" />
          {/* Curved sporty visor */}
          <path
            d="M -19 0 Q 2 -5 24 1 Q 14 8 -14 4 Z"
            fill="#2E86DE"
            {...STROKE_PROPS}
          />
        </g>
      );
      break;

    case 'sprout':
      content = (
        <g transform="translate(0 1)">
          <path d="M 0 1 Q 0 -10 2 -14" fill="none" stroke="#1D8A4B" strokeWidth="4" strokeLinecap="round" />
          <path d="M 0 1 Q 0 -10 2 -14" fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
          {/* Left leaf */}
          <path
            d="M 1 -11 C -8 -20, -19 -15, -14 -7 C -10 -2, -2 -5, 1 -11 Z"
            fill="#3CD079"
            {...STROKE_THIN}
          />
          {/* Right leaf */}
          <path
            d="M 1 -12 C 8 -23, 20 -19, 16 -10 C 12 -4, 4 -7, 1 -12 Z"
            fill="#66E395"
            {...STROKE_THIN}
          />
        </g>
      );
      break;

    case 'chef':
      content = (
        <g transform="translate(0 0)">
          {/* Fluffy cloud puff */}
          <path
            d="M -15 -5 C -23 -8, -22 -20, -11 -19 C -8 -27, 8 -27, 11 -19 C 22 -20, 23 -8, 15 -5 Z"
            fill="#FFFFFF"
            {...STROKE_PROPS}
          />
          <path d="M -8 -16 Q -6 -10 -6 -7" fill="none" stroke="#E5D8C8" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M 8 -16 Q 6 -10 6 -7" fill="none" stroke="#E5D8C8" strokeWidth="2.2" strokeLinecap="round" />
          {/* Band */}
          <rect x="-15.5" y="-6.5" width="31" height="8" rx="3" fill="#FFFDF7" {...STROKE_PROPS} />
          <line x1="-13" y1="-2.5" x2="13" y2="-2.5" stroke="#FF5E7E" strokeWidth="2" strokeLinecap="round" />
        </g>
      );
      break;
  }

  return content ? (
    <g transform={`translate(60 ${anchorY}) scale(${scale})`}>{content}</g>
  ) : null;
}

export const MascotAvatar = memo(function MascotAvatar({
  avatar,
  size = 64,
  mood = 'idle',
  showRing = false,
  active = false,
  animated = false,
  className = '',
}: MascotAvatarProps) {
  const uid = useId().replace(/:/g, '');
  const clean = sanitizeAvatar(avatar);

  const palette = (PALETTES.find((p) => p.id === clean.palette) ?? PALETTES[0]) as PaletteDef;
  const ring = (RING_COLORS.find((r) => r.id === clean.ringColor) ?? RING_COLORS[0]) as RingDef;

  const isFrog = clean.species === 'frog';
  const eyeLX = isFrog ? 43 : 45;
  const eyeRX = isFrog ? 77 : 75;
  const eyeY = isFrog ? 49 : 60;
  const cheekY = isFrog ? 65 : 67.5;
  const holdingItem =
    clean.accessory === 'moneybag' ||
    clean.accessory === 'boba' ||
    clean.accessory === 'daisy';

  const headClipId = `mph-${uid}`;
  const torsoClipId = `mpt-${uid}`;
  const ringClipId = `mpr-${uid}`;
  const ringGradId = `mpg-${uid}`;

  // Slightly scale down inside token ring for tall hats or bunny ears so nothing clips
  const isTall = TALL_HATS.has(clean.hat) || clean.species === 'bunny';
  const innerScale = isTall ? 0.77 : 0.83;
  const innerOffsetY = isTall ? 63.5 : 62;

  const classes = [
    'mp-avatar',
    animated ? 'mp-avatar-animated' : '',
    mood === 'happy' ? 'mp-avatar-happy' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const headPath = isFrog
    ? 'M 60 40 C 82 40, 95 50, 95 64 C 95 79, 80 87, 60 87 C 40 87, 25 79, 25 64 C 25 50, 38 40, 60 40 Z'
    : 'M 60 36 C 82 36, 95 48, 95 63 C 95 79, 80 87, 60 87 C 40 87, 25 79, 25 63 C 25 48, 38 36, 60 36 Z';

  const torsoPath =
    'M 38 82 C 34 95, 40 106, 60 106 C 80 106, 86 95, 82 82 C 79 75, 41 75, 38 82 Z';

  const canBlink =
    animated &&
    mood === 'idle' &&
    (clean.expression === 'sparkle' || clean.expression === 'blush' || clean.expression === 'star');

  const mascotGroup = (
    <g className="mp-avatar-body">
      {/* Ground shadow (standalone mode) */}
      {!showRing && (
        <ellipse cx="60" cy="109.5" rx="26" ry="5" fill="rgba(58, 38, 29, 0.14)" />
      )}

      {/* Flowing back cape */}
      {clean.outfit === 'cape' && (
        <path
          d="M 35 81 C 25 91, 24 103, 33 106 L 87 106 C 96 103, 95 91, 85 81 Z"
          fill="#E53E60"
          {...STROKE_PROPS}
        />
      )}

      {/* Cute stubby feet */}
      <ellipse
        cx="48"
        cy="104.5"
        rx="6.2"
        ry="4.2"
        fill={clean.species === 'duck' ? '#FF9F2E' : palette.base}
        {...STROKE_PROPS}
      />
      <ellipse
        cx="72"
        cy="104.5"
        rx="6.2"
        ry="4.2"
        fill={clean.species === 'duck' ? '#FF9F2E' : palette.base}
        {...STROKE_PROPS}
      />

      {/* Torso base */}
      <path d={torsoPath} fill={palette.base} />
      <g clipPath={`url(#${torsoClipId})`}>
        <ellipse cx="60" cy="105" rx="28" ry="10" fill={palette.shade} opacity="0.6" />
      </g>

      {/* Outfit */}
      {renderOutfit(clean.outfit, palette, torsoClipId)}

      {/* Torso crisp outline on top of clipped outfit */}
      <path d={torsoPath} fill="none" {...STROKE_PROPS} />

      {/* Stubby arms / paws */}
      <ellipse
        cx="35"
        cy="91"
        rx="6.2"
        ry="4.8"
        transform="rotate(-26 35 91)"
        fill={palette.base}
        {...STROKE_PROPS}
      />
      <ellipse
        cx={holdingItem ? 86 : 85}
        cy={holdingItem ? 88.5 : 91}
        rx="6.2"
        ry="4.8"
        transform={holdingItem ? 'rotate(-18 85 88.5)' : 'rotate(26 85 91)'}
        fill={palette.base}
        {...STROKE_PROPS}
      />

      {/* Back ears / bumps / tuft */}
      {renderBackEars(clean.species, palette, clean.hat)}

      {/* Head shape */}
      <path d={headPath} fill={palette.base} {...STROKE_PROPS} />

      {/* Frog seamless eye-bump blend (covers seam line between head & bumps) */}
      {isFrog && (
        <g>
          <circle cx="42" cy="46" r="10.7" fill={palette.base} />
          <circle cx="78" cy="46" r="10.7" fill={palette.base} />
        </g>
      )}

      {/* Head internal soft shading & species markings */}
      <g clipPath={`url(#${headClipId})`}>
        {/* Soft lower shade crescent */}
        <path
          d="M 22 72 Q 60 88 98 72 L 98 92 L 22 92 Z"
          fill={palette.shade}
          opacity="0.58"
        />
        {/* Soft vinyl glossy highlight */}
        {!isFrog && (
          <ellipse
            cx="47"
            cy="45"
            rx="10"
            ry="4.2"
            transform="rotate(-18 47 45)"
            fill="#FFFFFF"
            opacity="0.48"
          />
        )}
        {/* Cat tiny tabby forehead marks */}
        {clean.species === 'cat' && (
          <g stroke={palette.shade} strokeWidth="2.8" strokeLinecap="round" opacity="0.9">
            <line x1="54.5" y1="36.5" x2="55.5" y2="41.5" />
            <line x1="60" y1="36" x2="60" y2="42.5" />
            <line x1="65.5" y1="36.5" x2="64.5" y2="41.5" />
          </g>
        )}
        {/* Puppy cute soft eye spot & cream muzzle */}
        {clean.species === 'puppy' && (
          <>
            <ellipse
              cx="74"
              cy="59"
              rx="10.5"
              ry="9"
              transform="rotate(14 74 59)"
              fill={palette.shade}
              opacity="0.72"
            />
            <ellipse cx="60" cy="69.5" rx="13" ry="8.5" fill={palette.belly} />
          </>
        )}
        {/* Bear plush cream snout */}
        {clean.species === 'bear' && (
          <ellipse cx="60" cy="69.5" rx="12.5" ry="8.6" fill={palette.belly} />
        )}
        {/* Frog light cream lower chin */}
        {isFrog && (
          <ellipse cx="60" cy="75.5" rx="20" ry="9" fill={palette.belly} opacity="0.68" />
        )}
      </g>

      {/* Puppy floppy ears overlapping sides of head */}
      {clean.species === 'puppy' && (
        <g>
          <path
            d="M 31 46 C 20 49, 14 63, 19 74 C 23 81, 32 78, 33.5 69 C 34.5 61, 34 52, 31 46 Z"
            fill={palette.shade}
            {...STROKE_PROPS}
          />
          <path
            d="M 89 46 C 100 49, 106 63, 101 74 C 97 81, 88 78, 86.5 69 C 85.5 61, 86 52, 89 46 Z"
            fill={palette.shade}
            {...STROKE_PROPS}
          />
        </g>
      )}

      {/* Cat whiskers */}
      {clean.species === 'cat' && (
        <g stroke={INK} strokeWidth="2.4" strokeLinecap="round" opacity="0.82">
          <line x1="19" y1="62" x2="29" y2="64" />
          <line x1="19.5" y1="69" x2="29" y2="68.5" />
          <line x1="101" y1="62" x2="91" y2="64" />
          <line x1="100.5" y1="69" x2="91" y2="68.5" />
        </g>
      )}

      {/* Rosy cheeks */}
      <ellipse
        cx={isFrog ? 35 : 34.5}
        cy={cheekY}
        rx={clean.expression === 'blush' ? 7.4 : 6.1}
        ry={clean.expression === 'blush' ? 4.4 : 3.6}
        fill={palette.cheek}
        opacity={clean.expression === 'blush' ? 0.88 : 0.72}
      />
      <ellipse
        cx={isFrog ? 85 : 85.5}
        cy={cheekY}
        rx={clean.expression === 'blush' ? 7.4 : 6.1}
        ry={clean.expression === 'blush' ? 4.4 : 3.6}
        fill={palette.cheek}
        opacity={clean.expression === 'blush' ? 0.88 : 0.72}
      />
      {clean.expression === 'blush' && (
        <g stroke="#E85A7F" strokeWidth="1.5" strokeLinecap="round" opacity="0.65">
          <line x1="31.5" y1={cheekY + 1.4} x2="33.2" y2={cheekY - 1.4} />
          <line x1="35" y1={cheekY + 1.4} x2="36.7" y2={cheekY - 1.4} />
          <line x1="83.3" y1={cheekY + 1.4} x2="85" y2={cheekY - 1.4} />
          <line x1="86.8" y1={cheekY + 1.4} x2="88.5" y2={cheekY - 1.4} />
        </g>
      )}

      {/* Eyes */}
      <g
        className={canBlink ? 'mp-avatar-eyes' : undefined}
        style={canBlink ? { transformOrigin: `60px ${eyeY}px` } : undefined}
      >
        {renderEyes(clean.expression, mood, eyeLX, eyeRX, eyeY)}
      </g>

      {/* Nose & mouth */}
      {renderMouthAndNose(clean.species, clean.expression, mood)}

      {/* Hats */}
      {renderHat(clean.hat, clean.species)}

      {/* Accessories (eyewear, cheek stickers, held items) */}
      {renderAccessory(clean.accessory, eyeLX, eyeRX, eyeY, cheekY, clean.species)}
    </g>
  );

  const jailBars =
    mood === 'jail' ? (
      <g clipPath={showRing ? `url(#${ringClipId})` : undefined} opacity="0.82">
        {[34, 51.5, 68.5, 86].map((x) => (
          <g key={x}>
            <rect
              x={x - 2.6}
              y={showRing ? 10 : 20}
              width="5.2"
              height={showRing ? 100 : 90}
              rx="2.6"
              fill="#6E656E"
              stroke={INK}
              strokeWidth="1.8"
            />
            <line
              x1={x - 0.9}
              y1={showRing ? 14 : 24}
              x2={x - 0.9}
              y2={showRing ? 106 : 106}
              stroke="#B8B0B8"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
          </g>
        ))}
      </g>
    ) : null;

  return (
    <span
      className={classes}
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      <svg
        viewBox="0 0 120 120"
        width={size}
        height={size}
        className="mp-avatar-svg"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={headClipId}>
            <path d={headPath} />
          </clipPath>
          <clipPath id={torsoClipId}>
            <path d={torsoPath} />
          </clipPath>
          <clipPath id={ringClipId}>
            <circle cx="60" cy="60" r="47.2" />
          </clipPath>
          <radialGradient id={ringGradId} cx="38%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="52%" stopColor={ring.soft} />
            <stop offset="100%" stopColor={ring.soft} />
          </radialGradient>
        </defs>

        {showRing ? (
          <>
            {/* Active golden sparkle halo */}
            {active && (
              <g className="mp-avatar-halo">
                <circle
                  cx="60"
                  cy="60"
                  r="58.2"
                  fill="none"
                  stroke="#FFC947"
                  strokeWidth="3.2"
                  strokeDasharray="10 7"
                  strokeLinecap="round"
                />
                <Star4 cx={60} cy={1.8} r={5.4} fill="#FFC947" stroke={INK} sw={1.4} />
                <Star4 cx={118.2} cy={60} r={4.6} fill="#FFE07A" stroke={INK} sw={1.4} />
                <Star4 cx={60} cy={118.2} r={4.6} fill="#FFC947" stroke={INK} sw={1.4} />
                <Star4 cx={1.8} cy={60} r={4.6} fill="#FFE07A" stroke={INK} sw={1.4} />
              </g>
            )}

            {/* Outer crisp dark outline for contrast on any board tile */}
            <circle cx="60" cy="60" r="55.2" fill={INK} />
            {/* Vibrant player ring */}
            <circle cx="60" cy="60" r="52.4" fill={ring.hex} />
            {/* Glossy white inner rim */}
            <circle cx="60" cy="60" r="47.2" fill={`url(#${ringGradId})`} stroke="#FFFFFF" strokeWidth="2.8" />
            {/* Soft top sheen inside token */}
            <ellipse
              cx="60"
              cy="28"
              rx="30"
              ry="13"
              fill="#FFFFFF"
              opacity="0.55"
              clipPath={`url(#${ringClipId})`}
            />

            {/* Mascot framed cleanly inside circular token */}
            <g clipPath={`url(#${ringClipId})`}>
              <g transform={`translate(60 ${innerOffsetY}) scale(${innerScale}) translate(-60 -62)`}>
                {mascotGroup}
              </g>
            </g>

            {jailBars}
          </>
        ) : (
          <>
            {mascotGroup}
            {jailBars}
          </>
        )}
      </svg>
    </span>
  );
});

export default MascotAvatar;
