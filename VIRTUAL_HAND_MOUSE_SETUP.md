# Virtual hand mouse (two-hand gesture control)

This feature adds a **virtual mouse** to the HCI 3D editor. One hand points to move the on-screen cursor; the **other hand** performs left-click or right-click gestures. The cursor works within the browser application, including toolbar buttons, color swatches, history controls, and the 3D workspace.

## Setup and calibration

1. Start the 3D editor using the project's normal development command (for example, `npm run dev`), then open it in your browser.
2. Select **Cam**, enable your webcam (or a working VDO.Ninja camera source), and open **Hands** settings.
3. Under **Virtual mouse**, select **Reset virtual mouse** if you have recordings from the earlier one-hand version.
4. Show **only one hand** to the camera. Make a pointing pose and press **Record Move**.
5. Still showing **only one hand**, make a thumbs-up pose and press **Record Left Click**.
6. Make a fist with **only one hand** visible and press **Record Right Click**. Right-click recording is optional; the first two recordings are required.
7. Close **Hands** settings. Show **both hands**: point with one hand and use the other to click. Either hand can be the pointer.

## Using the virtual mouse

| Gesture | Action |
| --- | --- |
| Point with index finger (hand 1) | Move the blue virtual cursor around the app |
| Thumbs-up (hand 2) | Left-click the item under the cursor; cursor turns green |
| Fist (hand 2) | Right-click in the 3D canvas; cursor turns orange and the object menu opens |
| Return the clicking hand to a neutral pose | Release the click so another click can be made |
| Remove the pointing hand or stop the camera | Hide the virtual cursor |

Hovering over supported controls highlights them; hovering over color swatches enlarges them slightly. A left-click activates supported page controls or selects a 3D object. Right-click uses the existing object context menu. **The pointing hand stays responsible for positioning**; the clicking hand does not move the cursor, and the cursor freezes during a recognized click pose.

## Notes and limitations

- This is an **in-app cursor**, not the Windows/system mouse pointer. It does not control other windows or browser chrome.
- Gesture recognition uses MediaPipe hand landmarks from the active camera source. Keep both hands visible and well lit, with minimal overlap.
- Calibration captures **one visible hand at a time**. Record a few examples of each pose if recognition is inconsistent. Pose samples are saved in browser `localStorage` under `demo3d.handCursor.v1`; **Reset virtual mouse** clears them.
- Click actions fire once per held gesture. Return the clicking hand to a neutral pose before clicking again. A short stability check and cooldown help prevent accidental repeat clicks.
- Right-click gestures open the existing context menu **only over the 3D canvas**. They do not open the browser's native right-click menu elsewhere.
- Continuous dragging, rotating objects by holding a virtual mouse button, slider dragging, and some browser-native controls are **not implemented**. Programmatic button clicks may also be restricted for browser-security-sensitive actions.
- The cursor is disabled while **Hands** settings are open or the editor is in shape-edit mode; close settings to use it.
- The initial two-hand implementation has not been validated on every webcam/device. Test all three gestures with the actual camera before a demonstration.

## Troubleshooting

- **No cursor:** Confirm the camera is active, **Record Move** and **Record Left Click** have saved examples, and **Hands** settings is closed. Keep your full pointing hand in view.
- **The cursor appears but cannot click:** Show a *second* hand, use its recorded thumbs-up or fist, and return it to neutral between clicks. Avoid overlapping the hands.
- **Wrong gesture or unreliable recognition:** Reset and re-record distinct poses in similar lighting, with fingers clearly visible; try a few samples per gesture.
- **A button highlights but does not behave as expected:** The virtual mouse calls the control's click action; not all browser controls support synthetic clicks or continuous input.
- **Right-click menu does not open:** Place the cursor directly over the 3D canvas, not over a toolbar, popup, camera preview, or other overlay.

## Relevant project files

- `src/input/gestures/handCursor.js` — recognition, tracking, cursor movement, and click actions.
- `src/input/gestures/recognizer.js` — avoids conflicting gesture actions while the virtual mouse is active.
- `src/scene/selection.js` — exposes `openContextMenuAt()` for gesture-based right-clicks.
- `src/ui/handSettings.js` — recording buttons and calibration instructions.
- `src/style.css` — virtual cursor colors and hover highlights.
- `src/main.js` — initializes the cursor and registers it for camera hand frames.
