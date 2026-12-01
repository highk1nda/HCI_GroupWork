// Push-to-talk speech -> text with the Web Speech API, ON-DEVICE (Chrome 139+).
// The audio is processed on this computer: nothing is sent to Google. If on-device
// recognition isn't possible, it does NOT fall back to the cloud; it reports an error.
// The text goes to the same runAI() as typing; this module only turns speech into words.
//
// The microphone is opened ONCE and that same stream feeds both the recogniser and the
// (temporary) clip recorder, so the two can't fight over the mic.

// ---- Temporary clip saving (for Person 5) ----
// 'off'      = never record audio
// 'memory'   = keep only the LAST clip in memory (lost on reload): getLastClip()
// 'download' = also save each clip as a file in your Downloads folder
// Chrome records WebM (Opus), not mp3. Whisper-style tools accept it as is.
// Keep these files on your own computer: don't commit them to GitHub.
const CLIP_MODE = 'download';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const LANG = 'en-US';
const OPTIONS = { langs: [LANG], processLocally: true };

let rec = null; // the running recogniser
let preparing = false; // checking the language pack / opening the mic
let cancelled = false; // button released while still preparing
let lastClip = null;

/** The most recent clip (a Blob), or null. */
export const getLastClip = () => lastClip;

/** Can this browser do ON-DEVICE speech recognition? (Chrome 139+; not Firefox.) */
export function isSupported() {
  return Boolean(Recognition) && typeof Recognition.available === 'function';
}

export const isListening = () => rec !== null || preparing; // is the mic on (or starting) right now?

/** Make sure the on-device language pack is installed. Resolves to an error code, or null if ready. */
async function prepare() {
  let state;
  try {
    state = await Recognition.available(OPTIONS);
  } catch {
    return 'on-device-unavailable';
  }
  if (state === 'unavailable') return 'on-device-unavailable';
  if (state === 'downloadable' || state === 'downloading') {
    // one-time download of the language pack
    try {
      const ok = await Recognition.install(OPTIONS);
      if (!ok) return 'language-pack-failed';
    } catch {
      return 'language-pack-failed';
    }
  }
  return null;
}

/** Open the microphone once. Resolves { stream } or { stream: null, problem }. */
async function openMic() {
  if (!navigator.mediaDevices?.getUserMedia) return { stream: null };
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ audio: true }) };
  } catch (err) {
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
      return { stream: null, problem: 'not-allowed' };
    }
    console.warn('[voice] could not open the microphone:', err);
    return { stream: null };
  }
}

const closeMic = (stream) => stream?.getTracks().forEach((t) => t.stop()); // turns the mic light off

/** Record the stream into a clip. Returns the recorder, or null if clips are off / unsupported. */
function startClip(stream) {
  if (CLIP_MODE === 'off' || !stream || typeof MediaRecorder === 'undefined') return null;
  try {
    const chunks = [];
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = () => {
      closeMic(stream);
      if (!chunks.length) return console.warn('[voice] clip is empty (no audio reached the recorder)');
      lastClip = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      console.log('[voice] clip saved:', lastClip.size, 'bytes');
      if (CLIP_MODE === 'download') downloadClip(lastClip);
    };
    recorder.start(250); // deliver data every 250 ms
    return recorder;
  } catch (err) {
    console.warn('[voice] clip recording unavailable:', err);
    return null;
  }
}

function downloadClip(blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `voice-${Date.now()}.webm`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Stop the recorder (it closes the mic when done), or just close the mic if there is no recorder. */
function finishClip(recorder, stream) {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  else closeMic(stream);
}

/** Start the recogniser on the shared mic track if Chrome supports that, else on the default mic. */
function startRecogniser(r, track) {
  if (track) {
    try {
      r.start(track);
      return;
    } catch (err) {
      console.warn('[voice] start(track) not supported, using the default mic:', err);
    }
  }
  r.start();
}

/**
 * Start listening (button / Space held down).
 * onText(text) while speaking (live, interim words); onDone(finalText, error) once it
 * stops; error is a Web Speech code such as 'not-allowed', 'no-speech', or one of ours:
 * 'on-device-unavailable', 'language-pack-failed', 'start-failed'.
 */
export function startListening({ onText, onDone }) {
  if (rec || preparing) return;
  preparing = true;
  cancelled = false;
  begin(onText, onDone);
}

async function begin(onText, onDone) {
  try {
    const problem = await prepare();
    if (problem) return onDone?.('', problem);

    const mic = await openMic();
    if (mic.problem) return onDone?.('', mic.problem);
    const stream = mic.stream;
    if (cancelled) {
      closeMic(stream);
      return onDone?.('', 'aborted'); // released before the mic could start
    }

    const recorder = startClip(stream);
    const track = stream?.getAudioTracks()[0];

    rec = new Recognition();
    rec.lang = LANG;
    rec.processLocally = true; // on-device: audio stays on this computer
    rec.interimResults = true;
    rec.continuous = true; // keep listening through short pauses while the button is held
    let finalText = '';
    let interim = '';
    let error = null;

    // finished phrases are added to finalText; the phrase still being spoken is "interim"
    rec.onresult = (e) => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r || !r[0]) continue;
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      onText?.((finalText + interim).trim());
    };
    rec.onerror = (e) => {
      error = e.error;
    };
    rec.onend = () => {
      finishClip(recorder, stream);
      rec = null;
      // released before the last words were final: use what was heard so far
      onDone?.(error ? '' : (finalText || interim).trim(), error);
    };

    try {
      startRecogniser(rec, track);
    } catch {
      finishClip(recorder, stream);
      rec = null;
      onDone?.('', 'start-failed');
    }
  } finally {
    preparing = false;
  }
}

/** Button / Space released: stop and deliver the final text. */
export function stopListening() {
  if (preparing) cancelled = true;
  rec?.stop();
}
