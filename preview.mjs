import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const host = "127.0.0.1:8173";
createServer(async (req, res) => {
  const reply = (s, data = "", type = "text/plain") => {
    res.writeHead(s, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
    });
    res.end(data);
  };
  if (req.headers.host !== host) return reply(403);
  try {
    if (
      req.method === "POST" &&
      req.url === "/analyze" &&
      req.headers.origin === "http://" + host &&
      req.headers.authorization?.startsWith("Bearer ")
    ) {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1500000) return reply(413);
      }
      const { image } = JSON.parse(body);
      if (typeof image !== "string" || !image.startsWith("/9j/"))
        return reply(400);
      const r = await fetch(
        "https://bodivai-vision.nuchiiz-pk.workers.dev/analyze",
        {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: req.headers.authorization,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ image }),
          signal: AbortSignal.timeout(29000),
        },
      );
      return reply(r.status, r.ok ? await r.text() : "{}", "application/json");
    }
    const file = req.url === "/" ? "index.html" : req.url.slice(1);
    if (
      req.method !== "GET" ||
      ![
        "index.html",
        "style.css",
        "app.js",
        "meal.js",
        "scanner.js",
        "coach.js",
      ].includes(file)
    )
      return reply(404);
    reply(
      200,
      await readFile(new URL(file, import.meta.url)),
      file.endsWith("js")
        ? "text/javascript"
        : file.endsWith("css")
          ? "text/css"
          : "text/html; charset=utf-8",
    );
  } catch {
    reply(502, "{}");
  }
}).listen(8173, "127.0.0.1");
