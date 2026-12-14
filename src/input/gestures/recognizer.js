import { FEATURES } from '../../config.js';
import { dispatch } from '../../intents/dispatcher.js';
import * as objects from '../../scene/objects.js';
import * as selection from '../../scene/selection.js';
import { cloneTransform, sameTransform } from '../../types.js';
import * as recorder from './recorder.js';
import { isControlling as handCursorControlling } from './handCursor.js';
import * as store from './store.js';
import {
  poseFeatures,
  handSpeed,
  handSpread,
  wristCenter,
  palmCenter,
  palmSize,
  HandLandmarkSmoother,
  classifyHands,
  movedTransform,
  scaledTransform,
  orbitSwipeDegrees,
} from './features.js';
import { distancesPerShape, pickBest, HoldTrigger, FrameDebouncer } from './poseMatcher.js';
import { MotionWatcher } from './motionMatcher.js';

// Every camera frame comes here. While recording, frames go to the recorder.
// Otherwise the hands are either still or moving:
//   still  -> compare with recorded poses; one held long enough -> dispatch add
//   moving -> compare the last ~2 s with recorded motions (DTW) -> dispatch zoom / orbit
// With "continuous" on, a recognized zoom / orbit keeps following the hands until they
// stop or drop. Only intents are created; the scene and camera are never touched here.

const STILL_BELOW = 0.6; // palm sizes per second: below this the hands count as still
const MOVING_ABOVE = 1.2; // above this they count as moving (in between: keep the last state)
const ZOOM_STEP = 1.25; // discrete zoom, like the + button
const ORBIT_STEP = 30; // discrete orbit, degrees
const FOLLOW_STILL_MS = 700; // continuous control ends after the hands rest this long
const MOTION_EVERY = 3; // run DTW every 3rd moving frame
const SCALE_MIN = 0.2;
const SCALE_MAX = 5;

let prev = null; // last frame { hands, t }
let speed = 0; // smoothed hand speed
let still = true;
let stillSince = 0;
let tracking = false; // confidence/debounce state: false until a hand is reliably visible
let confidenceEnterFrames = 0;
let confidenceExitFrames = 0;
let lostFrames = 0;
let stillFrames = 0;
let movingFrames = 0;
let suppressed = false; // Hand settings open: show matches, never create anything
let frameNo = 0;
let lastMotion = null; // latest motion match (kept for the test bars)
let follow = null; // continuous control: { action, hands, spread, x }
let semanticControl = null; // active gesture preview, committed once on release
const poseTrigger = new HoldTrigger();
const motionTrigger = new HoldTrigger();
const motions = new MotionWatcher();
const landmarkSmoother = new HandLandmarkSmoother(store.settings());
const poseDebouncer = new FrameDebouncer();
const semanticDebouncer = new FrameDebouncer();
const listeners = [];

/** Pause / resume firing (the Hand settings dialog pauses it while open). */
export function setSuppressed(value) {
  suppressed = value;
  poseTrigger.reset();
  motionTrigger.reset();
  poseDebouncer.reset();
  semanticDebouncer.reset();
  follow = null;
  finishSemanticControl();
}

/** Subscribe to what the recognizer sees each frame (test mode, hold ring, follow badge). */
export function onRecognizerUpdate(fn) {
  listeners.push(fn);
  return () => listeners.splice(listeners.indexOf(fn), 1);
}

