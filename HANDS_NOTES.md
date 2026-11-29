# HANDS_NOTES.md: How to use the hand gestures

Person 2 (Hands) · LZSCC.241 HCI group project · Talk and Gesture

This file explains how to use the three main gestures: **pinch to move**, **two-hand scaling (and zoom)** and **orbit**. Values in *italics* are defaults from the config file and can be tuned. Check them against the final code before submitting.

---

## 0. Before you start

- Sit about **40 to 70 cm** from the webcam, with your face and both hands inside the frame.
- Use **even lighting**. Avoid a bright window behind you.
- Allow the browser to use the camera. Video is processed locally and is never stored.
- Rest your **elbows on the desk** where possible. Gestures are small and relative, so you never need to hold your arms high.
- Works with the **left or right hand**.
- Press the debug key to see the skeleton overlay, the current gesture label and the confidence.

### Quick reference

| Goal | Gesture | End it with | Keyboard / mouse fallback |
|---|---|---|---|
| Select an object | Point with the index finger, then pinch (or hold still briefly) | Open hand | Click the object |
| Move the selected object | **Pinch** (thumb + index) and move | **Open hand** | Drag with the mouse |
| Scale the selected object | **Both hands pinching**, move apart or together | Open one hand | Scale keys or voice |
| Zoom the camera | Same two-hand pinch, with **nothing selected** | Open one hand | Mouse wheel |
| Orbit the camera | **Closed fist** and move | **Open hand** | Right-mouse drag or arrow keys |

---

## 1. Pinch: move the selected object

**What it does:** the selected object follows your hand, like picking it up between two fingers.

**How to use it**
1. Select the object first: point at it with your index finger until it highlights, then pinch or hold still. You can also say "move this" while pointing.
2. **Touch the thumb tip to the index fingertip.** Keep the other fingers relaxed. The label shows **"Move"** and the object highlights.
3. **Move your hand.** The object moves relative to where you started pinching.
   - Left and right move it sideways.
   - Up and down move it up and down, or forward and back on the floor, depending on the editor's mode.
   - Moving your hand closer to the camera or further away can control depth, if enabled.
4. **Open your hand** (all fingers extended) to drop the object.

**Tips**
- **Relative movement:** the object moves by the same amount your hand moves. To go further, drop it, move your hand back, pinch again and continue. This is like lifting a mouse, and it prevents tired arms.
- A small dead zone ignores tiny shakes. Make a clear movement to start.
- Pinch firmly. The gesture starts when the thumb and index are very close (*PINCH_ENTER*) and only ends when you clearly separate them (*PINCH_EXIT*), so a slightly loose pinch will not drop the object.

**Undo:** each completed move is one step on the undo stack (Ctrl+Z, or the undo voice command).

**If it does not work**
- The pinch is not recognised: face the palm toward the camera, keep the thumb and index visible and not hidden behind the other fingers.
- The object drops by itself: pinch harder, or improve the lighting.
- The object jumps when you pinch: hold still for a moment before moving.

---

## 2. Two hands: scale the object (or zoom the camera)

Both uses share the same gesture, so the **selection state decides** what happens:

| State | Result |
|---|---|
| An object is **selected** | Scales the **object** |
| **Nothing** is selected | Zooms the **camera** |

**How to use it**
1. Show **both hands** to the camera.
2. **Pinch with both hands** (thumb + index on each). The label shows **"Scale"** (object) or **"Zoom"** (camera).
3. **Move the hands apart** to make the object bigger, or to zoom in.
4. **Move the hands together** to make it smaller, or to zoom out.
5. **Open one or both hands** to finish.

**How it works:** the system measures the distance between your two pinch points when the gesture starts, and compares it with the current distance. Doubling the distance doubles the size. Only the **ratio** matters, so it works at any distance from the camera.

**Tips**
- Keep both hands at about the same height, with the pinch points visible.
- Scale has minimum and maximum limits (*SCALE_MIN*, *SCALE_MAX*), so the object cannot vanish or become huge.
- To scale a lot, repeat: open the hands, bring them together, pinch again and spread again.
- Zoom changes only the view, so it is **not** added to the undo stack. Object scaling **is** undoable.
- Do not start with one hand pinching, and then add the second hand while moving an object. Release first, then use two hands.

