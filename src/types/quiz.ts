export type InputSource = "paste" | "screen" | "camera" | "voice" | "text";

export type SpeedMode = "rapid" | "turbo" | "verify";

export type ConfidenceLevel = "High" | "Medium" | "Low";

export interface SourceLink {
  url: string;
  title?: string;
}

export interface ParsedAnswer {
  letter: string;
  answerText: string;
  confidence: ConfidenceLevel;
  question: string;
  options: string[];
  reason: string;
  rawText: string;
}

export interface SolveHistoryItem {
  id: string;
  timestamp: number;
  source: InputSource;
  latencyMs: number;
  parsed: ParsedAnswer;
  sources: SourceLink[];
  previewUrl?: string;
}
