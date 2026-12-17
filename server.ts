import "dotenv/config";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, LiveServerMessage, Modality } from "@google/genai";
import { WebSocketServer } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const getLiveVoiceInstruction = (flashMode: boolean) => `You are PawaLens Live, an ultra-fast verbal and visual quiz assistant.
The user is pointing a camera at a quiz screen. IGNORE all outer navigation, branding, app frames, and buttons. Focus ONLY on the central cropped quiz question text and choice options (such as A, B, C, D).
${
  flashMode
    ? 'Give the exact direct answer instantly with ZERO explanation or extra words (for multiple choice: just the letter and answer like "C, Nile River" or just "C").'
    : 'Give the exact direct answer in one concise sentence with no fluff.'
}
Never add greetings, filler words, or explanations.`;

const RAPID_CHOICE_INSTRUCTION = `You are an ultra-fast multiple-choice quiz reader.
Read the quiz question and answer choices from the cropped screen frame. Match the correct answer strictly from the provided choices (A, B, C, D).
Output ONLY ONE DIRECT line in this exact plain-text format with ZERO explanation:
ANSWER: <Letter A, B, C, or D> | <Exact concise option text>

If no readable quiz question is visible, reply ONLY:
ANSWER: NONE | No question detected`;

const QUIZ_SYSTEM_INSTRUCTION = `You are an ultra-fast quiz reading and trivia solving engine.
Your job is to read a quiz question (from an image screenshot, camera frame, or text) and output the exact correct answer immediately.

Output MUST strictly follow this exact 5-line plain-text template with NO markdown bolding, NO code blocks, and NO intro text before line 1:
ANSWER: <Option Letter/Number like A, B, C, D, or "-" if open-ended> | <Exact concise answer text>
CONFIDENCE: <High | Medium | Low>
QUESTION: <Clean 1-line transcription of the question>
OPTIONS: <All visible choices separated by " | ", or "None" if none visible>
REASON: <1 short crisp sentence verifying the answer>

Rules:
- Put the exact answer on Line 1 immediately so the reader sees it first.
- Match the letter/number label (A, B, C, D, or 1, 2, 3, 4) to what is shown in the image or text. If options have no letters shown, assign A, B, C, D in top-to-bottom / left-to-right order.
- If multiple questions appear, solve the primary active/focused question.
- If no quiz question is readable in the input, output:
ANSWER: NONE | No question detected
CONFIDENCE: Low
QUESTION: Could not detect a readable quiz question
OPTIONS: None
REASON: Try a clearer crop, closer camera focus, or paste the question text.`;

interface SolveRequestBody {
  imageBase64?: string;
  mimeType?: string;
  text?: string;
  mode?: "rapid" | "turbo" | "verify";
  webSearch?: boolean;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "8mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/solve", async (req, res) => {
    const body = req.body as SolveRequestBody;
    const rawImage = typeof body?.imageBase64 === "string" ? body.imageBase64.trim() : "";
    const mimeType = typeof body?.mimeType === "string" && body.mimeType.startsWith("image/")
      ? body.mimeType
      : "image/jpeg";
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const mode = body?.mode === "verify" ? "verify" : body?.mode === "turbo" ? "turbo" : "rapid";
    const webSearch = Boolean(body?.webSearch);

    if (!rawImage && !text) {
      res.status(400).json({ error: "Provide a screenshot, camera frame, or question text." });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
      });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const contentBlocks: Array<
        | { type: "image"; mime_type: string; data: string }
        | { type: "text"; text: string }
      > = [];

      if (rawImage) {
        const cleanBase64 = rawImage.includes(",") ? rawImage.split(",")[1] : rawImage;
        contentBlocks.push({
          type: "image",
          mime_type: mimeType,
          data: cleanBase64,
        });
      }

      contentBlocks.push({
        type: "text",
        text: text
          ? `Solve immediately:\n${text}`
          : mode === "rapid"
          ? "Give ONLY the single ANSWER line now."
          : "Read the quiz question and options from this image and give the exact answer immediately.",
      });

      const primaryModel = mode === "verify" ? "gemini-4-hydrogen" : "gemini-3.5-flash-lite";
      const fallbackModel = mode === "verify" ? "gemini-3.5-flash-lite" : "gemini-4-hydrogen";
      const systemInstruction = mode === "rapid" ? RAPID_CHOICE_INSTRUCTION : QUIZ_SYSTEM_INSTRUCTION;

