import { useEffect, useRef, useState } from 'react';

export interface Dice3DProps {
  values: [number, number] | null;
  rolling: boolean;
  isDouble?: boolean;
  size?: number;
  onClick?: () => void;
}

type PipCoord = [number, number];

const PIP_LAYOUTS: Record<number, PipCoord[]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [27, 27],
    [50, 50],
    [73, 73],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [27, 27],
    [73, 27],
    [50, 50],
    [27, 73],
    [73, 73],
  ],
  6: [
    [29, 24],
    [71, 24],
    [29, 50],
    [71, 50],
    [29, 76],
    [71, 76],
  ],
};

function clampFace(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.max(1, Math.min(6, Math.round(v)));
}

function randomFace(avoid?: number): number {
  let next = Math.floor(Math.random() * 6) + 1;
  if (avoid !== undefined && next === avoid) {
    next = (next % 6) + 1;
  }
  return next;
}

function DieFace({ value }: { value: number }) {
  const face = clampFace(value);
  const pips = PIP_LAYOUTS[face];
  const isOne = face === 1;
  const radius = isOne ? 13.5 : 9.6;
  const fill = isOne ? '#EF476F' : '#3A261D';

  return (
    <svg
      viewBox="0 0 100 100"
      width="100%"
      height="100%"
      aria-hidden="true"
      style={{ position: 'relative', zIndex: 1 }}
    >
      {pips.map(([cx, cy], idx) => (
        <g key={idx}>
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill={fill}
            stroke={isOne ? '#3A261D' : 'none'}
            strokeWidth={isOne ? 2.8 : 0}
          />
          <circle
            cx={cx - radius * 0.28}
            cy={cy - radius * 0.28}
            r={radius * 0.28}
            fill="#FFFFFF"
            opacity={isOne ? 0.65 : 0.28}
          />
        </g>
      ))}
    </svg>
  );
}

export function Dice3D({
  values,
  rolling,
  isDouble = false,
  size = 46,
  onClick,
}: Dice3DProps) {
  const [display, setDisplay] = useState<[number, number]>(() =>
    values ? [clampFace(values[0]), clampFace(values[1])] : [1, 6],
  );
  const [settled, setSettled] = useState(false);
  const prevRollingRef = useRef(rolling);

  useEffect(() => {
    if (!rolling) {
      if (values) {
        setDisplay([clampFace(values[0]), clampFace(values[1])]);
      }
      if (prevRollingRef.current) {
        setSettled(true);
        const timer = window.setTimeout(() => setSettled(false), 300);
        prevRollingRef.current = rolling;
        return () => window.clearTimeout(timer);
      }
      prevRollingRef.current = rolling;
      return;
    }

    prevRollingRef.current = true;
    setSettled(false);
    const interval = window.setInterval(() => {
      setDisplay(([a, b]) => [randomFace(a), randomFace(b)]);
    }, 68);
    return () => window.clearInterval(interval);
  }, [rolling, values?.[0], values?.[1]]);

  const showDouble = isDouble && !rolling && values !== null;
  const classes = [
    'mp-dice-wrap',
    onClick ? 'mp-dice-clickable' : '',
    rolling ? 'mp-dice-rolling' : '',
    settled ? 'mp-dice-settled' : '',
    showDouble ? 'mp-dice-double' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const cubeStyle = {
    width: `${size}px`,
    height: `${size}px`,
    borderWidth: size < 36 ? '2px' : '2.4px',
  };

  const label = rolling
    ? 'Đang tung xúc xắc'
    : values
      ? `Xúc xắc: ${display[0]} và ${display[1]}${showDouble ? ' (Đôi)' : ''}`
      : 'Tung xúc xắc';

  const content = (
    <>
      {showDouble && <span className="mp-dice-badge">✨ ĐÔI!</span>}
      <div className="mp-dice-unit">
        <div className="mp-dice-cube mp-dice-cube-a" style={cubeStyle}>
          <DieFace value={display[0]} />
        </div>
        <div className="mp-dice-shadow" />
      </div>
      <div className="mp-dice-unit">
        <div className="mp-dice-cube mp-dice-cube-b" style={cubeStyle}>
          <DieFace value={display[1]} />
        </div>
        <div className="mp-dice-shadow" />
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        onClick={onClick}
        aria-label={label}
        style={{ gap: `${Math.max(7, Math.round(size * 0.22))}px` }}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={classes}
      role="img"
      aria-label={label}
      style={{ gap: `${Math.max(7, Math.round(size * 0.22))}px` }}
    >
      {content}
    </div>
  );
}

export default Dice3D;
