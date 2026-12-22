const base = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
let loading;
async function load() {
  const {
    FaceLandmarker: F,
    HandLandmarker: H,
    FilesetResolver,
  } = await import(base + "/vision_bundle.mjs");
  const vision = await FilesetResolver.forVisionTasks(base + "/wasm");
  const model = (C, n, opts) =>
    C.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath:
          "https://storage.googleapis.com/mediapipe-models/" +
          n +
          "/" +
          n +
          "/float16/1/" +
          n +
          ".task",
        delegate: "CPU",
      },
      runningMode: "VIDEO",
      ...opts,
    });
  const face = await model(F, "face_landmarker", { numFaces: 1 });
  try {
    return {
      face,
      hand: await model(H, "hand_landmarker", { numHands: 2 }),
      F,
      H,
    };
  } catch (e) {
    face.close();
    throw e;
  }
}
export async function start(id) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: "user" },
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
    audio: false,
  });
  if (id !== run) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }
  faceStream = stream;
  const v = $("faceVideo"),
    c = $("faceCanvas"),
    ctx = c.getContext("2d");
  c.width = 640;
  v.srcObject = stream;
  await v.play();
  if (id !== run) return;
  loading ??= load().catch((e) => {
    loading = null;
    throw e;
  });
  const { face, hand, F, H } = await loading;
  if (id !== run) return;
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  const width = c.width,
    height = c.height;
  function paint(points, edges, color, r) {
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = r;
    ctx.beginPath();
    for (const { start, end } of edges) {
      const a = points[start],
        b = points[end];
      ctx.moveTo(a.x * width, a.y * height);
      ctx.lineTo(b.x * width, b.y * height);
    }
    ctx.stroke();
    ctx.beginPath();
    for (const p of points) {
      ctx.moveTo(p.x * width + r, p.y * height);
      ctx.arc(p.x * width, p.y * height, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  const edges = [
    ...F.FACE_LANDMARKS_FACE_OVAL,
    ...F.FACE_LANDMARKS_LIPS,
    ...F.FACE_LANDMARKS_LEFT_EYE,
    ...F.FACE_LANDMARKS_RIGHT_EYE,
  ];
  const start = performance.now(),
    grams = totals(
      meal.items,
      meal.items.map(() => 1),
    ).estimated_grams;
  if (!grams)
    $("basis").textContent = T(
      "ไม่ทราบน้ำหนัก ปรับเอง|重量不明・手動調整|Weight unknown. Adjust manually.",
    );
  let last = -1,
    then = 0,
    hands = [],
    ht = 0;
  function tick(t) {
    if (id !== run) return;
    try {
      if (v.readyState >= 2 && v.currentTime !== last && t - then >= 65) {
        then = t;
        last = v.currentTime;
        if (t - ht > 125) {
          hands = hand.detectForVideo(v, t).landmarks;
          ht = t;
        }
        const p = face.detectForVideo(v, t).faceLandmarks[0];
        ctx.clearRect(0, 0, width, height);
        hands.forEach((h) => paint(h, H.HAND_CONNECTIONS, "#70ffe4", 2.5));
        $("faceStatus").textContent =
          (p
            ? T("พบใบหน้า|顔を検出|Face tracked")
            : T("กำลังค้นหาใบหน้า|顔を探しています|Looking for face")) +
          T(" · มือ | · 手 | · Hands ") +
          hands.length;
        if (p) {
          paint(p, edges, "#64dcffb0", 1.2);
          const dist = (a, b) =>
            Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
          const w = Math.max(1, dist(p[61], p[291])),
            near = hands.some((h) =>
              [4, 8, 12, 16, 20].some((i) => dist(h[i], p[13]) < 1.35 * w),
            );
          const before = rhythm.bites;
          rhythm.sample(
            t,
            near,
            dist(p[13], p[14]) / w,
            dist(p[1], p[152]) / Math.max(1, dist(p[33], p[263])),
          );
          $("bites").textContent = rhythm.bites;
          $("chews").textContent = rhythm.chews;
          if (before !== rhythm.bites && !manual && grams) {
            meal.f.fill(Math.min(1, (rhythm.bites * 15) / grams));
            update();
          }
        }
        const sec = Math.floor((t - start) / 1000);
        $("elapsed").textContent =
          Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
      }
      raf = requestAnimationFrame(tick);
    } catch {
      shut();
      $("basis").textContent = T(
        "ติดตามหยุดแล้ว ปรับเอง|追跡停止・手動調整|Tracking stopped. Adjust manually.",
      );
    }
  }
  raf = requestAnimationFrame(tick);
}