/** @param {import('./features.js').Hand[]} hands @param {number} t ms */
export function onFrame(hands, t) {
  const settings = store.settings();
  landmarkSmoother.updateSettings(settings);
  poseDebouncer.enterFrames = settings.poseEnterFrames;
  poseDebouncer.exitFrames = settings.poseExitFrames;
  semanticDebouncer.enterFrames = settings.semanticFrames;
  semanticDebouncer.exitFrames = settings.semanticFrames;

  // Use handedness confidence to reject unstable detections. The lower exit
  // threshold keeps a hand tracked through brief confidence dips.
  const confident = hands.filter((h) => (h.confidence ?? 1) >= settings.confidenceExit);
  const confidence = confident.length
    ? confident.reduce((sum, h) => sum + (h.confidence ?? 1), 0) / confident.length
    : 0;
  if (!confident.length) {
    confidenceEnterFrames = 0;
  } else if (confidence >= settings.confidenceEnter) {
    confidenceEnterFrames++;
    confidenceExitFrames = 0;
  } else {
    confidenceEnterFrames = 0;
    confidenceExitFrames++;
  }
  if (!tracking && confidenceEnterFrames >= settings.confidenceFrames) tracking = true;
  if (tracking && confidenceExitFrames >= settings.confidenceFrames) tracking = false;

  if (!confident.length) lostFrames++;
  else lostFrames = 0;
  if (lostFrames > settings.dropoutFrames) {
    tracking = false;
    landmarkSmoother.reset();
    prev = null;
  }
  const smoothed =
    tracking && confident.length ? landmarkSmoother.filter(confident, t) : (landmarkSmoother.reset(), []);
  if (!tracking) {
    finishSemanticControl();
    poseDebouncer.reset();
    semanticDebouncer.reset();
    poseTrigger.reset();
    motionTrigger.reset();
    motions.clear();
    listeners.forEach((fn) =>
      fn({ hands: [], confidence, lostFrames, speed: 0, still: true, live: false, pose: null, motion: null, follow: null, fired: null }),
    );
    return;
  }
  if (recorder.isRecording()) return recorder.feed(smoothed, t);

// The virtual cursor owns pointing and selection gestures.
// Prevent other gesture commands from firing at the same time.

if (handCursorControlling() && !suppressed) {
  finishSemanticControl();

  poseTrigger.reset();
  motionTrigger.reset();
  poseDebouncer.reset();
  semanticDebouncer.reset();

  follow = null;
  motions.clear();

  prev = null;
  return;
}


  if (!FEATURES.gestures) return;

  // still or moving? (smoothed, with a gap between the two limits so it doesn't flicker)
  const sameCount = prev?.hands.length === smoothed.length;
  const raw = prev && sameCount ? handSpeed(prev.hands, smoothed, Math.max(10, t - prev.t)) : 0;
  speed = smoothed.length && sameCount ? speed * 0.6 + raw * 0.4 : 0; // mostly old value + a bit of new = smooth
  const wasStill = still;
  if (speed < STILL_BELOW) {
    stillFrames++;
    movingFrames = 0;
    if (stillFrames >= settings.stillEnterFrames) still = true;
  } else if (speed > MOVING_ABOVE) {
    movingFrames++;
    stillFrames = 0;
    if (movingFrames >= settings.movingEnterFrames) still = false;
  } else {
    stillFrames = 0;
    movingFrames = 0;
  }
  if (still && !wasStill) stillSince = t;
  prev = { hands: smoothed, t };

  const live = settings.enabled && !suppressed && store.hasAnyGesture();
  const classified = classifyHands(smoothed, settings);
  const rawSemantic = classified.orbitSwipe
      ? 'orbit-swipe'
      : classified.twoHandPinch
        ? 'two-pinch'
        : classified.conflict
        ? `Left: ${classified.hands.find((h) => h.label === 'Left')?.pattern ?? 'neutral'} / Right: ${classified.hands.find((h) => h.label === 'Right')?.pattern ?? 'neutral'}`
        : classified.pinch
          ? 'pinch'
          : classified.pointing
            ? 'pointing'
            : classified.fist
              ? 'fist'
              : classified.open
                ? 'open'
                : null;
  const semanticKey = semanticDebouncer.update(rawSemantic);
  const update = {
    hands: smoothed,
    confidence,
    lostFrames,
    speed,
    still,
    live,
    pose: null,
    motion: null,
    follow: null,
    fired: null,
    semantic: {
      key: semanticKey,
      rawKey: rawSemantic,
      ...classified,
    },
  };

  if (processSemanticControl(smoothed, classified, semanticKey, settings, update)) {
    motions.clear();
    listeners.forEach((fn) => fn(update));
    return;
  }

  if (smoothed.length) motions.push(smoothed, t);
  else motions.clear();

  // decide what to do this frame: keep following, check poses, check motions, or nothing
  if (follow) {
    followHands(smoothed, t, settings, update);
  } else if (smoothed.length && still) {
    matchPose(smoothed, t, settings, live, update);
    motionTrigger.update(null, t, settings);
  } else if (smoothed.length) {
    poseTrigger.update(null, t, settings);
    matchMotion(t, settings, live, update);
  } else {
    poseTrigger.update(null, t, settings);
    motionTrigger.update(null, t, settings);
  }
  update.motion ??= lastMotion && t - lastMotion.t < 1000 ? lastMotion : null;

  listeners.forEach((fn) => fn(update));
}

