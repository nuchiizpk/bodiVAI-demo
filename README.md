# bodiVAI-demo
bodiVAI Mobile Camera Prototype

### Local camera preview

Run `npm ci`, then `node local-vision.mjs` and `node preview.mjs` in separate terminals. Open http://127.0.0.1:8173/. The loopback service downloads BlazeFace model weights on first use and runs face detection and English OCR locally. Front or unknown cameras mask the outer frame before checking the center. A detected face or a failed local check blocks upload. Partial faces may be missed. Keep faces outside the guide. Rear cameras use the full view. The Coach never calls these food analysis endpoints.
