import type { ConfidenceLevel, ParsedAnswer } from "../types/quiz";

export function parseStreamingAnswer(rawText: string): ParsedAnswer {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let letter = "";
  let answerText = "";
  let confidence: ConfidenceLevel = "High";
  let question = "";
  let options: string[] = [];
  let reason = "";

  for (const line of lines) {
    if (/^ANSWER:/i.test(line)) {
      const value = line.replace(/^ANSWER:\s*/i, "").trim();
      const pipeIdx = value.indexOf("|");
      if (pipeIdx !== -1) {
        letter = value.slice(0, pipeIdx).trim();
        answerText = value.slice(pipeIdx + 1).trim();
      } else {
        answerText = value;
      }
    } else if (/^CONFIDENCE:/i.test(line)) {
      const val = line.replace(/^CONFIDENCE:\s*/i, "").trim().toLowerCase();
      if (val.includes("low")) confidence = "Low";
      else if (val.includes("med")) confidence = "Medium";
      else confidence = "High";
    } else if (/^QUESTION:/i.test(line)) {
      question = line.replace(/^QUESTION:\s*/i, "").trim();
    } else if (/^OPTIONS:/i.test(line)) {
      const val = line.replace(/^OPTIONS:\s*/i, "").trim();
      if (val.toLowerCase() !== "none" && val.length > 0) {
        options = val
          .split("|")
          .map((opt) => opt.trim())
          .filter(Boolean);
      }
    } else if (/^REASON:/i.test(line)) {
      reason = line.replace(/^REASON:\s*/i, "").trim();
    }
  }

  return {
    letter,
    answerText,
    confidence,
    question,
    options,
    reason,
    rawText,
  };
}
