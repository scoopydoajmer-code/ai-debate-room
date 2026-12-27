
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");

function send(res, status, data, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store"
  });
  res.end(type.startsWith("application/json") ? JSON.stringify(data) : data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1000000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

async function openaiReply(prompt) {
  if (!process.env.OPENAI_API_KEY) throw new Error("OpenAI API key missing");

  const r = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input: prompt
    })
  });

  const data = await r.json();
  if (!r.ok) throw new Error(data.error?.message || `OpenAI error ${r.status}`);

  const answer =
    data.output?.flatMap(x => x.content || [])
      .filter(x => x.type === "output_text")
      .map(x => x.text).join("\n") || data.output_text;

  if (!answer) throw new Error("OpenAI response empty");
  return answer;
}

async function geminiReply(prompt) {
  if (!process.env.GEMINI_API_KEY) throw new Error("Gemini API key missing");

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const r = await fetch(url, {
    method: "POST",
    headers: {
      "x-goog-api-key": process.env.GEMINI_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }]
    })
  });

  const data = await r.json();
  if (!r.ok) throw new Error(data.error?.message || `Gemini error ${r.status}`);

  const answer = data.candidates?.[0]?.content?.parts
    ?.map(p => p.text || "").join("\n");

  if (!answer) throw new Error("Gemini response empty");
  return answer;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (req.method === "GET" && url.pathname === "/api/status") {
    return send(res, 200, {
      openaiConfigured: !!process.env.OPENAI_API_KEY,
      geminiConfigured: !!process.env.GEMINI_API_KEY
    });
  }

  if (req.method === "POST" && url.pathname === "/api/debate") {
    try {
      const { topic, rounds = 4, first = "chatgpt" } = await readBody(req);

      if (typeof topic !== "string" || !topic.trim()) {
        return send(res, 400, { error: "Debate topic likho." });
      }

      const total = Math.max(2, Math.min(10, Number(rounds) || 4));
      const turns = [];
      let previous = "";

      for (let i = 0; i < total; i++) {
        const speaker = (first === "gemini" ? i % 2 === 0 : i % 2 === 1)
          ? "gemini" : "chatgpt";

        const opponent = speaker === "gemini" ? "ChatGPT" : "Gemini";

        const prompt = i === 0
          ? `You are ${speaker === "gemini" ? "Gemini" : "ChatGPT"} in a direct AI debate. Topic: ${topic.trim()}. Give your opening position and reasoning. Be concise.`
          : `You are ${speaker === "gemini" ? "Gemini" : "ChatGPT"}. Topic: ${topic.trim()}. Your opponent ${opponent} said:\n${previous}\nRespond directly, challenge errors with reasons, and advance the debate. Be concise.`;

        const answer = speaker === "gemini"
          ? await geminiReply(prompt)
          : await openaiReply(prompt);

        turns.push({ speaker, text: answer, round: i + 1 });
        previous = answer;
      }

      return send(res, 200, { turns });
    } catch (e) {
      return send(res, 500, { error: e.message || "Unexpected error" });
    }
  }

  if (req.method === "GET") {
    const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const full = path.resolve(PUBLIC_DIR, requested);

    if (!full.startsWith(PUBLIC_DIR + path.sep)) {
      return send(res, 403, "Forbidden", "text/plain");
    }

    try {
      const ext = path.extname(full);
      const types = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8"
      };

      return send(res, 200, fs.readFileSync(full), types[ext] || "application/octet-stream");
    } catch {
      return send(res, 404, "Not found", "text/plain");
    }
  }

  return send(res, 404, { error: "Not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`AI Debate Room running on port ${PORT}`);
});
