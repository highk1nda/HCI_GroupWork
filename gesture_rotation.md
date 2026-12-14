# Gesture Rotation — HCI 3D Editor

The **fist + open palm** gesture controls rotation. Keep one hand in a fist (✊) and move the other, open hand (🖐️).

## When an object is selected

| Open-hand movement | Rotation |
| --- | --- |
| Up / down | Rotate selected object around **X** |
| Left / right | Rotate selected object around **Y** |
| Twist the palm in the camera image | Rotate selected object around **Z** |

- Rotation uses the selected object's existing position and scale.
- Releasing the gesture saves the change as **one Undo action** (`Ctrl + Z`).
- The webcam overlay shows **“Rotate object: X / Y / Z”**.

## When no object is selected

The same fist + open-palm gesture rotates the **camera** instead:
- Move the open hand left/right to orbit horizontally.
- Move it up/down to orbit vertically.

## Implementation

- `src/input/gestures/recognizer.js` — chooses object rotation or camera orbit, measures hand movement and palm angle, applies the object's X/Y/Z rotation, and records the change for Undo.
- `src/ui/gestureOverlay.js` — displays the object-rotation message in the webcam preview.
- Existing `src/scene/viewport.js`, `src/intents/dispatcher.js`, and `src/types.js` changes support horizontal and vertical camera orbit.

## Testing

1. Save changes and press **Ctrl + Shift + R** in Chrome to reload JavaScript.
2. Select a cube and test all three hand movements.
3. Release the gesture and test **Ctrl + Z**.
4. Deselect the cube and confirm the same gesture orbits the camera.

> Note: Z rotation means turning your hand **in the camera image plane**, like turning a steering wheel. Live webcam behavior should be tested in the editor.
