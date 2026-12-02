// App settings in one place: which features are switched on, and where the AI server is.
// One feature flag per input mode, so unfinished voice/camera code never breaks the editor.
// While a flag is false, its button stays a dummy that shows a coming-soon toast.
export const FEATURES = {
  voice: true, // mic push-to-talk in the AI chat + the top Mic mode
  camera: true, // Cam mode: camera preview + hand skeleton
  gestures: true, // Hand settings: record poses / motions and recognize them
  vdoNinja: true, // Accept VDO.Ninja view links as camera sources // VDO.Ninja as a video source in the camera picker
  ai: true, // AI assistant chat panel (premade commands + Claude / Ollama / LM Studio)
};

// Which AI answers (Claude / Ollama / LM Studio), their addresses and models are chosen in the
// chat panel's switch and saved in localStorage 'demo3d.ai'. Defaults: src/ai/providers.js.