/** Route semantic hand gestures to scene/camera controls, and commit object edits once for undo. */
function processSemanticControl(hands, classified, key, settings, update) {
  if (!settings.enabled || suppressed) {
    finishSemanticControl();
    return false;
  }
  if (!hands.length) {
    update.control = semanticControl?.action ?? null;
    return !!semanticControl;
  }
  if (semanticControl?.action === 'scale') {
    if (hands.length < 2) {
      semanticControl.paused = true;
      update.control = 'scale paused';
      return true;
    }
    if (key === 'open') {
      finishSemanticControl();
      update.control = 'released';
      return true;
    }
    if (key !== 'two-pinch') {
      semanticControl.paused = true;
      update.control = 'scale paused';
      return true;
    }
    if (semanticControl.paused) {
      semanticControl.before = cloneTransform(semanticControl.last);
      semanticControl.spread = handSpread(hands);
      semanticControl.paused = false;
    }
  }
  if (classified.conflict && !classified.orbitSwipe) {
    finishSemanticControl();
    update.control = 'conflicting hands';
    return true;
  }
  const selectedId = selection.get();
  if (key === 'open' && ['move', 'scale'].includes(semanticControl?.action)) {
    finishSemanticControl();
    update.control = 'released';
    return true;
  }

  let action = null;
  if (key === 'pinch' && selectedId) action = 'move';
  else if (key === 'two-pinch') action = selectedId ? 'scale' : 'zoom';
  else if (key === 'orbit-swipe' && classified.orbitSwipe) {
  action = selectedId ? 'rotate' : 'orbit';
  }



  if (!action) {
    const wasActive = !!semanticControl;
    if (wasActive) finishSemanticControl();
    return wasActive;
  }
  
  if (
    semanticControl?.action !== action ||
    (semanticControl?.id ?? null) !== selectedId
   ) {

    finishSemanticControl();
    beginSemanticControl(action, selectedId, getControlHands(action, classified, hands));
  }
  if (!semanticControl) return true;
  update.control = action;
  update.follow = action;
  update.fired = action;
  updateSceneFromGesture(getControlHands(action, classified, hands), settings);
  return true;
}

/** Use the open palm alone for fist/open orbit, even if the other hand is also visible. */
function getControlHands(action, classified, hands) {
  if (!['orbit', 'rotate'].includes(action) || !classified.open) return hands;
  return hands.filter(
    (hand) => hand.label === classified.open.label
  );
}


/** Calculate the open palm's angle. */
function palmRoll(hand) {
  const wrist = hand.points[0];
  const knuckle = hand.points[9];

  return Math.atan2(
    knuckle.y - wrist.y,
    knuckle.x - wrist.x
  );
}

/** Calculate the shortest angle difference. */
function angleDifference(now, before) {
  const delta = now - before;

  return Math.atan2(
    Math.sin(delta),
    Math.cos(delta)
  );
}