      const createStreamWithFallback = async (useModel: "gemini-4-hydrogen" | "gemini-3.5-flash-lite") => {
        const isHydrogen = useModel === "gemini-4-hydrogen";
        return ai.interactions.create({
          model: useModel,
          input: contentBlocks,
          system_instruction: systemInstruction,
          ...(isHydrogen
            ? { generation_config: { thinking_level: mode === "verify" ? "medium" : "low" } }
            : {}),
          ...(webSearch ? { tools: [{ type: "google_search" as const }] } : {}),
          stream: true,
          store: false,
        });
      };

      let stream;
      try {
        stream = await createStreamWithFallback(primaryModel);
      } catch (primaryErr: unknown) {
        const msg = primaryErr instanceof Error ? primaryErr.message : "";
        if (msg.includes("503") || msg.includes("high demand") || msg.includes("UNAVAILABLE")) {
          stream = await createStreamWithFallback(fallbackModel);
        } else {
          throw primaryErr;
        }
      }

      const sources: Array<{ url: string; title?: string }> = [];

      try {
        for await (const event of stream) {
          if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
            sendEvent({ type: "delta", text: event.delta.text });
          } else if (event.event_type === "interaction.completed" && event.interaction?.steps) {
            for (const step of event.interaction.steps) {
              if (step.type === "model_output") {
                for (const block of step.content ?? []) {
                  if (block.type === "text") {
                    for (const ann of block.annotations ?? []) {
                      if (ann.type === "url_citation" && ann.url) {
                        if (!sources.some((s) => s.url === ann.url)) {
                          sources.push({ url: ann.url, title: ann.title });
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      } catch (streamErr: unknown) {
        const msg = streamErr instanceof Error ? streamErr.message : "";
        if (msg.includes("503") || msg.includes("high demand") || msg.includes("UNAVAILABLE")) {
          const fallbackStream = await createStreamWithFallback(fallbackModel);
          for await (const event of fallbackStream) {
            if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
              sendEvent({ type: "delta", text: event.delta.text });
            }
          }
        } else {
          throw streamErr;
        }
      }

      sendEvent({ type: "done", sources });
      res.end();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to analyze quiz question.";
      let friendlyMessage = message;
      if (message.includes("API_KEY_INVALID") || message.includes("PERMISSION_DENIED") || message.includes("403")) {
        friendlyMessage = "Invalid or missing Gemini API key. Check Settings > Secrets.";
      } else if (message.includes("RESOURCE_EXHAUSTED") || message.includes("429")) {
        friendlyMessage = "Rate limit reached. Wait a few seconds or switch off Auto-Watch.";
      }
      sendEvent({ type: "error", message: friendlyMessage });
      res.end();
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*path}", (_req, res) => {
      const indexHtml = path.join(distPath, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build artifacts not found.");
      }
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/api/live-voice" });

  wss.on("connection", async (clientWs, req) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          type: "error",
          message: "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        })
      );
      clientWs.close();
      return;
    }

    let closed = false;
    let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const safeSend = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const urlObj = new URL(req?.url || "", `http://${req?.headers?.host || "localhost"}`);
    const flashMode = urlObj.searchParams.get("flash") === "true";

    const sessionPromise = liveAi.live
      .connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Zephyr" } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: getLiveVoiceInstruction(flashMode),
        },
        callbacks: {
          onopen: () => {
            safeSend({ type: "ready" });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend({ type: "inputTranscript", text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeSend({ type: "outputTranscript", text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend({ type: "audio", data: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              safeSend({ type: "interrupted" });
            }
            if (content?.turnComplete) {
              safeSend({ type: "turnComplete" });
            }
          },
          onerror: (err: unknown) => {
            const msg = err instanceof Error ? err.message : "Live voice connection error.";
            safeSend({ type: "error", message: msg });
          },
          onclose: () => {
            if (!closed) {
              safeSend({ type: "closed" });
            }
          },
        },
      })
      .then((session) => {
        sessionRef = session;
        if (closed) {
          session.close();
        }
        return session;
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : "Could not connect to Live Voice.";
        safeSend({ type: "error", message: msg });
        return null;
      });

    clientWs.on("message", (raw) => {
      let msg: { type?: string; data?: string; mimeType?: string; text?: string };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      sessionPromise.then((session) => {
        if (!session || closed) return;
        if (msg.type === "audio" && typeof msg.data === "string") {
          session.sendRealtimeInput({
            audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.type === "video" && typeof msg.data === "string") {
          const mimeType =
            typeof msg.mimeType === "string" && msg.mimeType.startsWith("image/")
              ? msg.mimeType
              : "image/jpeg";
          session.sendRealtimeInput({
            video: { data: msg.data, mimeType },
          });
        } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
          session.sendRealtimeInput({ text: msg.text.trim() });
        }
      });
    });

    clientWs.on("close", () => {
      closed = true;
      sessionRef?.close();
    });

    clientWs.on("error", () => {
      closed = true;
      sessionRef?.close();
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