**Fallback:** mouse wheel for zoom, scale keys or a voice command such as "make it bigger" for scaling.

---

## 3. Orbit: rotate the camera

**What it does:** you "grab the world" and turn it, like dragging with the mouse.

**How to use it**
1. **Close your hand into a fist** (all fingers curled, thumb tucked). The label shows **"Orbit"** and the skeleton overlay changes colour.
2. **Move the fist.**
   - Move **right**, the scene turns right.
   - Move **left**, the scene turns left.
   - Move **up or down**, the view tilts up or down. The tilt is limited (about ±80°), so the camera never flips over.
3. **Open your hand** to stop. The camera stays where it is.

**Tips**
- **Small movement is enough.** Moving your hand across about half the frame rotates the view by about 180° (*ORBIT_GAIN_YAW*, *ORBIT_GAIN_PITCH*).
- **Re-grab (clutch):** if you run out of room, open your hand, move it back to a comfortable position and close the fist again. The orbit **continues from the current angle**. Repeat as many times as you need.
- A small dead zone (*ORBIT_DEADZONE*) ignores tiny movements, so the view does not wobble while you close your fist.
- If an object is selected, the camera orbits around it. Otherwise it orbits around the room centre.
- A fist does **not** work while an object is grabbed or a two-hand gesture is active.
- Orbit changes only the view, so it is **not** on the undo stack. Press **R** (or use the reset-view command) to return to the default camera.

**If it does not work**
- The fist is confused with a pinch: curl **all** fingers, including the index, and tuck the thumb across them.
- The orbit starts by itself: this is a false trigger. Tell the team, because *FIST_ENTER* and *FIST_FRAMES* may need tuning.
- Direction feels inverted: invert yaw or pitch in the config (mirror setting).

**Fallback:** right-mouse drag, arrow keys, or the voice commands "rotate left" and "rotate right".

---

## 4. What the system shows you

- **Skeleton overlay:** the tracked hand points.
- **Gesture label:** Move, Scale, Zoom, Orbit, or none.
- **Highlight:** the hovered object and the grabbed object are visibly different.
- **Legend:** a small panel listing the available gestures.
- **Messages:** "Hand lost", "Camera not available" or "Low frame rate", with a switch to mouse and keyboard.

## 5. Combining with voice

- Point at an object, then say **"make this bigger"**, **"make this red"** or **"move this"**. The hovered or grabbed object is the target of the command.
- Use voice for **what** to do (colour, delete, undo) and gestures for **where and how much** (position, size, view).

## 6. Comfort and fatigue

- Work in **short bursts**. Open your hand and rest it between actions.
- Do not hold gestures in the air longer than needed. Pinch, move, release.
- Rate your tiredness (1 to 10) after each condition during the study.
- If gestures are uncomfortable or not possible, use the mouse and keyboard or voice alternatives. Every gesture has one.

## 7. Settings (all in the config file)

| Group | Constants |
|---|---|
| Smoothing | *minCutoff*, *beta* (One Euro filter) |
| Hand detection | *MIN_CONFIDENCE*, *LOST_FRAMES* |
| Pinch | *PINCH_ENTER*, *PINCH_EXIT*, *PINCH_FRAMES* |
| Fist / orbit | *FIST_ENTER*, *FIST_EXIT*, *FIST_FRAMES*, *ORBIT_DEADZONE*, *ORBIT_GAIN_YAW*, *ORBIT_GAIN_PITCH*, *PITCH_MIN*, *PITCH_MAX*, *ORBIT_DAMPING* |
| Two-hand scale / zoom | *SCALE_MIN*, *SCALE_MAX*, *ZOOM_GAIN* |

Distances are divided by hand size (wrist to middle-finger knuckle), so the same thresholds work at different distances from the camera.

## 8. Known limitations

- Dim or backlit scenes lower the recognition rate.
- A hand turned edge-on, or fingers hiding each other, can cause missed or wrong gestures.
- Fist and pinch can be confused if the fingers are only partly curled.
- Two hands overlapping can swap the left and right labels.
- Hands held in the air for a long time cause fatigue ("gorilla arm"), hence the short, relative gestures.

## 9. AI use statement (to adapt)

AI assistants (Claude, GitHub Copilot) were used to draft the gesture-detection code and these notes. I reviewed the code, tested it on the webcam, tuned the thresholds myself and can explain each function.