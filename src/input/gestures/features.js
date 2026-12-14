// Hand frames -> numbers that can be compared. Pure functions: no DOM, no Three.js.
//
// A hand here is { label: 'Left' | 'Right', points: [{ x, y, z } x 21] } in "user space":
// 0-1 coordinates as the user sees them in the mirrored preview, and Left = the user's own
// left hand (camera.js converts MediaPipe's output into this form).

/** @typedef {{ x: number, y: number, z?: number }} Point */
/** @typedef {{ label: 'Left' | 'Right', confidence?: number, points: Point[] }} Hand */

export const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length; // average of a list
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y); // 2D distance between two points

/** Map MediaPipe's handedness category according to the active camera orientation. */
export function mapHandednessLabel(categoryName, swap = true) {
  const label = categoryName === 'Left' || categoryName === 'Right' ? categoryName : 'Left';
  return swap ? (label === 'Left' ? 'Right' : 'Left') : label;
}

/** Low-pass filter for one coordinate: strong smoothing at rest, fast response during movement. */
export class OneEuroFilter {
  constructor({ minCutoff = 1.2, beta = 0.12, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.lastTime = null;
    this.lastValue = null;
    this.lastDerivative = 0;
  }

  /** Filter a value; the first frame initializes the filter. */
  filter(value, timeMs) {
    if (this.lastValue === null) {
      this.lastValue = value;
      this.lastTime = timeMs;
      return value;
    }
    const dt = Math.max(1, timeMs - this.lastTime) / 1000;
    this.lastTime = timeMs;
    const derivative = (value - this.lastValue) / dt;
    const alphaD = this.alpha(this.dCutoff, dt);
    this.lastDerivative = alphaD * derivative + (1 - alphaD) * this.lastDerivative;
    const cutoff = this.minCutoff + this.beta * Math.abs(this.lastDerivative);
    const alpha = this.alpha(cutoff, dt);
    this.lastValue = alpha * value + (1 - alpha) * this.lastValue;
    return this.lastValue;
  }

  /** Convert a cutoff frequency to a low-pass coefficient. */
  alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /** Start this landmark fresh after it was lost or reinitialized. */
  reset() {
    this.lastTime = null;
    this.lastValue = null;
    this.lastDerivative = 0;
  }
}

/** One Euro filters for every coordinate of every MediaPipe landmark. */
export class HandLandmarkSmoother {
  constructor(settings = {}) {
    this.settings = settings;
    this.filters = new Map();
  }

  /** Apply the same tuned filter to x, y, and z without storing frames or raw logs. */
  filter(hands, timeMs) {
    const active = new Set();
    const filtered = hands.map((hand) => {
      const handKey = hand.label;
      active.add(handKey);
      return {
        ...hand,
        points: hand.points.map((point, index) => {
          const key = `${handKey}:${index}`;
          let list = this.filters.get(key);
          if (!list) {
            list = ['x', 'y', 'z'].map(() => new OneEuroFilter(this.settings));
            this.filters.set(key, list);
          }
          return {
            x: list[0].filter(point.x, timeMs),
            y: list[1].filter(point.y, timeMs),
            z: point.z == null ? undefined : list[2].filter(point.z, timeMs),
          };
        }),
      };
    });

    // Labels are stable enough to keep separate Left and Right filters. A label
    // disappearing or changing hands clears only landmarks that are no longer used.
    for (const key of this.filters.keys()) {
      if (![...active].some((label) => key.startsWith(`${label}:`))) this.filters.delete(key);
    }
    return filtered;
  }

  /** Remove all landmark state for a clean start or camera restart. */
  reset() {
    this.filters.clear();
  }