/** Snapshot an object or camera gesture's clutch origin without applying any movement. */
function beginSemanticControl(action, id, hands) {
  if (action === 'move' && id && objects.has(id)) {
    const data = objects.toData(id);
    //records hand's initial size when you begin pinching
    semanticControl = {
      action,
      id,
      before: cloneTransform(data),
      last: cloneTransform(data),
      origin: wristCenter(hands),
      originPalmSize: palmSize(hands),
    };

  } else if (action === 'scale' && id && objects.has(id)) {
    const data = objects.toData(id);
    semanticControl = {
      action,
      id,
      before: cloneTransform(data),
      last: cloneTransform(data),
      spread: handSpread(hands),
      paused: false,
    };
  } else if (action === 'zoom') {
    semanticControl = { action, spread: handSpread(hands) };

  } else if (action === 'rotate' && id && objects.has(id)) {
    const before = cloneTransform(objects.toData(id));
    semanticControl = {
      action,
      id,
      before,
      last: cloneTransform(before),
      origin: palmCenter(hands[0]),
      originRoll: palmRoll(hands[0]),
    };
  } else if (action === 'orbit') {

    const center = palmCenter(hands[0]);

    semanticControl = {
      action,
      x: center.x,
      y: center.y
    };
  }
}

/** Apply one frame of relative movement, scaling, zoom, or camera orbit. */
function updateSceneFromGesture(hands, settings) {
  const state = semanticControl;
  if (!state || !hands.length) return;
  
  if (state.action === 'move' && state.id && objects.has(state.id)) {
    // Current hand position.
    const center = wristCenter(hands);

    // Estimate movement toward or away from the camera.
    const currentPalmSize = palmSize(hands);

    const depthRatio = state.originPalmSize > 0
      ? currentPalmSize / state.originPalmSize
      : 1;

    // Calculate X, Y, and Z movement.
    const after = movedTransform(
      state.before,
      state.origin,
      center,
      settings.movePerScreen * 0.5,
      depthRatio
    );

    // Update the object's position.
    objects.apply(state.id, after);
    state.last = after;

  } else if (state.action === 'scale' && state.id && objects.has(state.id)) {
    const spread = handSpread(hands);
    const ratio = state.spread > 0 ? spread / state.spread : 1;
    const after = scaledTransform(state.before, ratio, SCALE_MIN, SCALE_MAX);
    objects.apply(state.id, after);
    state.last = after;
  } else if (state.action === 'zoom') {
    const spread = handSpread(hands);
    if (state.spread > 0) {
      const factor = spread / state.spread;
      if (Math.abs(factor - 1) > 0.002) dispatch({ type: 'zoom', factor }, 'gesture');
    }
    state.spread = spread;
    
  } else if (
    state.action === 'rotate' &&
    state.id &&
    objects.has(state.id)
  ) {
    const hand = hands[0];
    const center = palmCenter(hand);

    // Rotation sensitivity.
    const sensitivity =
      (settings.orbitPerScreen * Math.PI / 180) * 0.45;

    // Horizontal and vertical palm movement.
    const dx = center.x - state.origin.x;
    const dy = center.y - state.origin.y;

    // Open-palm twisting.
    const roll = angleDifference(
      palmRoll(hand),
      state.originRoll
    );

    // Calculate rotation around X, Y, and Z.
    const after = {
      ...state.before,
      rotation: [
        state.before.rotation[0] - dy * sensitivity,
        state.before.rotation[1] + dx * sensitivity,
        state.before.rotation[2] - roll,
      ],
    };

    // Apply rotation to the selected object.
    objects.apply(state.id, after);

    // Save the latest rotation for Undo.
    state.last = after;

  } else if (state.action === 'orbit') {
    // Track the open hand's position.
    const center = palmCenter(hands[0]);

    // Horizontal rotation: left and right.
    const degrees = orbitSwipeDegrees(
      state.x,
      center.x,
      settings.orbitPerScreen
    );

    // Vertical rotation: up and down.
    const pitchDegrees =
      (center.y - state.y) *
      settings.orbitPerScreen *
      0.5;

    // Remember the hand's current position.
    state.x = center.x;
    state.y = center.y;

    // Send both rotation values to the camera.
    if (
      Math.abs(degrees) > 0.05 ||
      Math.abs(pitchDegrees) > 0.05
    ) {
      dispatch({
        type: 'orbit',
        degrees,
        pitchDegrees
      }, 'gesture');
    }
  }
}

