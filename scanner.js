const $ = (id) => document.getElementById(id),
  endpoint =
    location.hostname === "127.0.0.1"
      ? "/analyze"
      : "https://bodivai-vision.nuchiiz-pk.workers.dev/analyze";
let guideObserver,
  centered = false,
  inspecting = false;
let stream,
  model,
  reader,
  session = 0,
  active = false,
  token = "",
  calls = 0,
  busy = false,
  local = [],
  ai = [],
  lastSig = null,
  lastRequest = 0,
  force = true,
  barcode = "",
  product = null,
  debug = {},
  aiSig = null,
  sceneChanged = false;
try {
  token = sessionStorage.getItem("bodiTestToken") || "";
} catch {}
function authState() {
  $("setup").open = !token;
  $("authstate").textContent = token
    ? T("เก็บในแท็บนี้|タブ内に保存済み|Saved in this tab")
    : T("เก็บรหัสในแท็บนี้เท่านั้น|このタブのみ保存|Stored only in this tab");
}
let tracks = [],
  nextRequest = 0,
  failures = 0,
  blocked = false,
  barcodeBusy = false;
const LIMIT = 8,
  frame = document.createElement("canvas"),
  tiny = document.createElement("canvas");
tiny.width = 24;
tiny.height = 18;
function log(k, v) {
  debug[k] = v;
  $("debug").textContent =
    Object.entries(debug)
      .map(([a, b]) => a + ": " + b)
      .join("\n") +
    "\nGemini requests: " +
    calls +
    "/" +
    LIMIT;
}
function msg(s) {
  $("message").textContent = s;
}
function status(s) {
  $("status").textContent = s;
}
function capture(max = 768) {
  const v = $("video");
  if (!v.videoWidth) return null;
  const r = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
  frame.width = Math.round(v.videoWidth * r);
  frame.height = Math.round(v.videoHeight * r);
  frame.getContext("2d").drawImage(v, 0, 0, frame.width, frame.height);
  return frame;
}
function signature() {
  tiny.getContext("2d").drawImage($("video"), 0, 0, 24, 18);
  return tiny.getContext("2d").getImageData(0, 0, 24, 18).data;
}
function diff(a, b) {
  if (!a || !b) return 255;
  let s = 0;
  for (let i = 0; i < a.length; i += 4)
    s +=
      (Math.abs(a[i] - b[i]) +
        Math.abs(a[i + 1] - b[i + 1]) +
        Math.abs(a[i + 2] - b[i + 2])) /
      3;
  return s / (a.length / 4);
}
// Lightweight appearance tracking, independent of cloud inference.
const tracker = document.createElement("canvas");
tracker.width = 160;
tracker.height = 120;
const tc = tracker.getContext("2d", { willReadFrequently: true });
function pixels() {
  tc.drawImage($("video"), 0, 0, 160, 120);
  return tc.getImageData(0, 0, 160, 120).data;
}
function patch(p, b) {
  const out = [];
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 8; i++) {
      const x = Math.max(
          0,
          Math.min(159, Math.round(b[0] + ((i + 0.5) * b[2]) / 8)),
        ),
        y = Math.max(
          0,
          Math.min(119, Math.round(b[1] + ((j + 0.5) * b[3]) / 8)),
        ),
        k = (y * 160 + x) * 4;
      out.push(p[k], p[k + 1], p[k + 2]);
    }
  return out;
}
function scoreAt(ref, p, b, limit) {
  let total = 0,
    k = 0;
  for (let j = 0; j < 8; j++) {
    const row = Math.min(119, Math.round(b[1] + ((j + 0.5) * b[3]) / 8)) * 160;
    for (let i = 0; i < 8; i++) {
      let ix =
        (row + Math.min(159, Math.round(b[0] + ((i + 0.5) * b[2]) / 8))) * 4;
      for (let ch = 0; ch < 3; ch++) total += Math.abs(ref[k++] - p[ix++]);
    }
    if (total >= limit * 192) return Infinity;
  }
  return total / 192;
}
function distance(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return d / a.length;
}
function follow(t, p, wide = false) {
  let best = null,
    score = Infinity;
  const [x, y, w, h] = t.b;
  const r = wide ? 32 : 8,
    step = wide ? 4 : 2;
  for (const scale of [1, 0.92, 1.08]) {
    const W = w * scale,
      H = h * scale;
    for (let dy = -r; dy <= r; dy += step)
      for (let dx = -r; dx <= r; dx += step) {
        const X = x + dx + (w - W) / 2,
          Y = y + dy + (h - H) / 2;
        if (X < 0 || Y < 0 || X + W > 160 || Y + H > 120) continue;
        const b = [X, Y, W, H],
          d =
            scoreAt(t.ref, p, b, score) +
            0.06 * (Math.abs(dx) + Math.abs(dy)) +
            Math.abs(1 - scale) * 8;
        if (d < score) {
          score = d;
          best = b;
        }
      }
  }
  if (best && score < 30) {
    t.b = best;
    t.misses = 0;
    return true;
  }
  t.misses++;
  return false;
}
function draw() {
  const v = $("video"),
    c = $("overlay");
  if (!v.videoWidth) return;
  if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
    c.width = v.videoWidth;
    c.height = v.videoHeight;
  }
  const ctx = c.getContext("2d"),
    w = c.width,
    h = c.height;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = Math.max(3, w / 250);
  ctx.font = `${Math.max(20, w / 30)}px sans-serif`;
  for (const t of tracks) {
    if (t.misses) continue;
    const [x, y, bw, bh] = t.b.map((n, i) => n * (i % 2 ? h / 120 : w / 160));
    const text =
      foodName(t.item) +
      (valid(t.item.estimated_kcal)
        ? " ~" + Math.round(t.item.estimated_kcal) + " kcal"
        : "");
    ctx.strokeStyle = "#65d9ff";
    ctx.strokeRect(x, y, bw, bh);
    const th = Math.max(30, w / 25),
      tw = Math.min(w, ctx.measureText(text).width + 16),
      xx = Math.max(0, Math.min(x, w - tw)),
      yy = Math.max(0, y - th);
    ctx.fillStyle = "#10232dee";
    ctx.fillRect(xx, yy, tw, th);
    ctx.fillStyle = "#65d9ff";
    ctx.fillText(text, xx + 8, yy + th * 0.75, tw - 16);
  }
}
function stop() {
  guideObserver?.disconnect();
  $("video").onresize = null;
  cameraUI(false);
  $("guide").hidden = true;
  $("labelRead").textContent = "";
  pending?.abort();
  $("eatStart").hidden = true;
  active = false;
  session++;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  $("video").srcObject = null;
  tracks = [];
  ai = [];
  $("overlay")
    .getContext("2d")
    .clearRect(0, 0, $("overlay").width, $("overlay").height);
  status("CAMERA OFF");
  log("Camera", "off");
}
async function start() {
  if (calls >= LIMIT) {
    status("8 / 8 · LIMIT");
    return;
  }
  const entered = $("token").value.trim();
  if (entered) {
    token = entered;
    try {
      sessionStorage.setItem("bodiTestToken", token);
    } catch {}
  }
  authState();
  if (!token) {
    $("setup").open = true;
    $("token").focus();
    msg(
      T(
        "กรุณาใส่รหัสทดสอบก่อนเปิดกล้อง|コードを入力してください|Enter your access code",
      ),
    );
    return;
  }
  stop();
  $("token").value = "";
  blocked = false;
  const id = session;
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 960 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    if (id !== session) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    const rear =
      s.getVideoTracks()[0].getSettings?.().facingMode === "environment";
    stream = s;
    $("video").srcObject = s;
    await $("video").play();
    if (id !== session) return;
    cameraUI(true);
    $("setup").open = false;
    centered = !rear;
    const resizeGuide = () => {
      const v = $("video"),
        w = v.clientWidth,
        h = v.clientHeight;
      const scale = Math.min(w / v.videoWidth, h / v.videoHeight);
      $("guide").style.inset =
        (h - v.videoHeight * scale * 0.8) / 2 +
        "px " +
        (w - v.videoWidth * scale * 0.5) / 2 +
        "px";
    };
    resizeGuide();
    $("video").onresize = resizeGuide;
    if (typeof ResizeObserver !== "undefined") {
      guideObserver?.disconnect();
      guideObserver = new ResizeObserver(resizeGuide);
      guideObserver.observe($("video"));
    }

    $("guide").hidden = rear;
    activate(id);
  } catch (e) {
    if (id !== session) return;
    stop();
    msg(e.message);
  }
}
function activate(id) {
  $("again").hidden = false;
  active = true;
  force = true;
  lastSig = null;
  barcode = "";
  product = null;
  $("product").replaceChildren();
  $("results").replaceChildren();
  status("AI LIVE");
  log("Camera", "connected");
  msg(
    T("เล็งอาหาร ระบบจะวิเคราะห์อัตโนมัติ|料理に向けてください|Point at your meal"),
  );
  loop(id);
}
async function analyze(id, sig) {
  if (busy || !token || blocked || calls >= LIMIT) return;
  const f = capture(centered ? 960 : 640);
  if (centered && f) {
    const ctx = f.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, Math.ceil(f.width * 0.25), f.height);
    ctx.fillRect(f.width * 0.75, 0, f.width * 0.25, f.height);
    ctx.fillRect(0, 0, f.width, f.height * 0.1);
    ctx.fillRect(0, f.height * 0.9, f.width, f.height * 0.1);
  }
  if (!f) return;
  const ref = pixels(),
    image = f.toDataURL("image/jpeg", 0.75).split(",")[1];
  if (centered) {
    if (inspecting) return;
    inspecting = true;
    status(T("ตรวจในเครื่อง|端末で確認中|Checking locally"));
    msg(
      T(
        "วางอาหารในกรอบกลาง กำลังตรวจใบหน้าและอ่านฉลาก…|中央に料理を置いてください|Center food. Checking for faces and reading text…",
      ),
    );
    try {
      const data = await checkFrame(f, image);
      if (data.words)
        data.words = data.words.filter(
          (word) => /[a-z]{4}/i.test(word) || /\d+\s*(g|kcal)\b/i.test(word),
        );
      if (id !== session || !active) return;
      if (!Number.isInteger(data.faces) || data.faces < 0) throw Error();
      if (data.faces) {
        status(T("พบใบหน้า|顔を検出|Face detected"));
        msg(
          T(
            "ยังไม่ส่งภาพ ขยับใบหน้าออกจากกรอบกลาง ระบบจะลองอีกครั้งเอง|顔を枠外に移してください|Move your face outside the guide. Retrying automatically.",
          ),
        );
        nextRequest = Date.now() + 850;
        force = true;
        return;
      }
      $("labelRead").textContent = data.words?.length
        ? T("ข้อความจากภาพ · |読み取り · |Text detected · ") +
          data.words.slice(0, 6).join(" · ")
        : "";
    } catch {
      if (id !== session) return;
      blocked = true;
      status(T("หยุดส่งภาพ|送信停止|Upload paused"));
      msg(
        T(
          "ตรวจใบหน้าในเครื่องไม่ได้ จึงยังไม่ส่งภาพ ลองอีกครั้งหรือใช้กล้องหลัง|顔検出が利用できません。背面カメラを使用してください|Local check unavailable. Retry or use a rear camera.",
        ),
      );
      failures = 3;
      return;
    } finally {
      inspecting = false;
    }
  }
  busy = true;
  calls++;
  lastSig = sig;
  force = false;
  status("GEMINI ANALYZING");
  log("Gemini", "requesting");
  msg(
    T("ส่งภาพอาหารแล้ว กำลังรอ Gemini…|Gemini の応答待ち…|Waiting for Gemini…") +
      " " +
      calls +
      "/" +
      LIMIT,
  );
  try {
    const controller = (pending = new AbortController()),
      timer = setTimeout(() => controller.abort(), 30000);
    let r;
    try {
      r = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ image }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    const d = await r.json().catch(() => ({}));
    if (id !== session) return;
    if (!r.ok || !d.success) {
      const e = Error("API error" + " (" + r.status + ")");
      e.code = r.status;
      throw e;
    }
    failures = 0;
    nextRequest = Date.now() + 2500;
    const current = pixels();
    const items = Array.isArray(d.result?.items) ? d.result.items : [];
    const found = [];
    for (const item of items) {
      if (!item) continue;
      const b = item.box_2d;
      if (!Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite))
        continue;
      const [y, x, Y, X] = b.map((n) => Math.max(0, Math.min(1000, n)) / 1000);
      const rect = [x * 160, y * 120, (X - x) * 160, (Y - y) * 120];
      if (rect[2] < 5 || rect[3] < 5) continue;
      const t = { item, b: rect, ref: patch(ref, rect), misses: 0 };
      if (follow(t, current, true)) found.push(t);
    }
    tracks = found;
    ai = items.filter(
      (a) =>
        a && (a.name_th || a.name_en || a.name_ja || valid(a.estimated_kcal)),
    );
    render();
    draw();
    log("Gemini", d.processing_ms + " ms");
    $("authstate").textContent = "AI Connected";
    msg(
      ai.length
        ? ai.length + T(" รายการ · ค่าประมาณ| 品・推定値| items · estimates")
        : T(
            "ยังไม่พบอาหารที่ยืนยันตำแหน่งได้|料理を確認できません|No confirmed food yet",
          ),
    );
    if (!ai.length) {
      nextRequest = Date.now() + 3000;
      force = calls < 2;
    }
    if (ai.length && !tracks.length)
      msg(
        T(
          "ผลจากภาพล่าสุด · ยังจับตำแหน่งไม่ได้|直前の画像・追跡なし|Last scan · position unavailable",
        ),
      );
  } catch (e) {
    if (id === session) {
      failures++;
      log("Gemini", e.message);
      if (e.code === 401 || e.code === 429) {
        blocked = true;
        if (e.code === 401) {
          token = "";
          try {
            sessionStorage.removeItem("bodiTestToken");
          } catch {}
          authState();
        }
        msg(
          e.code === 401
            ? T("รหัสทดสอบไม่ถูกต้อง|コードが無効です|Invalid code")
            : T("ถึงขีดจำกัด API กรุณาหยุดทดสอบก่อน|利用上限です|API limit reached"),
        );
      } else if (
        e.code === 503 ||
        e.code === 502 ||
        e.code === 500 ||
        e.name === "AbortError" ||
        e instanceof TypeError
      ) {
        nextRequest = Date.now() + Math.min(30000, 5000 * 2 ** (failures - 1));
        force = failures < 3;
        blocked = failures >= 3;
        msg(
          blocked
            ? T(
                "AI ไม่พร้อมหลายครั้ง กดวิเคราะห์ใหม่เพื่อลองอีกครั้ง|再解析してください|AI unavailable. Tap Retry",
              )
            : T("AI ไม่พร้อมชั่วคราว จะลองใหม่หลังพัก|再試行中|Retrying shortly"),
        );
      } else {
        blocked = true;
        msg("AI: " + e.message);
      }
    }
  } finally {
    busy = false;
    if (id === session)
      status(
        blocked ? "AI PAUSED" : tracks.length ? "LIVE TRACKING" : "AI LIVE",
      );
    log("Requests", calls + "/" + LIMIT);
  }
}
function valid(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}
let pending;
function cameraUI(on) {
  $("idle").hidden = on;
  $("start").hidden = on;
  $("again").hidden = $("stop").hidden = !on;
  if (!on) {
    $("results").replaceChildren();
  }
}
async function loop(id) {
  let prev,
    stable = 0,
    waitingSince = performance.now();
  while (active && id === session) {
    try {
      if ($("video").readyState >= 2) {
        const sig = signature(),
          p = pixels();
        if (
          force &&
          !busy &&
          !inspecting &&
          !blocked &&
          performance.now() - waitingSince > 1600 &&
          Date.now() >= nextRequest
        ) {
          msg(
            T(
              "ถืออาหารให้นิ่งสักครู่เพื่อเริ่มวิเคราะห์|料理を動かさずにお待ちください|Hold the food steady for a moment",
            ),
          );
          waitingSince = performance.now();
        }
        stable = diff(prev, sig) < 12 ? stable + 1 : 0;
        prev = sig;
        for (const t of tracks) follow(t, p);
        const kept = tracks.filter((t) => t.misses < 6);
        if (kept.length !== tracks.length) {
          tracks = kept;
          // Keep the last analysis visible while reacquiring the object.
          force = true;
        }
        draw();
        if (
          !busy &&
          !inspecting &&
          !blocked &&
          Date.now() >= nextRequest &&
          stable >= 2 &&
          (force || diff(lastSig, sig) > (tracks.length ? 26 : 11))
        ) {
          if (calls < LIMIT) analyze(id, sig);
          else status("8 / 8 · LIMIT");
        }
      }
    } catch {
      status("CAMERA ERROR");
    }
    await new Promise((r) => setTimeout(r, 75));
  }
}
let faceCheck;
async function checkFrame(canvas, image) {
  if (location.hostname === "127.0.0.1") {
    const r = await fetch("http://127.0.0.1:8175/inspect", {
      method: "POST",
      body: image,
      signal: AbortSignal.timeout(10000),
    });
    return r.json();
  }
  const base = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
  if (!faceCheck) {
    const { FaceDetector, FilesetResolver } = await import(
      base + "/vision_bundle.mjs"
    );
    faceCheck = await FaceDetector.createFromOptions(
      await FilesetResolver.forVisionTasks(base + "/wasm"),
      {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
        },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.5,
      },
    );
  }
  return { faces: faceCheck.detect(canvas).detections.length };
}