  /** Replace live tuning values without recreating recognition state. */
  updateSettings(settings) {
    this.settings = settings;
    for (const filters of this.filters.values()) {
      for (const filter of filters) Object.assign(filter, {
        minCutoff: settings.minCutoff,
        beta: settings.beta,
        dCutoff: settings.dCutoff,
      });
    }
  }
}

/** Left hand first, then right. Two hands with the same label: leftmost wrist first. */
export function sortHands(hands) {
  return [...hands].sort((a, b) =>
    a.label === b.label ? a.points[0].x - b.points[0].x : a.label === 'Left' ? -1 : 1,
  );
}

/** Average palm size (wrist -> base of the middle finger, points 0 -> 9). */
export function palmSize(hands) {
  return avg(hands.map((h) => dist(h.points[0], h.points[9]))) || 1;
}

/** Midpoint between the wrists (or the wrist, for one hand). */
export function wristCenter(hands) {
  return { x: avg(hands.map((h) => h.points[0].x)), y: avg(hands.map((h) => h.points[0].y)) };
}

/** Palm center from the wrist and four MCP landmarks for hand-swipe tracking. */
export function palmCenter(hand) {
  const points = [0, 5, 9, 13, 17].map((index) => hand.points[index]);
  return { x: avg(points.map((point) => point.x)), y: avg(points.map((point) => point.y)) };
}

/**
 * Pose features: every point's x, y relative to the wrist center, divided by the palm size.
 * Same pose = same numbers, wherever the hands are and however far from the camera.
 * 42 numbers for one hand, 84 for two. z is left out (MediaPipe's z is noisy).
 * @param {Hand[]} hands
 */
export function poseFeatures(hands) {
  const sorted = sortHands(hands);
  const c = wristCenter(sorted);
  const size = palmSize(sorted);
  return sorted.flatMap((h) => h.points.flatMap((p) => [(p.x - c.x) / size, (p.y - c.y) / size]));
}

/** RMS distance per point between two pose feature vectors, in palm sizes. Different hand counts = Infinity. */
export function poseDistance(a, b) {
  if (a.length !== b.length || !a.length) return Infinity;
  let sum = 0;
  // numbers come in (x, y) pairs: add up the squared distance of each point
  for (let i = 0; i < a.length; i += 2) {
    const dx = a[i] - b[i];
    const dy = a[i + 1] - b[i + 1];
    sum += dx * dx + dy * dy;
  }
  return Math.sqrt(sum / (a.length / 2));
}

/** How fast the hands move, in palm sizes per second. 0 when the hand count changed. */
export function handSpeed(prev, cur, dtMs) {
  if (!prev?.length || prev.length !== cur.length || dtMs <= 0) return 0;
  const a = sortHands(prev);
  const b = sortHands(cur);
  let total = 0;
  let n = 0;
  a.forEach((h, i) =>
    h.points.forEach((p, j) => {
      total += dist(p, b[i].points[j]);
      n++;
    }),
  );
  // average point movement, in palm sizes, per second
  return total / n / palmSize(b) / (dtMs / 1000);
}

/** Distance between the two wrists in palm sizes (0 for one hand). Grows when hands move apart. */
export function handSpread(hands) {
  if (hands.length < 2) return 0;
  const [a, b] = sortHands(hands);
  return dist(a.points[0], b.points[0]) / palmSize(hands);
}


/**
 * Move an object along X, Y, and Z using a pinch gesture.
 *
 * X: Move hand left/right.
 * Y: Move hand up/down.
 * Z: Move hand closer/farther from camera.
 */
export function movedTransform(
  before,
  origin,
  center,
  sensitivity,
  depthRatio = 1
) {
  // Estimate hand depth from its apparent size.
  const depth =
    Number.isFinite(depthRatio) && depthRatio > 0
      ? Math.max(-0.75, Math.min(0.75, Math.log(depthRatio)))
      : 0;

  // Ignore tiny depth movements to reduce jitter.
  const deadZone = 0.075;

  const depthAfterDeadZone =
    Math.sign(depth) *
    Math.max(0, Math.abs(depth) - deadZone);

  return {
    ...before,
    position: [
      // X-axis: left and right
      before.position[0] +
        (center.x - origin.x) * sensitivity,

      // Y-axis: up and down
      before.position[1] -
        (center.y - origin.y) * sensitivity,

      // Z-axis: toward and away from camera
      before.position[2] +
        depthAfterDeadZone * sensitivity * 0.25,
    ],
  };
}


/** Return a uniformly scaled transform, bounded to keep hand-tracking spikes safe. */
export function scaledTransform(before, ratio, min = 0.2, max = 5) {
  return {
    ...before,
    scale: before.scale.map((value) => Math.max(min, Math.min(max, value * ratio))),
  };
}

/** Convert an open-palm horizontal swipe into camera orbit; right-to-left means orbit right. */
export function orbitSwipeDegrees(previousX, currentX, sensitivity) {
  return -(currentX - previousX) * sensitivity;
}

/** Angle in degrees at point b, formed by points a-b-c. */
export function jointAngle(a, b, c) {
  const ab = { x: a.x - b.x, y: a.y - b.y };
  const cb = { x: c.x - b.x, y: c.y - b.y };
  const denom = Math.hypot(ab.x, ab.y) * Math.hypot(cb.x, cb.y);
  if (!denom) return 180;
  const cosine = (ab.x * cb.x + ab.y * cb.y) / denom;
  return (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
}

/** Tip-to-MCP distance for one finger, normalized by wrist-to-middle-MCP palm size. */
export function tipToMcpRatio(hand, tipIndex, mcpIndex) {
  const size = dist(hand.points[0], hand.points[9]) || 1;
  return dist(hand.points[tipIndex], hand.points[mcpIndex]) / size;
}

/** Semantic one-hand pose scores and normalized measurements. */
export function classifyHandPose(hand, settings = {}) {
  if (!hand?.points?.length) return null;
  const size = dist(hand.points[0], hand.points[9]) || 1;
  const pinchDistance = dist(hand.points[4], hand.points[8]) / size;
  const fingerSpecs = [
    { tip: 8, pip: 6, mcp: 5 },
    { tip: 12, pip: 10, mcp: 9 },
    { tip: 16, pip: 14, mcp: 13 },
    { tip: 20, pip: 18, mcp: 17 },
  ];
  const fingerStates = fingerSpecs.map(({ tip, pip, mcp }) => {
    const tipToPip = dist(hand.points[tip], hand.points[pip]) / size;
    const tipToMcp = dist(hand.points[tip], hand.points[mcp]) / size;
    const angle = jointAngle(hand.points[mcp], hand.points[pip], hand.points[tip]);
    const straightAngle = settings.fingerStraightAngle ?? 145;
    const curlAngle = settings.fingerCurlAngle ?? 105;
    const straightLength = settings.fingerExtended ?? 0.75;
    const curlLength = settings.fingerCurled ?? 0.55;
    const straight = tipToPip >= straightLength * 0.6
      && tipToMcp >= straightLength
      && angle >= straightAngle;
    const curled = tipToPip <= curlLength * 1.05
      && tipToMcp <= straightLength
      && (angle <= curlAngle || tipToMcp <= curlLength);
    return {
      tipToPip,
      tipToMcp,
      angle,
      straight,
      curled,
    };
  });
  const thumbRatio = tipToMcpRatio(hand, 4, 2);
  const tipToMcpRatios = fingerSpecs.map(({ tip, mcp }) => dist(hand.points[tip], hand.points[mcp]) / size);

  const pinchEnter = settings.pinchEnter ?? 0.25;
  const pinchExit = settings.pinchExit ?? 0.32;
  const pinchEnterHit = pinchDistance <= pinchEnter;
  const pinchExitHit = pinchDistance <= pinchExit;
  const pinchScore = pinchEnterHit ? 1 : pinchExitHit ? 0.5 : 0;
  const straightCount = fingerStates.filter((finger) => finger.straight).length;
  const curledCount = fingerStates.filter((finger) => finger.curled).length;
  const extendedCount = straightCount;
  const fistCount = curledCount;
  const highFingerCount = tipToMcpRatios.filter((ratio) => ratio >= (settings.fingerExtended ?? 0.75)).length;
  const lowFingerCount = tipToMcpRatios.filter((ratio) => ratio <= (settings.fingerCurled ?? 0.55)).length;
  const openScore = Math.max(0, Math.min(1, Math.max(extendedCount, highFingerCount) / 4));
  const fistScore = Math.max(0, Math.min(1, Math.max(fistCount, lowFingerCount) / 4));
  const indexPointed = fingerStates[0].straight;
  const otherCurled = fingerStates.slice(1).filter((finger) => finger.curled).length >= 2;
  const pointingScore = indexPointed && otherCurled ? 1 : 0;
  const indexExtended = tipToMcpRatios[0] > (settings.pinchIndexMin ?? 0.3);
  const pinch = pinchEnterHit && indexExtended;
  const pinchForTwoHands = pinchDistance <= (settings.twoHandPinchExit ?? Math.max(pinchExit, pinchEnter + 0.12))
    && !(lowFingerCount >= 3 && highFingerCount <= 1);
  const fist = lowFingerCount >= 3 && highFingerCount <= 1 && !pinch;
  const open = highFingerCount >= 3 && lowFingerCount <= 1;
  const pointing = pointingScore === 1 && !pinch && !open;
  const pattern = pinch ? 'pinch'
    : pointing ? 'pointing'
    : open ? 'open'
    : fist ? 'fist'
    : 'neutral';

  return {
    pinchDistance,
    pinchScore,
    pinch,
    pinchForTwoHands,
    fistScore,
    fist,
    openScore,
    open,
    pointingScore,
    pointing,
    pattern,
    thumbRatio,
    fingerStates,
  };
}

/** Classify semantic poses for one or two hands without absolute screen coordinates. */
export function classifyHands(hands, settings = {}) {
  const sorted = sortHands(hands);
  const one = sorted.map((hand) => ({
    label: hand.label,
    sourceLabel: hand.sourceLabel ?? null,
    ...classifyHandPose(hand, settings),
  }));
  const twoPinching = one.length === 2 && one.every((hand) => hand.pinchForTwoHands);
  const patterns = one.map((hand) => hand.pattern);
  const mixed = one.length === 2
    && one[0].pattern !== 'neutral'
    && one[1].pattern !== 'neutral'
    && patterns[0] !== patterns[1];
  const orbitSwipe = one.length === 2
    && one.some((hand) => hand.pattern === 'fist')
    && one.some((hand) => hand.pattern === 'open');
  return {
    hands: one,
    mixed,
    orbitSwipe,
    conflict: mixed
      ? {
          type: 'mixed',
          message: `${one[0].label}: ${patterns[0]} / ${one[1].label}: ${patterns[1]}`,
          hands: one,
        }
      : null,
    pinch: one.length === 1 && one[0].pinch,
    twoHandPinch: twoPinching,
    fist: one.find((hand) => hand.fist) ?? null,
    open: one.find((hand) => hand.open) ?? null,
    pointing: one.find((hand) => hand.pointing) ?? null,
  };
}