/** Commit an object gesture as one undoable transform command, or end camera navigation. */
function finishSemanticControl() {
  const state = semanticControl;
  semanticControl = null;
  if (state?.id && state.before && state.last && objects.has(state.id) && !sameTransform(state.before, state.last)) {
    dispatch({ type: 'transform', id: state.id, before: state.before, after: state.last }, 'gesture');
  }
}

/** Still hands: nearest recorded pose; held for holdMs -> add that shape. */
function matchPose(hands, t, settings, live, update) {
  const distances = distancesPerShape(poseFeatures(hands), hands.length, store.allPoses());
  const enter = pickBest(distances, settings.poseEnterThreshold);
  let candidate = enter.key;
  if (poseDebouncer.current) {
    const exit = pickBest(distances, settings.poseExitThreshold);
    if (enter.key && enter.key !== poseDebouncer.current) candidate = enter.key;
    else if (exit.key !== poseDebouncer.current) candidate = enter.key;
    else candidate = poseDebouncer.current;
  }
  const stableKey = poseDebouncer.update(candidate);
  const best = stableKey
    ? { key: stableKey, nearest: enter.nearest, distance: distances[stableKey] ?? Infinity }
    : { key: null, nearest: enter.nearest, distance: enter.distance };
  const hold = poseTrigger.update(stableKey, t, settings);
  update.pose = { distances, ...best, progress: hold.progress };
  if (hold.fired && live) {
    update.fired = hold.fired;
    dispatch({ type: 'add', shape: hold.fired }, 'gesture');
  }
}

/** Moving hands: DTW against recorded motions; a match -> zoom / orbit step (and maybe follow). */
function matchMotion(t, settings, live, update) {
  const templates = store.motionTemplates();
  if (!Object.keys(templates).length || frameNo++ % MOTION_EVERY) return; // DTW is slow: not every frame
  const m = motions.match(templates, settings.threshold);
  lastMotion = { ...m, t };
  update.motion = lastMotion;
  const hit = motionTrigger.update(m.key, t, { holdMs: 0, cooldownMs: settings.cooldownMs });
  if (!hit.fired || !live) return;

  update.fired = hit.fired;
  const action = hit.fired;
  if (action === 'zoomIn') dispatch({ type: 'zoom', factor: ZOOM_STEP }, 'gesture');
  if (action === 'zoomOut') dispatch({ type: 'zoom', factor: 1 / ZOOM_STEP }, 'gesture');
  // hand moved left (dir -1) turns the view like dragging the mouse left
  if (action === 'orbit') dispatch({ type: 'orbit', degrees: -(m.dirs.orbit || 1) * ORBIT_STEP }, 'gesture');
  motions.clear();

  if (settings.continuous) {
    const hands = prev.hands;
    follow = { action, hands: hands.length, spread: handSpread(hands), x: wristCenter(hands).x };
  }
}

/** Continuous control: the camera follows the hands until they rest or drop. */
function followHands(hands, t, settings, update) {
  const end = () => {
    follow = null;
    // pause after the gesture, like after a discrete one
    poseTrigger.lastAt = motionTrigger.lastAt = t;
    motions.clear();
  };
  if (hands.length !== follow.hands || (still && t - stillSince > FOLLOW_STILL_MS)) return end();
  update.follow = follow.action;

  if (follow.action === 'orbit') {
    // turn by how far the hand moved since the last frame (x is 0-1 across the view)
    const x = wristCenter(hands).x;
    const degrees = -(x - follow.x) * settings.orbitPerScreen;
    follow.x = x;
    if (Math.abs(degrees) > 0.05) dispatch({ type: 'orbit', degrees }, 'gesture');
  } else {
    // zoom by the change in hand distance: 10% further apart = 10% closer
    const spread = handSpread(hands);
    const factor = follow.spread > 0 ? spread / follow.spread : 1;
    follow.spread = spread;
    if (Math.abs(factor - 1) > 0.002) dispatch({ type: 'zoom', factor }, 'gesture');
  }
}
