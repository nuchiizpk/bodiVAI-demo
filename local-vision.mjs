import { createServer } from "node:http";
import * as tf from "@tensorflow/tfjs";
import face from "@tensorflow-models/blazeface";
import jpeg from "jpeg-js";
import { createWorker, PSM } from "tesseract.js";
import eng from "@tesseract.js-data/eng";
import { readFile, writeFile } from "node:fs/promises";
const origin = "http://127.0.0.1:8173";
async function asset(name) {
  const file = new URL("./node_modules/" + name, import.meta.url);
  try {
    return await readFile(file);
  } catch {
    const r = await fetch(
      "https://tfhub.dev/tensorflow/tfjs-model/blazeface/1/default/1/" +
        name +
        "?tfjs-format=file",
    );
    if (!r.ok) throw Error("Model download failed");
    const data = Buffer.from(await r.arrayBuffer());
    await writeFile(file, data);
    return data;
  }
}
const meta = JSON.parse(await asset("model.json"));
const bytes = await asset("group1-shard1of1.bin");
const detector = await face.load({
  scoreThreshold: 0.55,
  modelUrl: tf.io.fromMemory({
    modelTopology: meta.modelTopology,
    weightSpecs: meta.weightsManifest[0].weights,
    weightData: Uint8Array.from(bytes).buffer,
  }),
});
const worker = await createWorker("eng", 1, {
  langPath: eng.langPath,
  cacheMethod: "none",
});
await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
async function inspect(body) {
  const data = Buffer.from(body, "base64");
  const img = jpeg.decode(data, {
    useTArray: true,
    maxResolutionInMP: 2,
    maxMemoryUsageInMB: 64,
  });
  const input = tf.browser.fromPixels(img);
  try {
    const faces = await detector.estimateFaces(input, false);
    if (faces.length) return { faces: faces.length, words: [] };
    const {
      data: { text },
    } = await worker.recognize(data);
    return {
      faces: 0,
      words: text
        .split("\n")
        .map((x) => x.trim())
        .filter((x) => x.length >= 3),
    };
  } finally {
    input.dispose();
  }
}
let busy = false;
createServer(async (req, res) => {
  if (
    req.headers.host !== "127.0.0.1:8175" ||
    req.headers.origin !== origin ||
    req.method !== "POST" ||
    req.url !== "/inspect"
  ) {
    res.writeHead(403);
    res.end();
    return;
  }
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  if (busy) {
    res.end("{}");
    return;
  }
  busy = true;
  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1500000) {
        res.end("{}");
        return;
      }
    }
    if (!body.startsWith("/9j/")) {
      res.end("{}");
      return;
    }
    res.end(JSON.stringify(await inspect(body)));
  } catch (e) {
    console.warn(e.name);
    res.end("{}");
  } finally {
    busy = false;
  }
}).listen(8175, "127.0.0.1", () => console.log("ready"));
