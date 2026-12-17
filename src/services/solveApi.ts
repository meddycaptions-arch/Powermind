import type { SpeedMode, SourceLink } from "../types/quiz";

export interface SolveParams {
  imageBase64?: string;
  mimeType?: string;
  text?: string;
  mode: SpeedMode;
  webSearch: boolean;
  signal?: AbortSignal;
  onDelta: (fullText: string, firstTokenMs: number | null) => void;
}

export interface SolveResult {
  fullText: string;
  sources: SourceLink[];
  totalMs: number;
  firstTokenMs: number | null;
}

export async function streamSolveQuiz({
  imageBase64,
  mimeType,
  text,
  mode,
  webSearch,
  signal,
  onDelta,
}: SolveParams): Promise<SolveResult> {
  const startedAt = performance.now();
  let firstTokenMs: number | null = null;

  const response = await fetch("/api/solve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageBase64,
      mimeType,
      text,
      mode,
      webSearch,
    }),
    signal,
  });

  if (!response.ok) {
    let errorMessage = `Request failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) errorMessage = data.error;
    } catch {
      // keep fallback message
    }
    throw new Error(errorMessage);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Streaming response is unavailable.");
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let sources: SourceLink[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";

    for (const part of parts) {
      const lines = part.split("\n");
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr) continue;

        let event: {
          type: string;
          text?: string;
          message?: string;
          sources?: SourceLink[];
        };
        try {
          event = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (event.type === "delta" && event.text) {
          if (firstTokenMs === null) {
            firstTokenMs = Math.round(performance.now() - startedAt);
          }
          fullText += event.text;
          onDelta(fullText, firstTokenMs);
        } else if (event.type === "done") {
          sources = Array.isArray(event.sources) ? event.sources : [];
        } else if (event.type === "error") {
          throw new Error(event.message || "Quiz solver error.");
        }
      }
    }
  }

  return {
    fullText,
    sources,
    totalMs: Math.round(performance.now() - startedAt),
    firstTokenMs,
  };
}
