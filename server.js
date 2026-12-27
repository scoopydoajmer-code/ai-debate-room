
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");

const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function send(res, status, data, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store"
  });

  res.end(
    type.startsWith("application/json")
      ? JSON.stringify(data)
      : data
  );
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

// Groq AI (ChatGPT replacement)
async function groqReply(prompt) {
  if (!process.env.GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY missing. Add it in Render.");
  }

  const r = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          {
            role: "user",
            content: prompt
          }
        ],
        temperature: 0.7,
        max_tokens: 1500
      })
    }
  );

  const data = await r.json();

  if (!r.ok) {
    throw new Error(
      data.error?.message || `Groq API error ${r.status}`
    );
  }

  const answer = data.choices?.[0]?.message?.content;

  if (!answer) {
    throw new Error("Groq response empty");
  }

  return answer;
}

// Gemini AI
async function geminiReply(prompt) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY missing. Add it in Render.");
  }

  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;

  const r = await fetch(url, {
    method: "POST",
    headers: {
      "x-goog-api-key": process.env.GEMINI_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt }
          ]
        }
      ]
    })
  });

  const data = await r.json();

  if (!r.ok) {
    throw new Error(
      data.error?.message || `Gemini API error ${r.status}`
    );
  }

  const answer = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("\n");

  if (!answer) {
    throw new Error("Gemini response empty");
  }

  return answer;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");

  // API status
  if (req.method === "GET" && url.pathname === "/api/status") {
    return send(res, 200, {
      openaiConfigured: !!process.env.GROQ_API_KEY,
      groqConfigured: !!process.env.GROQ_API_KEY,
      geminiConfigured: !!process.env.GEMINI_API_KEY,
      groqModel: GROQ_MODEL,
      geminiModel: GEMINI_MODEL
    });
  }

  // Start debate
  if (req.method === "POST" && url.pathname === "/api/debate") {
    try {
      const {
        topic,
        rounds = 4,
        first = "chatgpt"
      } = await readBody(req);

      if (typeof topic !== "string" || !topic.trim()) {
        return send(res, 400, {
          error: "Debate topic likho."
        });
      }

      const total = Math.max(
        2,
        Math.min(10, Number(rounds) || 4)
      );

      const turns = [];
      let previous = "";

      for (let i = 0; i < total; i++) {
        const speaker =
          (first === "gemini" ? i % 2 === 0 : i % 2 === 1)
            ? "gemini"
            : "chatgpt";

        const opponent =
          speaker === "gemini" ? "Groq AI" : "Gemini";

        const prompt = i === 0
          ? `You are an AI participating in a direct debate.
Topic: ${topic.trim()}

Give your opening position, clear reasoning and examples.
Be accurate, logical and concise.`
          : `You are an AI participating in a direct debate.
Topic: ${topic.trim()}

Your opponent ${opponent} just said:

${previous}

Respond directly to their arguments.
Identify mistakes, challenge weak points with reasons,
and advance the debate with new arguments.
Be accurate, logical and concise.`;

        const answer =
          speaker === "gemini"
            ? await geminiReply(prompt)
            : await groqReply(prompt);

        turns.push({
          speaker,
          text: answer,
          round: i + 1
        });

        previous = answer;
      }

      return send(res, 200, { turns });

    } catch (e) {
      return send(res, 500, {
        error: e.message || "Unexpected error"
      });
    }
  }

  // Website files
  if (req.method === "GET") {
    const requested =
      url.pathname === "/"
        ? "index.html"
        : decodeURIComponent(url.pathname.slice(1));

    const full = path.resolve(PUBLIC_DIR, requested);

    if (
      full !== PUBLIC_DIR &&
      !full.startsWith(PUBLIC_DIR + path.sep)
    ) {
      return send(res, 403, "Forbidden", "text/plain");
    }

    try {
      const ext = path.extname(full);

      const types = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8"
      };

      const content = fs.readFileSync(full);

      return send(
        res,
        200,
        content,
        types[ext] || "application/octet-stream"
      );

    } catch {
      return send(res, 404, "Not found", "text/plain");
    }
  }

  return send(res, 404, {
    error: "Not found"
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`AI Debate Room running on port ${PORT}`);
});
