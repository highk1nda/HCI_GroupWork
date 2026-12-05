// Input mode buttons (M+K / Mic / Cam / Both): switches how you control the editor.
import * as voice from '../input/voice.js';
import * as camera from '../input/camera.js';
import { FEATURES } from '../config.js';
import { toast } from './statusBar.js';
import { openChat, setSpacePushToTalk } from './chatPanel.js';
//usesCamera — determines whether the selected mode requires the camera. usesMic — determines whether the selected mode requires the microphone.
const usesCamera = id => id === 'cam' || id === 'both';
const usesMic = id => id === 'mic' || id === 'both';

/**
 * Input group: Mouse and keyboard always works. Cam opens the camera source picker.
 * Mic opens the AI chat and turns on Space push-to-talk (needs FEATURES.voice + .ai).
 * Mic + cam ("Both") enables voice commands and camera hand tracking simultaneously.
 * Each mode's start() resolves true when ready.
 */
const MODES = [
  { id: 'mk', label: 'M+K', title: 'Mouse and keyboard', enabled: () => true, start: async () => true },
  {
    id: 'mic',
    label: 'Mic',
    title: 'Voice commands to the AI assistant',
    enabled: () => FEATURES.voice && FEATURES.ai,
    start: async () => {
      if (!(FEATURES.voice && FEATURES.ai)) return toast('Voice mode coming soon');
      openChat();
      if (!voice.isSupported()) {
        toast("This browser can't do speech recognition. Type in the AI chat instead.");
        return false;
      }
      setSpacePushToTalk(true);
      toast('Mic mode: hold Space (or the mic button) and speak');
      return true;
    },
  },
  /** Enables the Both button.
   * Checks whether speech recognition is supported.
   * Starts the camera if it is not already running.
   * Opens the AI assistant for voice commands.
   * Keeps an already connected camera running.
  */

  //prevents the camera selection window from unnecessarily opening when switching from Both to Cam.
  {
    id: 'cam',
    label: 'Cam',
    title: 'Webcam hand tracking',
    enabled: () => FEATURES.camera,
    start: async () => {
      return camera.isActive() ? true : await camera.start();
    },
  },
  { id: 'both',
    label: 'Both',
    title: 'Microphone and camera together',
    enabled: () => FEATURES.voice && FEATURES.ai && FEATURES.camera,
    start: async () => {
      if (!voice.isSupported()) {
        toast('Speech recognition is not supported');
        return false;
      }

      if (!camera.isActive()) {
        if (!(await camera.start())) return false;
      }

      openChat();
      toast('Both mode: use hand gestures and hold Space to speak');

      return true;
    },
  },
];

let current = 'mk'; // active mode id
let select = (id) => {}; // replaced in initInputMode once the buttons exist

/**
 * Switch to an input mode, as if its button was clicked. Resolves true when that mode is on.
 * Cam while already in Cam reopens the camera picker (to switch cameras).
 */
export async function activateMode(id) {
  const mode = MODES.find((m) => m.id === id);
  if (!mode.enabled()) {
    await mode.start(); // dummy: shows its toast
    return false;
  }
  //allows to click Cam or Both again to change your camera source.
  if (mode.id === current) {
    if (usesCamera(id)) {
      return await camera.start();
    }
    return true;
  }
  if (await mode.start()) {
    select(mode.id);
    return true;
  }
  return false;
}

/** Draw the Input buttons and switch modes when they're clicked. */
export function initInputMode() {
  const row = document.getElementById('input-buttons');
  const buttons = MODES.map((mode) => {
    const btn = document.createElement('button');
    btn.textContent = mode.label;
    btn.title = mode.enabled() ? mode.title : `${mode.title} (coming soon)`;
    btn.className = 'input-btn' + (mode.enabled() ? '' : ' dummy');
    btn.setAttribute('role', 'radio');
    btn.addEventListener('click', () => activateMode(mode.id));
    row.append(btn);
    return { btn, mode };
  });

  // Highlight the active mode; leaving Cam stops the camera, leaving Mic stops Space push-to-talk
  select = (id) => {
    if (usesCamera(current) && !usesCamera(id)) {
    camera.stop();
    }

    if (usesMic(current) && !usesMic(id)) {
    voice.stopListening();
    }

    setSpacePushToTalk(usesMic(id));
    current = id;
    for (const { btn, mode } of buttons) {
      btn.classList.toggle('active', mode.id === current);
      btn.setAttribute('aria-checked', String(mode.id === current));
    }
  };
  select(current);

  // Camera stopped by itself (error, unplugged): fall back to Mouse + keyboard
  camera.onCameraEnd(() => {
    if (current === 'both') {
      select('mic');
    } else if (current === 'cam') {
      select('mk');
    }
  });

  // Mic / webcam option panel in the workspace corner: greyed dummy for now
  document.getElementById('option-panel').addEventListener('click', () => toast('Mic / webcam options coming soon'));
}
