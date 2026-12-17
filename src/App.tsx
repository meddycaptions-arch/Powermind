import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  Globe,
  Layers,
  Mic,
  MicOff,
  Monitor,
  Palette,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import {
  QUIZ_ASPECTS,
  renderSampleQuizBlob,
  SAMPLE_QUIZZES,
  type QuizAspect,
  type SampleQuizItem,
} from "./data/sampleQuizzes";
import { streamSolveQuiz } from "./services/solveApi";
import type {
  InputSource,
  ParsedAnswer,
  SolveHistoryItem,
  SourceLink,
  SpeedMode,
} from "./types/quiz";
import {
  downsampleFloat32,
  float32ToPcm16Base64,
  Pcm24kPlayer,
  speakQuickAnswer,
} from "./utils/audio";
import {
  captureVideoFrame,
  compressImageFile,
  computeFrameDifference,
  sampleVideoFingerprint,
} from "./utils/image";
import { parseStreamingAnswer } from "./utils/parser";

const HISTORY_STORAGE_KEY = "pawalens_history_v1";
const THEME_STORAGE_KEY = "pawalens_theme_v1";
const LADDER_STEPS = [1, 2, 3, 4, 5] as const;

type ThemeId = "slate" | "paper" | "obsidian" | "pine";

const THEMES: Array<{ id: ThemeId; label: string; isDark: boolean; swatch: string }> = [
  { id: "slate", label: "Slate", isDark: false, swatch: "#f8fafc" },
  { id: "paper", label: "Paper", isDark: false, swatch: "#fafaf9" },
  { id: "obsidian", label: "Obsidian", isDark: true, swatch: "#090d16" },
  { id: "pine", label: "Pine", isDark: true, swatch: "#07110e" },
];

function loadSavedTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "slate" || saved === "paper" || saved === "obsidian" || saved === "pine") {
      return saved;
    }
  } catch {
    // ignore storage access errors
  }
  return "slate";
}

