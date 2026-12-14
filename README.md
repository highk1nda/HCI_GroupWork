**GitHub Repository:** https://github.com/highk1nda/HCI_GroupWork


# 3D Demo — HCI Group Work

A small browser 3D editor you can control with mouse + keyboard, chat, voice and hand gestures.
How the code works: [plan_folders/HOW-IT-WORKS.md](plan_folders/HOW-IT-WORKS.md).

## Run it

In this folder:

```powershell
python -m http.server 5173
```

Open http://localhost:5173 in desktop Chrome. Unit tests: http://localhost:5173/tests/

## Chat and voice commands

Type in the AI assistant panel, or click **Mic** and hold Space (or the mic button) to speak.
Every sentence goes through the same `handle(text, source)` (`src/ai/handle.js`):

1. **Simple questions** ("how many cubes?", "what's selected?", "what's in the scene?",
   "what color is the heart?") are answered straight from the scene.
2. **Premade commands** run instantly, offline and free, also several in one sentence:
   "add 3 blue cones", "add a cube and make it red", "add a heart, paint it purple and rotate it 90 degrees",
   "make it twice as big", "move it 2 left", "delete all cubes", "undo", "zoom in".
   Ready-made objects too: "add a big red house with 2 floors", "add a table with four chairs",
   "put a tree next to the house", "make the roof green", "remove the chimney".
3. **Anything else** goes to the AI as a whole sentence, e.g. "make the biggest sphere green",
   "line up three cubes in a row", or builds something new from parts: "build a castle".

One sentence = one undo step, labelled with the sentence in Past actions. If the AI's answer has an invalid
step, or creates objects you didn't ask for, nothing runs and the chat says why.

### Prefabs (ready-made objects)

The **Prefabs** button lists them: house, table, chair, dining set, tree, pine, snowman, car, lamp post,
bench, fence, tower, rocket. Each one is a group of parts; double-click picks a single part.
They are written in code in `src/prefabs/`.

Build something (or let the AI do it), select the group and click **Save as prefab**: from then on
"add a castle" works without AI. Saved prefabs live in the browser (`localStorage` key `demo3d.prefabs`);
Export / Import moves them to another computer. To share one with the whole team, put the exported file
in `prefabs/` ([prefabs/README.md](prefabs/README.md)).

After pulling a change to `bridge/schema.json`, restart `bridge.py`: it reads the file only at startup.

### Editing a shape

Select one object and press **Tab**. **1** Points, **2** Bend (a line through the object),
**3** Lattice (a box of handles), each soft or hard. **P** pins, **+** adds a bend point,
Shift + drag selects a box, *Apply* bakes the result into the points.

### Choosing the AI

The switch at the top of the chat picks **Claude · Ollama · LM Studio**. Each has a status dot
(green = reachable, grey = offline, amber = answering). The gear sets the address and model,
tests the connection, and turns on *fallback* (if the chosen AI doesn't answer, try the others).
The choice is saved in the browser (`localStorage` key `demo3d.ai`). Under each reply you see
which AI answered and how long it took.

| | Claude | Ollama | LM Studio |
| --- | --- | --- | --- |
| Start it | `cd bridge` then `python bridge.py` ([bridge/README.md](bridge/README.md)) | Ollama app running, `ollama pull qwen3.5:4b` | Developer tab, start server, Enable CORS |
| Address | localhost:8787 | localhost:11434 | localhost:1234 |
| Cost / internet | your Claude plan / needed | free / offline | free / offline |

The Claude bridge is **personal and local only**: it uses your Claude Code login and plan limits.
Never deploy it or share it. Premade commands work even when no AI is running.

The plans: `plan_folders/chat-voice-commands-plan.pdf`, `plan_folders/3D_Demo_-_AI_Selection_Plan.pdf`.


## Software Requirements

- Python 3
- Google Chrome with WebGL support
- Webcam for hand gestures
- Microphone for voice commands
- Internet connection for required CDN libraries
- Node.js 22+ (optional, for automated analysis scripts)
- Optional AI providers: Claude, Ollama or LM Studio

