# VDO.Ninja camera input

This branch enables the existing **VDO.Ninja link** option under **Cam**.

1. On a phone or other computer, open `https://vdo.ninja/?push=HCIHandsDemo` (use your own unique stream ID). Press camera. Allow camera access and start sharing.
2. In the 3D editor, select **Cam** → **VDO.Ninja link**. Paste `https://vdo.ninja/?view=HCIHandsDemo`, then press **Connect camera**.
3. A bottom-right preview should appear, and MediaPipe uses the received frames for hand tracking, just as it does with a physical webcam.
4. To switch back, select **Cam** again and choose **This device's camera**, or select **M+K** to stop camera mode.

Notes:
- The sender must be live. Use a **VIEW** link, not its **PUSH** link. The code accepts one stream ID at a time.
- Normal view links may include `&room=…` and `&password=…`. If a room/private stream is used, copy its complete solo view link.
- This uses the official VDO.Ninja SDK loaded from jsDelivr (`@vdoninja/sdk@1.6.2`)(application downloads the VDO.Ninja SDK (Software Development Kit) from jsDelivr, an online service that hosts JavaScript libraries.); internet is required for both that library and the remote live stream.
- For testing, run `python -m http.server 5173` and visit `http://localhost:5173`. Opening `index.html` directly as `file://` will not work.
- Remote-camera previews are treated like selfies and mirrored to match existing MediaPipe code. If you point the phone at someone else rather than yourself, handedness may appear reversed.
- View links, including passwords, are saved locally in browser localStorage as the last-used camera source. Don't paste or expose private links on shared devices.
- This change hasn't been tested against a live remote VDO.Ninja sender in the current environment. Network/browser interoperability should be verified on your devices.