function loadSavedHistory(): SolveHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(loadSavedTheme);
  const [source, setSource] = useState<InputSource>("paste");
  const [speedMode, setSpeedMode] = useState<SpeedMode>("rapid");
  const [webSearch, setWebSearch] = useState<boolean>(false);
  const [ladderStep, setLadderStep] = useState<number>(1);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [questionText, setQuestionText] = useState<string>("");
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [firstTokenMs, setFirstTokenMs] = useState<number | null>(null);
  const [finalLatencyMs, setFinalLatencyMs] = useState<number | null>(null);
  const [parsedAnswer, setParsedAnswer] = useState<ParsedAnswer | null>(null);
  const [sources, setSources] = useState<SourceLink[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedAnswer, setCopiedAnswer] = useState<boolean>(false);

  const [screenActive, setScreenActive] = useState<boolean>(false);
  const [autoWatch, setAutoWatch] = useState<boolean>(true);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraAutoRead, setCameraAutoRead] = useState<boolean>(true);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [streamError, setStreamError] = useState<string | null>(null);
  const [speakAnswers, setSpeakAnswers] = useState<boolean>(false);
  const [flashMode, setFlashMode] = useState<boolean>(true);

  const [voiceStatus, setVoiceStatus] = useState<"idle" | "connecting" | "listening" | "error">("idle");
  const [voiceInputText, setVoiceInputText] = useState<string>("");
  const [voiceOutputText, setVoiceOutputText] = useState<string>("");
  const [micLevel, setMicLevel] = useState<number>(0);

  const [history, setHistory] = useState<SolveHistoryItem[]>(loadSavedHistory);
  const [historyFilter, setHistoryFilter] = useState<string>("");
  const [selectedAspect, setSelectedAspect] = useState<"All" | QuizAspect>("All");
  const [sampleCursor, setSampleCursor] = useState<number>(0);
  const [drillRunning, setDrillRunning] = useState<boolean>(false);
  const [drillStats, setDrillStats] = useState<{
    total: number;
    completed: number;
    correct: number;
    avgMs: number;
  } | null>(null);
  const drillCancelRef = useRef<boolean>(false);

  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const historySectionRef = useRef<HTMLElement | null>(null);

  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFingerprintRef = useRef<Uint8Array | null>(null);
  const pendingStableTicksRef = useRef<number>(0);
  const pendingChangeRef = useRef<boolean>(false);
  const lastAutoSolveAtRef = useRef<number>(0);
  const isSolvingRef = useRef<boolean>(false);

  const cameraScratchRef = useRef<HTMLCanvasElement | null>(null);
  const cameraFingerprintRef = useRef<Uint8Array | null>(null);
  const cameraPendingStableRef = useRef<boolean>(false);
  const cameraPendingTicksRef = useRef<number>(0);
  const lastCameraAutoAtRef = useRef<number>(0);

  const speakAnswersRef = useRef<boolean>(false);
  const voiceStatusRef = useRef<"idle" | "connecting" | "listening" | "error">("idle");
  const cameraAutoReadRef = useRef<boolean>(true);
  const voiceTurnBusyRef = useRef<boolean>(false);
  const voiceTurnBusyTimeoutRef = useRef<number | null>(null);
  const voiceWsRef = useRef<WebSocket | null>(null);
  const voiceMicStreamRef = useRef<MediaStream | null>(null);
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const voicePlayerRef = useRef<Pcm24kPlayer | null>(null);
  const voiceInputAccRef = useRef<string>("");
  const voiceOutputAccRef = useRef<string>("");
  const lastPayloadRef = useRef<{
    imageBase64?: string;
    mimeType?: string;
    text?: string;
    previewDataUrl?: string;
    inputSource: InputSource;
  } | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const keepAliveAudioCtxRef = useRef<AudioContext | null>(null);
  const keepAliveOscRef = useRef<OscillatorNode | null>(null);

  const [cropBox, setCropBox] = useState<{ x: number; y: number; w: number; h: number }>({
    x: 15,
    y: 20,
    w: 70,
    h: 60,
  });
  const [isDraggingCrop, setIsDraggingCrop] = useState<boolean>(false);
  const [isResizingCrop, setIsResizingCrop] = useState<boolean>(false);
  const dragStartRef = useRef<{ startX: number; startY: number; initX: number; initY: number; initW: number; initH: number }>({
    startX: 0,
    startY: 0,
    initX: 15,
    initY: 20,
    initW: 70,
    initH: 60,
  });

  useEffect(() => {
    const activeTheme = THEMES.find((t) => t.id === theme) ?? THEMES[0];
    document.documentElement.setAttribute("data-theme", activeTheme.id);
    if (activeTheme.isDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, activeTheme.id);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    isSolvingRef.current = isSolving;
  }, [isSolving]);

  useEffect(() => {
    speakAnswersRef.current = speakAnswers;
  }, [speakAnswers]);

  useEffect(() => {
    voiceStatusRef.current = voiceStatus;
  }, [voiceStatus]);

  useEffect(() => {
    cameraAutoReadRef.current = cameraAutoRead;
  }, [cameraAutoRead]);

  useEffect(() => {
    if (cameraActive && cameraVideoRef.current && cameraStreamRef.current) {
      if (cameraVideoRef.current.srcObject !== cameraStreamRef.current) {
        cameraVideoRef.current.srcObject = cameraStreamRef.current;
      }
      void cameraVideoRef.current.play().catch(() => {});
    }
  }, [cameraActive, source, voiceStatus]);

  useEffect(() => {
    try {
      const compact = history.slice(0, 25).map(({ previewUrl: _omit, ...rest }) => rest);
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  useEffect(() => {
    if (!isSolving) return;
    const started = performance.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Math.round(performance.now() - started));
    }, 50);
    return () => window.clearInterval(timer);
  }, [isSolving]);

  const stopScreenShare = useCallback(() => {
    setScreenActive(false);
    lastFingerprintRef.current = null;
    pendingChangeRef.current = false;
    pendingStableTicksRef.current = 0;
    if (screenStreamRef.current) {
      for (const track of screenStreamRef.current.getTracks()) {
        track.stop();
      }
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    setCameraActive(false);
    cameraFingerprintRef.current = null;
    cameraPendingStableRef.current = false;
    cameraPendingTicksRef.current = 0;
    if (cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getTracks()) {
        track.stop();
      }
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
  }, []);

  const stopVoiceSession = useCallback(() => {
    setVoiceStatus("idle");
    setMicLevel(0);
    voiceTurnBusyRef.current = false;
    if (voiceTurnBusyTimeoutRef.current !== null) {
      window.clearTimeout(voiceTurnBusyTimeoutRef.current);
      voiceTurnBusyTimeoutRef.current = null;
    }
    if (voiceProcessorRef.current) {
      voiceProcessorRef.current.disconnect();
      voiceProcessorRef.current.onaudioprocess = null;
      voiceProcessorRef.current = null;
    }
    if (voiceAudioCtxRef.current && voiceAudioCtxRef.current.state !== "closed") {
      void voiceAudioCtxRef.current.close();
      voiceAudioCtxRef.current = null;
    }
    if (voiceMicStreamRef.current) {
      for (const track of voiceMicStreamRef.current.getTracks()) {
        track.stop();
      }
      voiceMicStreamRef.current = null;
    }
    if (voiceWsRef.current) {
      if (
        voiceWsRef.current.readyState === WebSocket.OPEN ||
        voiceWsRef.current.readyState === WebSocket.CONNECTING
      ) {
        voiceWsRef.current.close();
      }
      voiceWsRef.current = null;
    }
    if (voicePlayerRef.current) {
      voicePlayerRef.current.close();
      voicePlayerRef.current = null;
    }
  }, []);

  // Background Wake Lock & Silent Audio Keep-Alive for continuous split-screen & background running
  useEffect(() => {
    const isLiveActive = voiceStatus === "listening" || voiceStatus === "connecting" || cameraActive;

    const requestWakeLock = async () => {
      if (isLiveActive && "wakeLock" in navigator && !wakeLockRef.current) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request("screen");
        } catch {
          // Wake lock not granted or document hidden
        }
      }
    };

    const releaseWakeLock = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // ignore release error
        }
        wakeLockRef.current = null;
      }
    };

    const startKeepAliveAudio = () => {
      if (isLiveActive && !keepAliveAudioCtxRef.current) {
        try {
          const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AC();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          gain.gain.value = 0.00001; // extremely quiet silent tone
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          keepAliveAudioCtxRef.current = ctx;
          keepAliveOscRef.current = osc;
        } catch {
          // ignore audio context restrictions
        }
      }
    };

    const stopKeepAliveAudio = () => {
      if (keepAliveOscRef.current) {
        try {
          keepAliveOscRef.current.stop();
        } catch {
          // ignore
        }
        keepAliveOscRef.current = null;
      }
      if (keepAliveAudioCtxRef.current && keepAliveAudioCtxRef.current.state !== "closed") {
        void keepAliveAudioCtxRef.current.close();
        keepAliveAudioCtxRef.current = null;
      }
    };

    if (isLiveActive) {
      void requestWakeLock();
      startKeepAliveAudio();
    } else {
      void releaseWakeLock();
      stopKeepAliveAudio();
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && isLiveActive) {
        void requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void releaseWakeLock();
      stopKeepAliveAudio();
    };
  }, [cameraActive, voiceStatus]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      stopScreenShare();
      stopCamera();
      stopVoiceSession();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopCamera, stopScreenShare, stopVoiceSession]);

  const executeSolve = useCallback(
    async (
      payload: {
        imageBase64?: string;
        mimeType?: string;
        text?: string;
        previewDataUrl?: string;
        inputSource: InputSource;
      },
      overrideMode?: SpeedMode
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      lastPayloadRef.current = payload;

      setErrorMessage(null);
      setParsedAnswer(null);
      setSources([]);
      setFirstTokenMs(null);
      setFinalLatencyMs(null);
      setElapsedMs(0);
      setCopiedAnswer(false);
      if (payload.previewDataUrl) {
        setPreviewUrl(payload.previewDataUrl);
      }
      setIsSolving(true);

      try {
        const result = await streamSolveQuiz({
          imageBase64: payload.imageBase64,
          mimeType: payload.mimeType,
          text: payload.text,
          mode: overrideMode ?? speedMode,
          webSearch,
          signal: controller.signal,
          onDelta: (fullText, firstMs) => {
            if (firstMs !== null) {
              setFirstTokenMs(firstMs);
            }
            setParsedAnswer(parseStreamingAnswer(fullText));
          },
        });

        const finalParsed = parseStreamingAnswer(result.fullText);
        setParsedAnswer(finalParsed);
        setSources(result.sources);
        setFinalLatencyMs(result.totalMs);
        setIsSolving(false);

        if (finalParsed.answerText && finalParsed.letter !== "NONE") {
          if (speakAnswersRef.current) {
            speakQuickAnswer(finalParsed.letter, finalParsed.answerText);
          }
          setHistory((prev) => {
            const latest = prev[0];
            const isRecentDuplicate =
              latest &&
              Date.now() - latest.timestamp < 10000 &&
              latest.parsed.letter === finalParsed.letter &&
              latest.parsed.answerText === finalParsed.answerText &&
              latest.parsed.question === finalParsed.question;

            if (isRecentDuplicate) return prev;

            const item: SolveHistoryItem = {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              timestamp: Date.now(),
              source: payload.inputSource,
              latencyMs: result.totalMs,
              parsed: finalParsed,
              sources: result.sources,
            };
            return [item, ...prev].slice(0, 25);
          });
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setIsSolving(false);
        setErrorMessage(
          err instanceof Error ? err.message : "Unable to read quiz right now."
        );
      }
    },
    [speedMode, webSearch]
  );

  const solveBlobImage = useCallback(
    async (blob: Blob, inputSource: InputSource) => {
      try {
        const compressed = await compressImageFile(blob);
        await executeSolve({
          imageBase64: compressed.base64,
          mimeType: compressed.mimeType,
          previewDataUrl: compressed.previewDataUrl,
          inputSource,
        });
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : "Could not process image."
        );
      }
    },
    [executeSolve]
  );

  const handleSnapScreen = useCallback(async () => {
    const video = screenVideoRef.current;
    if (!video || !screenActive) return;
    try {
      const frame = captureVideoFrame(video, {
        maxDim: 960,
        quality: 0.72,
        cropBox,
      });
      await executeSolve({
        imageBase64: frame.base64,
        mimeType: frame.mimeType,
        previewDataUrl: frame.previewDataUrl,
        inputSource: "screen",
      });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Screen frame unavailable.");
    }
  }, [cropBox, executeSolve, screenActive]);

  const handleSnapCamera = useCallback(async () => {
    const video = cameraVideoRef.current;
    if (!video || !cameraActive) return;
    try {
      const frame = captureVideoFrame(video, {
        maxDim: 768,
        quality: 0.68,
        cropBox,
      });
      await executeSolve({
        imageBase64: frame.base64,
        mimeType: frame.mimeType,
        previewDataUrl: frame.previewDataUrl,
        inputSource: "camera",
      });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Camera frame unavailable.");
    }
  }, [cameraActive, cropBox, executeSolve]);

  const handleStartScreenShare = useCallback(async () => {
    setStreamError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setStreamError(
        "Screen capture is not supported in this browser frame. Open the standalone app URL in its own window, or use Paste Screenshot (Ctrl+V)."
      );
      return;
    }

    try {
      stopCamera();
      stopVoiceSession();
      stopScreenShare();
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 10, max: 15 } },
        audio: false,
      });

      const [track] = stream.getVideoTracks();
      if (track) {
        track.addEventListener("ended", () => {
          stopScreenShare();
        });
      }

      screenStreamRef.current = stream;
      setAutoWatch(true);
      setScreenActive(true);
      setSource("screen");

      requestAnimationFrame(() => {
        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = stream;
          void screenVideoRef.current.play().catch(() => {});
        }
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.toLowerCase().includes("permission") || msg.toLowerCase().includes("allowed")) {
        setStreamError(
          "Screen capture was blocked by browser or frame permissions. Open the app in its own browser tab, or use Ctrl+V screenshot paste."
        );
      } else {
        setStreamError("Screen selection was cancelled.");
      }
    }
  }, [stopCamera, stopScreenShare, stopVoiceSession]);

  const handleStartCamera = useCallback(
    async (
      requestedFacing: "environment" | "user" = facingMode,
      options?: { keepVoice?: boolean; switchTab?: boolean }
    ) => {
      setStreamError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setStreamError(
          "Camera API is unavailable here. Make sure you are on HTTPS or open the app in a full browser tab."
        );
        return;
      }

      try {
        stopScreenShare();
        if (!options?.keepVoice) {
          stopVoiceSession();
        }
        stopCamera();

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: requestedFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch (constraintErr: unknown) {
          const name = constraintErr instanceof DOMException ? constraintErr.name : "";
          if (name === "NotAllowedError" || name === "SecurityError") {
            throw constraintErr;
          }
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        cameraStreamRef.current = stream;
        setCameraActive(true);
        if (options?.switchTab !== false) {
          setSource("camera");
        }

        requestAnimationFrame(() => {
          if (cameraVideoRef.current) {
            cameraVideoRef.current.srcObject = stream;
            void cameraVideoRef.current.play().catch(() => {});
          }
        });
      } catch (err: unknown) {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
          setStreamError(
            "Camera permission was blocked by the browser or embedded frame. Open the app in its own browser tab and click Allow."
          );
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setStreamError(
            "No camera device was detected on this system. You can use Screen Share or Ctrl+V screenshot paste."
          );
        } else if (name === "NotReadableError" || name === "TrackStartError") {
          setStreamError(
            "Your camera is currently in use by another app or tab. Close the other camera app and try again."
          );
        } else {
          setStreamError(
            "Could not start camera. Open the app in a full browser tab or paste a screenshot with Ctrl+V."
          );
        }
      }
    },
    [facingMode, stopCamera, stopScreenShare, stopVoiceSession]
  );

  // Upgraded Screen Share Auto-Read: immediate first read + timer-resistant central region diff
  useEffect(() => {
    if (!screenActive || !autoWatch) {
      lastFingerprintRef.current = null;
      pendingChangeRef.current = false;
      pendingStableTicksRef.current = 0;
      return;
    }

    if (!scratchCanvasRef.current) {
      scratchCanvasRef.current = document.createElement("canvas");
    }

    const initialTimer = window.setTimeout(() => {
      const video = screenVideoRef.current;
      if (video && video.videoWidth > 0 && !isSolvingRef.current) {
        lastAutoSolveAtRef.current = Date.now();
        void handleSnapScreen();
      }
    }, 550);

    const interval = window.setInterval(() => {
      const video = screenVideoRef.current;
      const canvas = scratchCanvasRef.current;
      if (!video || !canvas || isSolvingRef.current) return;

      const sample = sampleVideoFingerprint(video, canvas, cropBox);
      if (!sample) return;

      if (!lastFingerprintRef.current) {
        lastFingerprintRef.current = sample;
        return;
      }

      const diff = computeFrameDifference(lastFingerprintRef.current, sample);
      lastFingerprintRef.current = sample;

      if (diff > 0.028) {
        pendingChangeRef.current = true;
        pendingStableTicksRef.current = 0;
      } else if (pendingChangeRef.current) {
        pendingStableTicksRef.current += 1;
        if (diff < 0.02 || pendingStableTicksRef.current >= 2) {
          const now = Date.now();
          if (now - lastAutoSolveAtRef.current > 1800) {
            pendingChangeRef.current = false;
            pendingStableTicksRef.current = 0;
            lastAutoSolveAtRef.current = now;
            void handleSnapScreen();
          }
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [autoWatch, handleSnapScreen, screenActive]);

  const sendCameraFrameToVoice = useCallback((promptText?: string) => {
    const video = cameraVideoRef.current;
    const ws = voiceWsRef.current;
    if (!video || !ws || ws.readyState !== WebSocket.OPEN || video.videoWidth <= 0) {
      return false;
    }

    try {
      const frame = captureVideoFrame(video, {
        maxDim: 768,
        quality: 0.62,
        cropBox,
      });
      ws.send(
        JSON.stringify({
          type: "video",
          data: frame.base64,
          mimeType: frame.mimeType,
        })
      );

      if (promptText) {
        voiceTurnBusyRef.current = true;
        if (voiceTurnBusyTimeoutRef.current !== null) {
          window.clearTimeout(voiceTurnBusyTimeoutRef.current);
        }
        voiceTurnBusyTimeoutRef.current = window.setTimeout(() => {
          voiceTurnBusyRef.current = false;
        }, 6500);
        ws.send(JSON.stringify({ type: "text", text: promptText }));
      }
      return true;
    } catch {
      return false;
    }
  }, [cropBox]);

  // Live Camera + Live Voice Multitasking: stream at <= 1 FPS + auto-prompt on new screen
  useEffect(() => {
    if (!cameraActive || voiceStatus !== "listening") {
      return;
    }

    if (!cameraScratchRef.current) {
      cameraScratchRef.current = document.createElement("canvas");
    }

    const initialTimer = window.setTimeout(() => {
      if (voiceStatusRef.current !== "listening") return;
      if (cameraAutoReadRef.current && !voiceTurnBusyRef.current) {
        lastCameraAutoAtRef.current = Date.now();
        sendCameraFrameToVoice("Read the question or inquiry on screen and give a fast answer.");
      } else {
        sendCameraFrameToVoice();
      }
    }, 700);

    // 1 FPS continuous visual context stream so verbal questions see the screen live
    const frameStreamInterval = window.setInterval(() => {
      if (voiceStatusRef.current === "listening") {
        sendCameraFrameToVoice();
      }
    }, 1050);

    // Stability watcher to auto-speak answers when pointing camera at a new screen
    const changeWatchInterval = window.setInterval(() => {
      const video = cameraVideoRef.current;
      const canvas = cameraScratchRef.current;
      if (!video || !canvas || !cameraAutoReadRef.current || voiceTurnBusyRef.current) return;

      const sample = sampleVideoFingerprint(video, canvas, cropBox);
      if (!sample) return;

      if (!cameraFingerprintRef.current) {
        cameraFingerprintRef.current = sample;
        return;
      }

      const diff = computeFrameDifference(cameraFingerprintRef.current, sample);
      cameraFingerprintRef.current = sample;

      if (diff > 0.085) {
        cameraPendingStableRef.current = true;
        cameraPendingTicksRef.current = 0;
      } else if (cameraPendingStableRef.current) {
        cameraPendingTicksRef.current += 1;
        if (diff < 0.045 || cameraPendingTicksRef.current >= 2) {
          const now = Date.now();
          if (now - lastCameraAutoAtRef.current > 2400) {
            cameraPendingStableRef.current = false;
            cameraPendingTicksRef.current = 0;
            lastCameraAutoAtRef.current = now;
            sendCameraFrameToVoice("New screen detected. Read and answer in a flash.");
          }
        }
      }
    }, 380);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(frameStreamInterval);
      window.clearInterval(changeWatchInterval);
    };
  }, [cameraActive, cropBox, sendCameraFrameToVoice, voiceStatus]);

  // Upgraded Camera Auto-Read (single-shot REST solver when Live Voice is off)
  useEffect(() => {
    if (!cameraActive || !cameraAutoRead || voiceStatus === "listening") {
      if (voiceStatus !== "listening") {
        cameraFingerprintRef.current = null;
        cameraPendingStableRef.current = false;
        cameraPendingTicksRef.current = 0;
      }
      return;
    }

    if (!cameraScratchRef.current) {
      cameraScratchRef.current = document.createElement("canvas");
    }

    const initialTimer = window.setTimeout(() => {
      const video = cameraVideoRef.current;
      if (video && video.videoWidth > 0 && !isSolvingRef.current) {
        lastCameraAutoAtRef.current = Date.now();
        void handleSnapCamera();
      }
    }, 550);

    const interval = window.setInterval(() => {
      const video = cameraVideoRef.current;
      const canvas = cameraScratchRef.current;
      if (!video || !canvas || isSolvingRef.current) return;

      const sample = sampleVideoFingerprint(video, canvas, cropBox);
      if (!sample) return;

      if (!cameraFingerprintRef.current) {
        cameraFingerprintRef.current = sample;
        return;
      }

      const diff = computeFrameDifference(cameraFingerprintRef.current, sample);
      cameraFingerprintRef.current = sample;

      if (diff > 0.085) {
        cameraPendingStableRef.current = true;
        cameraPendingTicksRef.current = 0;
      } else if (cameraPendingStableRef.current) {
        cameraPendingTicksRef.current += 1;
        if (diff < 0.045 || cameraPendingTicksRef.current >= 2) {
          const now = Date.now();
          if (now - lastCameraAutoAtRef.current > 1200) {
            cameraPendingStableRef.current = false;
            cameraPendingTicksRef.current = 0;
            lastCameraAutoAtRef.current = now;
            void handleSnapCamera();
          }
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [cameraActive, cameraAutoRead, handleSnapCamera, voiceStatus]);

  // Global Ctrl+V / Cmd+V image paste handler
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            setSource("paste");
            void solveBlobImage(blob, "paste");
            return;
          }
        }
      }
    };

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [solveBlobImage]);

  // Global Spacebar trigger for live screen / camera snap
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "textarea" || tag === "input" || tag === "button") return;

      if (source === "screen" && screenActive) {
        e.preventDefault();
        void handleSnapScreen();
      } else if (source === "camera" && cameraActive) {
        e.preventDefault();
        void handleSnapCamera();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cameraActive, handleSnapCamera, handleSnapScreen, screenActive, source]);

  const filteredSamples =
    selectedAspect === "All"
      ? SAMPLE_QUIZZES
      : SAMPLE_QUIZZES.filter((q) => q.aspect === selectedAspect);

  const handleLoadSample = async (explicitSample?: SampleQuizItem) => {
    setSource("paste");
    setErrorMessage(null);
    const pool = filteredSamples.length > 0 ? filteredSamples : SAMPLE_QUIZZES;
    const picked = explicitSample ?? pool[sampleCursor % pool.length];
    if (!explicitSample) {
      setSampleCursor((prev) => prev + 1);
    }
    const blob = await renderSampleQuizBlob(picked, `Q${ladderStep} OF 5`);
    await solveBlobImage(blob, "paste");
  };

  const handleRunSpeedDrill = async () => {
    if (drillRunning) {
      drillCancelRef.current = true;
      abortControllerRef.current?.abort();
      setDrillRunning(false);
      setIsSolving(false);
      return;
    }

    const pool = filteredSamples.length > 0 ? filteredSamples : SAMPLE_QUIZZES;
    const rotated = [
      ...pool.slice(sampleCursor % pool.length),
      ...pool.slice(0, sampleCursor % pool.length),
    ];
    const batch = rotated.slice(0, 5);
    setSampleCursor((prev) => prev + batch.length);

    drillCancelRef.current = false;
    setDrillRunning(true);
    setSource("paste");
    setErrorMessage(null);
    setDrillStats({ total: batch.length, completed: 0, correct: 0, avgMs: 0 });

    let completed = 0;
    let correct = 0;
    let totalLatency = 0;

    for (let idx = 0; idx < batch.length; idx++) {
      if (drillCancelRef.current) break;
      const item = batch[idx];
      setLadderStep(idx + 1);

      try {
        const blob = await renderSampleQuizBlob(item, `DRILL ${idx + 1} OF ${batch.length}`);
        const compressed = await compressImageFile(blob);
        if (drillCancelRef.current) break;

        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        setPreviewUrl(compressed.previewDataUrl);
        setParsedAnswer(null);
        setSources([]);
        setFirstTokenMs(null);
        setFinalLatencyMs(null);
        setElapsedMs(0);
        setIsSolving(true);

        const result = await streamSolveQuiz({
          imageBase64: compressed.base64,
          mimeType: compressed.mimeType,
          mode: speedMode,
          webSearch,
          signal: controller.signal,
          onDelta: (fullText, firstMs) => {
            if (firstMs !== null) setFirstTokenMs(firstMs);
            setParsedAnswer(parseStreamingAnswer(fullText));
          },
        });

        const finalParsed = parseStreamingAnswer(result.fullText);
        setParsedAnswer(finalParsed);
        setSources(result.sources);
        setFinalLatencyMs(result.totalMs);
        setIsSolving(false);

        completed += 1;
        totalLatency += result.totalMs;
        if (finalParsed.letter.trim().toUpperCase() === item.correctLetter) {
          correct += 1;
        }
        setDrillStats({
          total: batch.length,
          completed,
          correct,
          avgMs: Math.round(totalLatency / completed),
        });

        if (speakAnswersRef.current && finalParsed.answerText && finalParsed.letter !== "NONE") {
          speakQuickAnswer(finalParsed.letter, finalParsed.answerText);
        }

        if (finalParsed.answerText && finalParsed.letter !== "NONE") {
          setHistory((prev) =>
            [
              {
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                timestamp: Date.now(),
                source: "paste" as InputSource,
                latencyMs: result.totalMs,
                parsed: finalParsed,
                sources: result.sources,
              },
              ...prev,
            ].slice(0, 25)
          );
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          break;
        }
        setIsSolving(false);
        setErrorMessage(
          err instanceof Error ? err.message : "Speed drill interrupted."
        );
        break;
      }
    }

    setDrillRunning(false);
  };

  const handleSolveText = async () => {
    const trimmed = questionText.trim();
    if (!trimmed) return;
    setPreviewUrl(null);
    await executeSolve({
      text: trimmed,
      inputSource: "text",
    });
  };

  const handleResetRound = () => {
    drillCancelRef.current = true;
    setDrillRunning(false);
    abortControllerRef.current?.abort();
    setLadderStep(1);
    setParsedAnswer(null);
    setPreviewUrl(null);
    setQuestionText("");
    setSources([]);
    setErrorMessage(null);
    setFirstTokenMs(null);
    setFinalLatencyMs(null);
    setIsSolving(false);
  };

  const handleCopyAnswer = async () => {
    if (!parsedAnswer) return;
    const label =
      parsedAnswer.letter && parsedAnswer.letter !== "-" && parsedAnswer.letter !== "NONE"
        ? `${parsedAnswer.letter}) ${parsedAnswer.answerText}`
        : parsedAnswer.answerText;
    try {
      await navigator.clipboard.writeText(label);
      setCopiedAnswer(true);
      window.setTimeout(() => setCopiedAnswer(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const startVoiceSession = useCallback(
    async (options?: { withCamera?: boolean; keepCamera?: boolean }) => {
      setStreamError(null);
      setErrorMessage(null);
      stopScreenShare();
      if (!options?.withCamera && !options?.keepCamera) {
        stopCamera();
      }
      stopVoiceSession();

      if (!navigator.mediaDevices?.getUserMedia) {
        setStreamError("Microphone access is unavailable in this browser.");
        return;
      }

      setVoiceStatus("connecting");
      setVoiceInputText("");
      setVoiceOutputText("");
      voiceInputAccRef.current = "";
      voiceOutputAccRef.current = "";

      try {
        let micStream: MediaStream;
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
            },
          });
        } catch (constraintErr: unknown) {
          const name = constraintErr instanceof DOMException ? constraintErr.name : "";
          if (name === "NotAllowedError" || name === "SecurityError") {
            throw constraintErr;
          }
          micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        voiceMicStreamRef.current = micStream;

        if (options?.withCamera && !cameraStreamRef.current) {
          void handleStartCamera(facingMode, { keepVoice: true, switchTab: false });
        }

        const player = new Pcm24kPlayer();
        voicePlayerRef.current = player;

        const protocol = window.location.protocol === "https:" ? "wss" : "ws";
        const ws = new WebSocket(`${protocol}://${window.location.host}/api/live-voice?flash=${flashMode}`);
        voiceWsRef.current = ws;

        let inputCtx: AudioContext;
        try {
          inputCtx = new AudioContext({ sampleRate: 16000 });
        } catch {
          inputCtx = new AudioContext();
        }
        voiceAudioCtxRef.current = inputCtx;
        if (inputCtx.state === "suspended") {
          await inputCtx.resume();
        }

        const sourceNode = inputCtx.createMediaStreamSource(micStream);
        const processor = inputCtx.createScriptProcessor(1024, 1, 1);
        voiceProcessorRef.current = processor;

        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;
        sourceNode.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);

        let lastMeterAt = 0;
        processor.onaudioprocess = (event) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const rawSamples = event.inputBuffer.getChannelData(0);
          const samples =
            inputCtx.sampleRate !== 16000
              ? downsampleFloat32(rawSamples, inputCtx.sampleRate, 16000)
              : rawSamples;
          const { base64, rms } = float32ToPcm16Base64(samples);
          ws.send(JSON.stringify({ type: "audio", data: base64 }));

          const now = performance.now();
          if (now - lastMeterAt > 80) {
            lastMeterAt = now;
            setMicLevel(Math.min(1, rms * 5));
          }
        };

        ws.onmessage = (event) => {
          let msg: {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
          };
          try {
            msg = JSON.parse(event.data as string);
          } catch {
            return;
          }

          if (msg.type === "ready") {
            setVoiceStatus("listening");
          } else if (msg.type === "audio" && msg.data) {
            voiceTurnBusyRef.current = true;
            player.playBase64Pcm16(msg.data);
          } else if (msg.type === "inputTranscript" && msg.text) {
            voiceInputAccRef.current = `${voiceInputAccRef.current} ${msg.text}`.trim();
            setVoiceInputText(voiceInputAccRef.current);
          } else if (msg.type === "outputTranscript" && msg.text) {
            voiceOutputAccRef.current = `${voiceOutputAccRef.current} ${msg.text}`.trim();
            setVoiceOutputText(voiceOutputAccRef.current);
          } else if (msg.type === "interrupted") {
            voiceTurnBusyRef.current = false;
            player.interrupt();
            voiceOutputAccRef.current = "";
          } else if (msg.type === "turnComplete") {
            voiceTurnBusyRef.current = false;
            if (voiceTurnBusyTimeoutRef.current !== null) {
              window.clearTimeout(voiceTurnBusyTimeoutRef.current);
              voiceTurnBusyTimeoutRef.current = null;
            }
            const spokenReply = voiceOutputAccRef.current.trim();
            const spokenQuestion = voiceInputAccRef.current.trim();
            if (spokenReply) {
              const match = spokenReply.match(/^([A-Da-d1-4])(?:[,:.)\-]\s*|\s+[-–—]\s+)(.+)$/);
              const letter = match ? match[1].toUpperCase() : "-";
              const answerText = (match ? match[2] : spokenReply).replace(/[.]+$/, "").trim();
              const parsed: ParsedAnswer = {
                letter,
                answerText,
                confidence: "High",
                question: spokenQuestion || (cameraStreamRef.current ? "Live camera screen" : "Spoken question"),
                options: [],
                reason: "",
                rawText: spokenReply,
              };
              setParsedAnswer(parsed);
              setSources([]);
              setFirstTokenMs(null);
              setFinalLatencyMs(null);
              setHistory((prev) =>
                [
                  {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    timestamp: Date.now(),
                    source: (cameraStreamRef.current ? "camera" : "voice") as InputSource,
                    latencyMs: 0,
                    parsed,
                    sources: [],
                  },
                  ...prev,
                ].slice(0, 25)
              );
            }
            voiceInputAccRef.current = "";
            voiceOutputAccRef.current = "";
          } else if (msg.type === "error") {
            setStreamError(msg.message || "Live voice encountered an error.");
            setVoiceStatus("error");
            stopVoiceSession();
          } else if (msg.type === "closed") {
            stopVoiceSession();
          }
        };

        ws.onerror = () => {
          setStreamError("Could not connect to Live Voice server.");
          setVoiceStatus("error");
          stopVoiceSession();
        };
      } catch (err: unknown) {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
          setStreamError(
            "Microphone permission was blocked by the browser or embedded frame. Open the app in its own browser tab and click Allow."
          );
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setStreamError("No microphone device was detected on this system.");
        } else {
          setStreamError(
            "Could not start microphone audio. Try opening the app in a full browser tab."
          );
        }
        stopVoiceSession();
      }
    },
    [facingMode, handleStartCamera, stopCamera, stopScreenShare, stopVoiceSession]
  );

  const handleSelectSource = (next: InputSource) => {
    setStreamError(null);
    setSource(next);
    if (next !== "voice" && next !== "camera") {
      stopVoiceSession();
    }
    if (next === "camera" && !cameraActive) {
      void handleStartCamera(facingMode, { keepVoice: voiceStatus !== "idle" });
    }
  };

  const filteredHistory = history.filter((item) => {
    if (!historyFilter.trim()) return true;
    const q = historyFilter.toLowerCase();
    return (
      item.parsed.question.toLowerCase().includes(q) ||
      item.parsed.answerText.toLowerCase().includes(q)
    );
  });

  const isAnswerOptionMatch = (optionStr: string, parsed: ParsedAnswer): boolean => {
    if (!parsed.letter || parsed.letter === "NONE" || parsed.letter === "-") return false;
    const normalizedOpt = optionStr.trim();
    const letter = parsed.letter.trim().toUpperCase();
    return (
      normalizedOpt.toUpperCase().startsWith(`${letter})`) ||
      normalizedOpt.toUpperCase().startsWith(`${letter}.`) ||
      normalizedOpt.toUpperCase().startsWith(`${letter}:`) ||
      normalizedOpt.toUpperCase().startsWith(`${letter} `)
    );
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] sticky top-0 z-30">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#workspace"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="font-display text-lg font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            PawaLens
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--text-secondary)]">
            <button
              type="button"
              onClick={() => handleSelectSource("paste")}
              className="hover:text-[var(--text-primary)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Paste Snap
            </button>
            <button
              type="button"
              onClick={() => handleSelectSource("camera")}
              className="hover:text-[var(--text-primary)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Camera Snap
            </button>
            <button
              type="button"
              onClick={() => handleSelectSource("voice")}
              className="hover:text-[var(--text-primary)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Live Voice
            </button>
            <button
              type="button"
              onClick={() =>
                historySectionRef.current?.scrollIntoView({ behavior: "smooth" })
              }
              className="hover:text-[var(--text-primary)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Round History
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleResetRound}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[var(--btn-strong)] text-[var(--btn-strong-fg)] hover:bg-[var(--btn-strong-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              New Round
            </button>
          </div>
        </div>
      </header>

      <main id="workspace" className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Hero Headline & Workspace Toolbar */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] text-balance">
                Instant Quiz &amp; PawaMind Reader
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                Auto-read split-screen quizzes, snap from rear camera, paste with Ctrl+V, or ask verbally.
              </p>
            </div>

            {/* Theme Switcher */}
            <div
              className="inline-flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg self-start lg:self-auto"
              role="group"
              aria-label="Color theme"
            >
              <span className="inline-flex items-center gap-1.5 px-2.5 text-xs font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0">
                <Palette className="w-3.5 h-3.5" aria-hidden="true" />
                Theme
              </span>
              {THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTheme(item.id)}
                  aria-pressed={theme === item.id}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    theme === item.id
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                    style={{ backgroundColor: item.swatch }}
                  />
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Workspace Control Strip */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg"
              role="group"
              aria-label="Round question step"
            >
              {LADDER_STEPS.map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => setLadderStep(step)}
                  className={`px-2.5 py-1.5 text-xs font-mono font-semibold tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    ladderStep === step
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Q{step}
                </button>
              ))}
            </div>

            <div
              className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg"
              role="group"
              aria-label="Solver speed mode"
            >
              <button
                type="button"
                onClick={() => setSpeedMode("rapid")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  speedMode === "rapid"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                Rapid (A/B/C/D)
              </button>
              <button
                type="button"
                onClick={() => setSpeedMode("turbo")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  speedMode === "turbo"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Full
              </button>
              <button
                type="button"
                onClick={() => setSpeedMode("verify")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  speedMode === "verify"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                Deep Check
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !speakAnswers;
                setSpeakAnswers(next);
                if (next) {
                  speakQuickAnswer("-", "Voice output ready");
                } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
                  window.speechSynthesis.cancel();
                }
              }}
              aria-pressed={speakAnswers}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                speakAnswers
                  ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]"
                  : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {speakAnswers ? (
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Speak Answers: {speakAnswers ? "On" : "Off"}
            </button>

            <button
              type="button"
              onClick={() => setWebSearch((v) => !v)}
              aria-pressed={webSearch}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                webSearch
                  ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]"
                  : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              Web Verify: {webSearch ? "On" : "Off"}
            </button>

            <button
              type="button"
              onClick={() => setFlashMode((v) => !v)}
              aria-pressed={flashMode}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                flashMode
                  ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]"
                  : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              Flash Mode: {flashMode ? "On" : "Off"}
            </button>
          </div>
        </section>

        {/* Main 2-Column Workspace */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left Panel: Capture & Input */}
          <div className="lg:col-span-6 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg w-full sm:w-auto overflow-x-auto">
                <button
                  type="button"
                  onClick={() => handleSelectSource("paste")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    source === "paste"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                  Paste / Upload
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSource("screen")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    source === "screen"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                  Screen Share
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSource("camera")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    source === "camera"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  Camera
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSource("voice")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    source === "voice"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  Live Voice
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSource("text")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    source === "text"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Type className="w-3.5 h-3.5" aria-hidden="true" />
                  Text
                </button>
              </div>
            </div>

            {streamError && (
              <div className="p-3 rounded-lg bg-[var(--warn-soft)] border border-[var(--warn-border)] text-[var(--warn-text)] text-xs flex flex-wrap items-center justify-between gap-2">
                <span>{streamError}</span>
                <div className="flex items-center gap-3 shrink-0">
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold underline whitespace-nowrap"
                  >
                    Open in Full Tab
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setStreamError(null);
                      setSource("paste");
                    }}
                    className="font-semibold underline whitespace-nowrap cursor-pointer"
                  >
                    Use Paste Mode
                  </button>
                </div>
              </div>
            )}

            {/* Paste / Upload Stage */}
            {source === "paste" && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.type.startsWith("image/")) {
                    void solveBlobImage(file, "paste");
                  }
                }}
                className={`flex-1 min-h-[340px] rounded-lg border-2 border-dashed transition-colors flex flex-col items-center justify-center p-5 text-center ${
                  isDragging
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
                }`}
              >
                {previewUrl ? (
                  <div className="w-full space-y-3">
                    <img
                      src={previewUrl}
                      alt="Captured quiz question"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[270px] object-contain rounded-lg bg-slate-950"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        Upload Another
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLoadSample()}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Run Sample Quiz
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="max-w-sm space-y-4">
                    <div className="mx-auto w-11 h-11 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)]">
                      <ClipboardPaste className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-display text-base font-semibold text-[var(--text-primary)]">
                        Paste screenshot with Ctrl+V
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Take a quick snip of the PawaMind question and press Ctrl+V (or Cmd+V). Solving starts the instant you paste.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        Choose Image
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLoadSample()}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Try Sample Quiz
                      </button>
                    </div>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void solveBlobImage(file, "paste");
                      e.target.value = "";
                    }
                  }}
                />
              </div>
            )}

            {/* Screen Share Stage */}
            {source === "screen" && (
              <div className="flex-1 min-h-[340px] flex flex-col gap-3">
                {screenActive ? (
                  <>
                    <div
                      onClick={() => {
                        if (!isSolving) void handleSnapScreen();
                      }}
                      title="Click video anytime to read frame immediately"
                      className="relative flex-1 min-h-[260px] rounded-lg overflow-hidden bg-slate-950 flex items-center justify-center cursor-pointer"
                    >
                      <video
                        ref={screenVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full max-h-[300px] object-contain"
                      />
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {autoWatch
                        ? "Auto-Read is active — new questions on the shared window are answered automatically."
                        : "Press Space or click the shared preview to read the current frame."}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSnapScreen()}
                          disabled={isSolving}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                          Read Frame (Space)
                        </button>
                        <button
                          type="button"
                          onClick={() => setAutoWatch((v) => !v)}
                          aria-pressed={autoWatch}
                          className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                            autoWatch
                              ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]"
                              : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          }`}
                        >
                          Auto-Read: {autoWatch ? "On" : "Off"}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={stopScreenShare}
                        className="px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Stop Sharing
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-6 flex flex-col items-center justify-center text-center space-y-4">
                    <div className="w-11 h-11 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)]">
                      <Monitor className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="max-w-sm space-y-1">
                      <p className="font-display text-base font-semibold text-[var(--text-primary)]">
                        Auto-read directly from split-screen window
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Share your PawaMind window or tab. Auto-Read starts immediately and answers every new question as it appears.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleStartScreenShare()}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                      Share Quiz Window
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Camera Snap + Live Voice Multitask Stage */}
            {source === "camera" && (
              <div className="flex-1 min-h-[340px] flex flex-col gap-3">
                {cameraActive ? (
                  <>
                    <div
                      onClick={() => {
                        if (voiceStatus === "listening") {
                          sendCameraFrameToVoice("Read and answer what is on screen right now.");
                        } else if (!isSolving) {
                          void handleSnapCamera();
                        }
                      }}
                      title={
                        voiceStatus === "listening"
                          ? "Tap viewfinder to ask Live Voice to read screen now"
                          : "Tap anywhere on viewfinder to snap immediately"
                      }
                      className="relative flex-1 min-h-[240px] rounded-lg overflow-hidden bg-slate-950 flex items-center justify-center cursor-pointer select-none"
                    >
                      <video
                        ref={cameraVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full max-h-[300px] object-cover"
                      />
                      <div
                        ref={(node) => {
                          if (!node) return;
                          const onPointerDown = (e: PointerEvent) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const target = e.target as HTMLElement;
                            const isResize = target.dataset.handle === "resize";
                            if (isResize) {
                              setIsResizingCrop(true);
                            } else {
                              setIsDraggingCrop(true);
                            }
                            dragStartRef.current = {
                              startX: e.clientX,
                              startY: e.clientY,
                              initX: cropBox.x,
                              initY: cropBox.y,
                              initW: cropBox.w,
                              initH: cropBox.h,
                            };
                            node.setPointerCapture(e.pointerId);
                          };

                          const onPointerMove = (e: PointerEvent) => {
                            if (!isDraggingCrop && !isResizingCrop) return;
                            e.preventDefault();
                            const parentRect = node.parentElement?.getBoundingClientRect();
                            if (!parentRect) return;

                            const dx = ((e.clientX - dragStartRef.current.startX) / parentRect.width) * 100;
                            const dy = ((e.clientY - dragStartRef.current.startY) / parentRect.height) * 100;

                            if (isResizingCrop) {
                              const newW = Math.max(20, Math.min(100 - dragStartRef.current.initX, dragStartRef.current.initW + dx));
                              const newH = Math.max(15, Math.min(100 - dragStartRef.current.initY, dragStartRef.current.initH + dy));
                              setCropBox((prev) => ({ ...prev, w: Math.round(newW), h: Math.round(newH) }));
                            } else if (isDraggingCrop) {
                              const newX = Math.max(0, Math.min(100 - cropBox.w, dragStartRef.current.initX + dx));
                              const newY = Math.max(0, Math.min(100 - cropBox.h, dragStartRef.current.initY + dy));
                              setCropBox((prev) => ({ ...prev, x: Math.round(newX), y: Math.round(newY) }));
                            }
                          };

                          const onPointerUp = (e: PointerEvent) => {
                            setIsDraggingCrop(false);
                            setIsResizingCrop(false);
                            try {
                              node.releasePointerCapture(e.pointerId);
                            } catch {
                              // ignore
                            }
                          };

                          node.onpointerdown = onPointerDown;
                          node.onpointermove = onPointerMove;
                          node.onpointerup = onPointerUp;
                        }}
                        style={{
                          left: `${cropBox.x}%`,
                          top: `${cropBox.y}%`,
                          width: `${cropBox.w}%`,
                          height: `${cropBox.h}%`,
                        }}
                        className="absolute cursor-move rounded-lg border-2 border-emerald-400 bg-emerald-500/10 shadow-lg flex flex-col items-center justify-between p-1.5 z-20 select-none"
                      >
                        <div className="w-full flex items-center justify-between text-[10px] font-bold text-emerald-300 uppercase tracking-wider px-1">
                          <span>Movable Quiz Box</span>
                          <span>Drag / Resize</span>
                        </div>
                        <div
                          data-handle="resize"
                          className="absolute right-0 bottom-0 w-6 h-6 bg-emerald-500 rounded-tl-lg cursor-se-resize flex items-center justify-center text-[10px] text-slate-950 font-bold"
                          title="Drag to resize crop area"
                        >
                          ◢
                        </div>
                      </div>
                    </div>

                    {(voiceStatus === "listening" || voiceStatus === "connecting") && (
                      <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[var(--accent-text)]">
                            {voiceStatus === "connecting"
                              ? "Connecting Live Voice + Camera..."
                              : "Camera + Voice Active (1 FPS) — speak or let Auto-Read respond"}
                          </span>
                          <span className="font-mono tabular-nums text-[var(--text-muted)]">
                            Live
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--border-subtle)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent)] transition-transform duration-75 origin-left"
                            style={{ transform: `scaleX(${Math.max(0.04, micLevel)})` }}
                          />
                        </div>
                        {(voiceInputText || voiceOutputText) && (
                          <div className="text-xs space-y-0.5 pt-1">
                            {voiceInputText && (
                              <p className="text-[var(--text-secondary)] truncate">
                                You: {voiceInputText}
                              </p>
                            )}
                            {voiceOutputText && (
                              <p className="font-semibold text-[var(--text-primary)]">
                                Reply: {voiceOutputText}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <p className="text-xs text-[var(--text-muted)]">
                      {voiceStatus === "listening"
                        ? "Point at any quiz or screen inquiry — ask out loud anytime or tap Read Screen Now."
                        : "Center the screen inside the guide box. Tap the video anytime to snap manually."}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {voiceStatus === "listening" ? (
                          <button
                            type="button"
                            onClick={() =>
                              sendCameraFrameToVoice(
                                "Read and answer what is on screen right now."
                              )
                            }
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                            Read Screen Now
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSnapCamera()}
                            disabled={isSolving}
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                            Snap Now
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (voiceStatus === "listening" || voiceStatus === "connecting") {
                              stopVoiceSession();
                            } else {
                              void startVoiceSession({ keepCamera: true });
                            }
                          }}
                          aria-pressed={voiceStatus === "listening"}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                            voiceStatus === "listening" || voiceStatus === "connecting"
                              ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]"
                              : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          }`}
                        >
                          {voiceStatus === "listening" ? (
                            <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          Live Voice: {voiceStatus === "listening" ? "On" : "Off"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCameraAutoRead((v) => !v)}
                          aria-pressed={cameraAutoRead}
                          className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                            cameraAutoRead
                              ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]"
                              : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          }`}
                        >
                          Auto-Read: {cameraAutoRead ? "On" : "Off"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const nextFacing =
                              facingMode === "environment" ? "user" : "environment";
                            setFacingMode(nextFacing);
                            void handleStartCamera(nextFacing, {
                              keepVoice: voiceStatus !== "idle",
                            });
                          }}
                          className="px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Flip
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          stopCamera();
                          stopVoiceSession();
                        }}
                        className="px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Stop
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-6 flex flex-col items-center justify-center text-center space-y-4">
                    <div className="w-11 h-11 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)]">
                      <Camera className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="max-w-sm space-y-1">
                      <p className="font-display text-base font-semibold text-[var(--text-primary)]">
                        Point camera at another screen
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Read quizzes or any inquiry from another screen automatically, or pair with Live Voice for instant spoken answers.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleStartCamera(facingMode, {
                            keepVoice: voiceStatus !== "idle",
                          })
                        }
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        Enable Camera
                      </button>
                      <button
                        type="button"
                        onClick={() => void startVoiceSession({ withCamera: true })}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                        Camera + Voice
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Live Voice Assistant Stage (Supports Live Camera Multitasking) */}
            {source === "voice" && (
              <div className="flex-1 min-h-[340px] flex flex-col justify-between gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-5">
                {voiceStatus === "listening" || voiceStatus === "connecting" ? (
                  <>
                    <div className="space-y-3">
                      {cameraActive && (
                        <div
                          onClick={() =>
                            sendCameraFrameToVoice(
                              "Read and answer what is on screen right now."
                            )
                          }
                          title="Tap video to ask Live Voice to read screen now"
                          className="relative rounded-lg overflow-hidden bg-slate-950 flex items-center justify-center cursor-pointer select-none max-h-[190px]"
                        >
                          <video
                            ref={cameraVideoRef}
                            autoPlay
                            playsInline
                            muted
                            className="w-full h-44 object-cover"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-[8%] rounded-lg border-2 border-white/60"
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold text-[var(--accent-text)]">
                          {voiceStatus === "connecting"
                            ? "Connecting live assistant..."
                            : cameraActive
                            ? "Multitasking Camera (1 FPS) + Live Mic"
                            : "Listening — ask a question or read choices aloud"}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                          {cameraActive ? "Camera + 16 kHz" : "16 kHz mic"}
                        </span>
                      </div>

                      <div className="h-2 w-full rounded-full bg-[var(--border-subtle)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--accent)] transition-transform duration-75 origin-left"
                          style={{ transform: `scaleX(${Math.max(0.04, micLevel)})` }}
                        />
                      </div>

                      <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                        <div>
                          <p className="text-xs font-medium text-[var(--text-muted)] mb-1">
                            Heard from you
                          </p>
                          <p className="text-sm text-[var(--text-primary)] min-h-[36px]">
                            {voiceInputText ||
                              (cameraActive
                                ? "Ask about what's on screen, or let Auto-Read answer changes..."
                                : "Ask any question or read A, B, C, D choices...")}
                          </p>
                        </div>

                        <div className="pt-2 border-t border-[var(--border-subtle)]">
                          <p className="text-xs font-medium text-[var(--text-muted)] mb-1">
                            Spoken reply
                          </p>
                          <p className="font-display text-lg font-bold text-[var(--accent-text)] min-h-[28px]">
                            {voiceOutputText || "Waiting for question..."}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {cameraActive ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                sendCameraFrameToVoice(
                                  "Read and answer what is on screen right now."
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                              Read Screen Now
                            </button>
                            <button
                              type="button"
                              onClick={() => setCameraAutoRead((v) => !v)}
                              aria-pressed={cameraAutoRead}
                              className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                                cameraAutoRead
                                  ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]"
                                  : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                              }`}
                            >
                              Auto-Read: {cameraAutoRead ? "On" : "Off"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const nextFacing =
                                  facingMode === "environment" ? "user" : "environment";
                                setFacingMode(nextFacing);
                                void handleStartCamera(nextFacing, {
                                  keepVoice: true,
                                  switchTab: false,
                                });
                              }}
                              className="px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Flip
                            </button>
                            <button
                              type="button"
                              onClick={stopCamera}
                              className="px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Camera Off
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void handleStartCamera(facingMode, {
                                  keepVoice: true,
                                  switchTab: false,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                              Attach Camera
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (voiceWsRef.current?.readyState === WebSocket.OPEN) {
                                  const pool = filteredSamples.length > 0 ? filteredSamples : SAMPLE_QUIZZES;
                                  const picked = pool[sampleCursor % pool.length];
                                  setSampleCursor((prev) => prev + 1);
                                  const sampleQ = `${picked.question} ${picked.options.join(" ")}`;
                                  setVoiceInputText(sampleQ);
                                  voiceInputAccRef.current = sampleQ;
                                  voiceWsRef.current.send(
                                    JSON.stringify({ type: "text", text: sampleQ })
                                  );
                                }
                              }}
                              className="px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Test Spoken Reply
                            </button>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          stopVoiceSession();
                          stopCamera();
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--btn-strong)] text-[var(--btn-strong-fg)] hover:bg-[var(--btn-strong-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                        Stop
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4 py-6">
                    <div className="w-11 h-11 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)]">
                      <Mic className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="max-w-sm space-y-1">
                      <p className="font-display text-base font-semibold text-[var(--text-primary)]">
                        Verbal &amp; live-camera flash assistant
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Stream live camera frames of any screen alongside your mic—point at quizzes or questions and get instant spoken answers.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => void startVoiceSession({ withCamera: true })}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        Start Camera + Voice
                      </button>
                      <button
                        type="button"
                        onClick={() => void startVoiceSession()}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                        Voice Only
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Text Input Stage */}
            {source === "text" && (
              <div className="flex-1 min-h-[340px] flex flex-col gap-3">
                <label htmlFor="quiz-text-input" className="text-xs font-medium text-[var(--text-secondary)]">
                  Question and answer choices
                </label>
                <textarea
                  id="quiz-text-input"
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleSolveText();
                    }
                  }}
                  placeholder={"Paste or type a quiz question and choices...\nExample:\nWhich planet has the most moons?\nA) Jupiter  B) Saturn  C) Uranus  D) Neptune"}
                  className="flex-1 min-h-[240px] w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:bg-[var(--bg-surface)] resize-none"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-[var(--text-muted)]">Press Ctrl+Enter to solve</span>
                  <button
                    type="button"
                    onClick={() => void handleSolveText()}
                    disabled={!questionText.trim() || isSolving}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                    Solve Immediately
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Instant Answer Readout */}
          <div className="lg:col-span-6 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-5">
            {errorMessage ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-3">
                <p className="font-display text-base font-semibold text-[var(--danger-text)]">
                  Could not solve this frame
                </p>
                <p className="text-sm text-[var(--text-secondary)] max-w-md">{errorMessage}</p>
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  className="px-4 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            ) : !parsedAnswer && !isSolving ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-4">
                <div className="w-12 h-12 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] font-display text-lg font-bold">
                  Q{ladderStep}
                </div>
                <div className="space-y-1 max-w-sm">
                  <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                    Ready for Question {ladderStep} of 5
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Paste a screenshot with Ctrl+V, share your split screen, use your rear camera, or try a sample question.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleLoadSample()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                  Try Sample Quiz
                </button>
              </div>
            ) : (
              <div className="flex-1 flex flex-col gap-5">
                {/* Answer Hero Callout */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>Question {ladderStep} of 5</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {speedMode === "rapid"
                          ? "Rapid A/B/C/D"
                          : speedMode === "turbo"
                          ? "Full"
                          : "Deep check"}
                      </span>
                      {(firstTokenMs !== null || isSolving) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                            {finalLatencyMs !== null
                              ? `${(finalLatencyMs / 1000).toFixed(2)}s total`
                              : isSolving
                              ? `${(elapsedMs / 1000).toFixed(1)}s`
                              : firstTokenMs !== null
                              ? `${(firstTokenMs / 1000).toFixed(2)}s`
                              : ""}
                          </span>
                        </>
                      )}
                    </div>

                    {parsedAnswer && (
                      <span
                        className={`font-semibold ${
                          parsedAnswer.confidence === "High"
                            ? "text-[var(--accent-text)]"
                            : parsedAnswer.confidence === "Medium"
                            ? "text-[var(--warn-text)]"
                            : "text-[var(--danger-text)]"
                        }`}
                      >
                        {parsedAnswer.confidence} confidence
                      </span>
                    )}
                  </div>

                  {parsedAnswer?.answerText ? (
                    <div className="flex items-start gap-4 pt-1">
                      {parsedAnswer.letter &&
                        parsedAnswer.letter !== "-" &&
                        parsedAnswer.letter !== "NONE" && (
                          <div className="w-14 h-14 shrink-0 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-display text-2xl font-extrabold flex items-center justify-center tabular-nums">
                            {parsedAnswer.letter}
                          </div>
                        )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] break-words">
                          {parsedAnswer.answerText}
                        </p>
                        {firstTokenMs !== null && (
                          <p className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                            Answer appeared in {(firstTokenMs / 1000).toFixed(2)}s
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 py-3">
                      <div className="w-14 h-14 rounded-xl bg-[var(--bg-subtle)] shrink-0" />
                      <div className="space-y-2 flex-1">
                        <div className="h-6 bg-[var(--bg-subtle)] rounded w-3/4" />
                        <p className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                          Reading frame... {(elapsedMs / 1000).toFixed(1)}s
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Transcribed Question & Highlighted Options */}
                {parsedAnswer?.question && (
                  <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
                    <p className="text-sm font-medium text-[var(--text-primary)] leading-relaxed">
                      {parsedAnswer.question}
                    </p>

                    {parsedAnswer.options.length > 0 && (
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {parsedAnswer.options.map((opt, idx) => {
                          const matched = isAnswerOptionMatch(opt, parsedAnswer);
                          return (
                            <li
                              key={`${idx}-${opt}`}
                              className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                                matched
                                  ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--text-primary)] font-semibold"
                                  : "bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                              }`}
                            >
                              <span className="truncate">{opt}</span>
                              {matched && (
                                <span className="text-[var(--accent-text)] font-semibold shrink-0">
                                  Correct
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}

                {/* Verification Reason & Grounding Links */}
                {(parsedAnswer?.reason || sources.length > 0) && (
                  <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2">
                    {parsedAnswer?.reason && (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {parsedAnswer.reason}
                      </p>
                    )}
                    {sources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                        <span className="text-[var(--text-muted)] font-medium">Sources:</span>
                        {sources.slice(0, 3).map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[var(--accent-text)] hover:underline truncate max-w-[220px]"
                          >
                            {src.title || src.url}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Footer Actions on Answer Panel */}
                {parsedAnswer?.answerText && (
                  <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 mt-auto">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyAnswer}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {copiedAnswer ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            Copy Answer
                          </>
                        )}
                      </button>

                      {!parsedAnswer.reason && lastPayloadRef.current && !isSolving && (
                        <button
                          type="button"
                          onClick={() => {
                            if (lastPayloadRef.current) {
                              void executeSolve(lastPayloadRef.current, "turbo");
                            }
                          }}
                          className="px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Show Reason
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setLadderStep((prev) => (prev >= 5 ? 1 : prev + 1))
                      }
                      className="px-4 py-2 text-xs font-semibold bg-[var(--btn-strong)] text-[var(--btn-strong-fg)] hover:bg-[var(--btn-strong-hover)] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {ladderStep >= 5 ? "Finish & Start Q1" : `Next Question (Q${ladderStep + 1})`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Multi-Aspect Sample Quiz Practice Deck & Speed Drill */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  Practice Sample Quizzes ({SAMPLE_QUIZZES.length} Questions Across 7 Aspects)
                </h2>
                {drillStats && (
                  <span className="text-xs font-mono tabular-nums text-[var(--accent-text)] font-semibold">
                    · Drill {drillStats.completed}/{drillStats.total} · {drillStats.correct}/{drillStats.completed} matched · {(drillStats.avgMs / 1000).toFixed(2)}s avg
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Test speed and accuracy across different topics, light/dark card layouts, and choice formats.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleLoadSample()}
                disabled={isSolving || drillRunning}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                Next Sample
              </button>
              <button
                type="button"
                onClick={() => void handleRunSpeedDrill()}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  drillRunning
                    ? "bg-[var(--btn-strong)] text-[var(--btn-strong-fg)] hover:bg-[var(--btn-strong-hover)]"
                    : "bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                }`}
              >
                {drillRunning ? (
                  <>
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                    Stop Drill
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    Run 5-Quiz Speed Drill
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Aspect Filter Tabs */}
          <div className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg overflow-x-auto">
            {(["All", ...QUIZ_ASPECTS] as const).map((aspect) => (
              <button
                key={aspect}
                type="button"
                onClick={() => {
                  setSelectedAspect(aspect);
                  setSampleCursor(0);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedAspect === aspect
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {aspect}
              </button>
            ))}
          </div>

          {/* Sample Question Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(selectedAspect === "All"
              ? QUIZ_ASPECTS.map((asp) => SAMPLE_QUIZZES.find((q) => q.aspect === asp)!).concat(
                  SAMPLE_QUIZZES[1]
                )
              : filteredSamples
            ).map((sample) => (
              <button
                key={sample.id}
                type="button"
                disabled={drillRunning}
                onClick={() => void handleLoadSample(sample)}
                className="text-left p-3.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] hover:border-[var(--accent-border)] disabled:opacity-50 transition-colors flex flex-col justify-between gap-2.5 cursor-pointer"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                    <span className="font-semibold text-[var(--accent-text)]">{sample.aspect}</span>
                    <span className="font-mono capitalize">{sample.layoutStyle ?? "dark"} card</span>
                  </div>
                  <p className="text-xs font-medium text-[var(--text-primary)] line-clamp-2 leading-relaxed">
                    {sample.question}
                  </p>
                </div>
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Test in {speedMode === "rapid" ? "Rapid" : speedMode === "turbo" ? "Full" : "Deep Check"}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Recent Solved History Table */}
        <section
          ref={historySectionRef}
          className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                Recent Solved Questions
              </h2>
              <span className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                {history.length} saved
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="search"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
                placeholder="Filter history..."
                aria-label="Filter solved questions"
                className="px-3 py-1.5 text-xs border border-[var(--border-subtle)] rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] w-44 sm:w-56"
              />
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--danger-text)] border border-[var(--border-subtle)] rounded-lg hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-[var(--text-muted)]">
              {history.length === 0
                ? "Solved questions from this session will appear here for quick review."
                : "No solved questions match your filter."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-xs font-medium text-[var(--text-muted)] bg-[var(--bg-subtle)]">
                    <th className="py-2.5 px-5">Question</th>
                    <th className="py-2.5 px-4">Answer</th>
                    <th className="py-2.5 px-4">Source</th>
                    <th className="py-2.5 px-5 text-right">Speed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] text-sm">
                  {filteredHistory.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => {
                        setParsedAnswer(item.parsed);
                        setSources(item.sources);
                        setFinalLatencyMs(item.latencyMs);
                        setFirstTokenMs(null);
                        setErrorMessage(null);
                      }}
                      className="hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-5 max-w-md truncate text-[var(--text-primary)] font-medium">
                        {item.parsed.question || "Rapid choice snap"}
                      </td>
                      <td className="py-3 px-4 text-[var(--accent-text)] font-semibold whitespace-nowrap">
                        {item.parsed.letter && item.parsed.letter !== "-"
                          ? `${item.parsed.letter}) ${item.parsed.answerText}`
                          : item.parsed.answerText}
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--text-muted)] capitalize whitespace-nowrap">
                        {item.source}
                      </td>
                      <td className="py-3 px-5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                        {(item.latencyMs / 1000).toFixed(2)}s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
