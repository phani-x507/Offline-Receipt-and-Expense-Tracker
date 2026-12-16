import { StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Stop,
} from 'react-native-svg';

import { colors, tabularNumbers } from '@/theme';

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

interface CategoryDonutProps {
  segments: DonutSegment[];
  centerValue: string;
  size?: number;
}

const VIEW = 240;
const CX = VIEW / 2;
const CY = VIEW / 2;
const RADIUS = 88;
const STROKE = 26;
/** Visual gap between neighbouring segments, in viewBox units. */
const GAP = 10;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function mixHex(hex: string, target: [number, number, number], amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const mix = (from: number, to: number) =>
    Math.round(from + (to - from) * amount)
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r, target[0])}${mix(g, target[1])}${mix(b, target[2])}`;
}

function polar(angle: number, radius: number) {
  return {
    x: CX + Math.cos(angle) * radius,
    y: CY + Math.sin(angle) * radius,
  };
}

function arcPath(start: number, end: number, radius: number): string {
  const p0 = polar(start, radius);
  const p1 = polar(end, radius);
  const largeArc = end - start > Math.PI ? 1 : 0;
  return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
}

/**
 * Modern donut chart: thick gradient segments with rounded ends and clean gaps,
 * drawn entirely with vector primitives.
 */
export function CategoryDonut({
  segments,
  centerValue,
  size = 240,
}: CategoryDonutProps) {
  const total = segments.reduce((sum, seg) => sum + Math.max(seg.value, 0), 0);

  const prepared = segments.map((seg, index) => {
    const light = mixHex(seg.color, [255, 255, 255], 0.5);
    const dark = mixHex(seg.color, [0, 0, 0], 0.28);
    return { seg, index, light, dark };
  });

  const gradients = (
    <Defs>
      {prepared.map(({ seg, index, light, dark }) => (
        <LinearGradient
          key={seg.key}
          id={`donut-gradient-${index}`}
          gradientUnits="userSpaceOnUse"
          x1={18}
          y1={12}
          x2={VIEW - 24}
          y2={VIEW - 16}
        >
          <Stop offset="0" stopColor={light} />
          <Stop offset="0.52" stopColor={seg.color} />
          <Stop offset="1" stopColor={dark} />
        </LinearGradient>
      ))}
    </Defs>
  );

  const gapAngle = GAP / RADIUS;
  const capAngle = STROKE / 2 / RADIUS;

  let cursor = -Math.PI / 2;
  const arcs = prepared.map(({ seg, index }) => {
    const value = Math.max(seg.value, 0);
    const angle = total > 0 ? (value / total) * Math.PI * 2 : 0;
    const start = cursor;
    const end = cursor + angle;
    cursor = end;
    const gradient = `url(#donut-gradient-${index})`;

    if (segments.length === 1) {
      return (
        <Circle
          key={seg.key}
          cx={CX}
          cy={CY}
          r={RADIUS}
          stroke={gradient}
          strokeWidth={STROKE}
          fill="none"
        />
      );
    }

    const arcLength = angle * RADIUS;
    const available = arcLength - GAP;

    // Very thin slice: show it as a rounded dot so it stays visible.
    if (available < 8) {
      const mid = (start + end) / 2;
      const point = polar(mid, RADIUS);
      return (
        <Circle
          key={seg.key}
          cx={point.x}
          cy={point.y}
          r={STROKE / 2 - 1.5}
          fill={gradient}
        />
      );
    }

    // Short slice: flat-capped arc between the gaps.
    if (available < STROKE + 6) {
      const a0 = start + gapAngle / 2;
      const a1 = end - gapAngle / 2;
      const d = arcPath(a0, a1, RADIUS);
      return (
        <Path
          key={seg.key}
          d={d}
          stroke={gradient}
          strokeWidth={STROKE}
          strokeLinecap="butt"
          fill="none"
        />
      );
    }

    // Regular slice: rounded caps inset so the visual gap stays GAP wide.
    const a0 = start + gapAngle / 2 + capAngle;
    const a1 = end - gapAngle / 2 - capAngle;
    const d = arcPath(a0, a1, RADIUS);
    return (
      <Path
        key={seg.key}
        d={d}
        stroke={gradient}
        strokeWidth={STROKE}
        strokeLinecap="round"
        fill="none"
      />
    );
  });

  const innerDiameter = (size * (RADIUS * 2 - STROKE)) / VIEW;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`0 0 ${VIEW} ${VIEW}`}>
        {gradients}
        {arcs}
      </Svg>
      <View
        pointerEvents="none"
        style={[styles.center, { width: size, height: size }]}
      >
        <View style={{ maxWidth: innerDiameter - 12, alignItems: 'center' }}>
          <Text style={styles.centerLabel}>TOTAL</Text>
          <Text
            style={[styles.centerValue, tabularNumbers]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.55}
          >
            {centerValue}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.muted,
    letterSpacing: 1.4,
  },
  centerValue: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '800',
    color: colors.text,
    marginTop: 3,
    letterSpacing: -0.3,
    textAlign: 'center',
  },
});
