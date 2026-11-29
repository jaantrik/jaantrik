import { WHEEL_SEGMENTS } from "../../engine/constants.ts";
import type { Segment } from "../../protocol/types.ts";

const R = 100;
const SLICE = 360 / WHEEL_SEGMENTS.length;
const FILLS = [
  "var(--coral)",
  "var(--yellow)",
  "var(--blue)",
  "var(--mint)",
  "var(--orange)",
  "var(--lavender)",
  "var(--teal)",
  "var(--pink)",
];

function point(angleDeg: number, radius: number): string {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return `${(Math.cos(rad) * radius).toFixed(3)} ${(Math.sin(rad) * radius).toFixed(3)}`;
}

function sliceStyle(segment: Segment, index: number): { fill: string; text: string } {
  if (segment === "BANKRUPT") return { fill: "var(--ink)", text: "var(--white)" };
  if (segment === "LOSE A TURN") return { fill: "var(--white)", text: "var(--ink)" };
  if (segment === "FREE SPIN") return { fill: "var(--mint)", text: "var(--ink)" };
  return { fill: FILLS[index % FILLS.length] ?? "var(--coral)", text: "var(--ink)" };
}

/** The real 18-slice wheel as a decorative SVG (slice 0 sits under the pointer). */
export function WheelArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="-110 -110 220 220" aria-hidden="true" focusable="false">
      <circle r="108" fill="var(--ink)" />
      {WHEEL_SEGMENTS.map((segment, i) => {
        const start = i * SLICE - SLICE / 2;
        const end = start + SLICE;
        const { fill, text } = sliceStyle(segment, i);
        const label = typeof segment === "number" ? String(segment) : segment;
        const special = typeof segment !== "number";
        return (
          <g key={i}>
            <path
              d={`M0 0 L${point(start, R)} A${R} ${R} 0 0 1 ${point(end, R)} Z`}
              fill={fill}
              stroke="var(--ink)"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <text
              transform={`rotate(${i * SLICE}) translate(0 ${special ? -62 : -70}) rotate(-90)`}
              textAnchor="middle"
              dominantBaseline="central"
              fill={text}
              fontSize={special ? 7.2 : 13}
              fontWeight="900"
              letterSpacing={special ? 0.3 : 0}
            >
              {label}
            </text>
          </g>
        );
      })}
      {WHEEL_SEGMENTS.map((_, i) => {
        const [x, y] = point(i * SLICE + SLICE / 2, 104).split(" ");
        return <circle key={`bulb-${i}`} cx={x} cy={y} r="2.6" fill="var(--yellow)" />;
      })}
      <circle r="20" fill="var(--white)" stroke="var(--ink)" strokeWidth="3" />
      <circle r="8" fill="var(--coral)" stroke="var(--ink)" strokeWidth="3" />
    </svg>
  );
}

/** The fixed pointer above the wheel. */
export function WheelPointer({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 44" aria-hidden="true" focusable="false">
      <path
        d="M4 4 H36 L20 40 Z"
        fill="var(--coral)"
        stroke="var(--ink)"
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
