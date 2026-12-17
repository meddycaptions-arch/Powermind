export type QuizAspect =
  | "General"
  | "Science"
  | "History"
  | "Math & Logic"
  | "Sports"
  | "Tech & Business"
  | "Africa & World";

export const QUIZ_ASPECTS: QuizAspect[] = [
  "General",
  "Science",
  "History",
  "Math & Logic",
  "Sports",
  "Tech & Business",
  "Africa & World",
];

export interface SampleQuizItem {
  id: string;
  aspect: QuizAspect;
  question: string;
  options: [string, string, string, string];
  correctLetter: "A" | "B" | "C" | "D";
  layoutStyle?: "dark" | "light" | "grid";
}

export const SAMPLE_QUIZZES: SampleQuizItem[] = [
  // General
  {
    id: "gen-1",
    aspect: "General",
    question: "Which river is the longest in Africa and flows northward into the Mediterranean Sea?",
    options: ["A) Congo River", "B) Zambezi River", "C) Nile River", "D) Niger River"],
    correctLetter: "C",
    layoutStyle: "dark",
  },
  {
    id: "gen-2",
    aspect: "General",
    question: "What is the capital city of Australia?",
    options: ["A) Sydney", "B) Canberra", "C) Melbourne", "D) Brisbane"],
    correctLetter: "B",
    layoutStyle: "light",
  },
  {
    id: "gen-3",
    aspect: "General",
    question: "Which musical instrument traditionally has 88 black and white keys?",
    options: ["A) Harpsichord", "B) Accordion", "C) Synthesizer", "D) Piano"],
    correctLetter: "D",
    layoutStyle: "grid",
  },
  {
    id: "gen-4",
    aspect: "General",
    question: "How many continents are there on Earth in the standard seven-continent model?",
    options: ["A) Seven", "B) Five", "C) Six", "D) Eight"],
    correctLetter: "A",
    layoutStyle: "dark",
  },

  // Science
  {
    id: "sci-1",
    aspect: "Science",
    question: "Which gas makes up roughly 78% of Earth's atmosphere?",
    options: ["A) Oxygen", "B) Nitrogen", "C) Argon", "D) Carbon Dioxide"],
    correctLetter: "B",
    layoutStyle: "light",
  },
  {
    id: "sci-2",
    aspect: "Science",
    question: "What is the chemical symbol for gold on the periodic table?",
    options: ["A) Gd", "B) Ag", "C) Au", "D) Go"],
    correctLetter: "C",
    layoutStyle: "grid",
  },
  {
    id: "sci-3",
    aspect: "Science",
    question: "Which planet in our solar system currently has the most confirmed moons?",
    options: ["A) Jupiter", "B) Saturn", "C) Uranus", "D) Neptune"],
    correctLetter: "B",
    layoutStyle: "dark",
  },
  {
    id: "sci-4",
    aspect: "Science",
    question: "What part of a plant cell performs photosynthesis using chlorophyll?",
    options: ["A) Chloroplast", "B) Mitochondrion", "C) Ribosome", "D) Nucleus"],
    correctLetter: "A",
    layoutStyle: "light",
  },

  // History
  {
    id: "his-1",
    aspect: "History",
    question: "In which year did humans first walk on the Moon during the Apollo 11 mission?",
    options: ["A) 1965", "B) 1967", "C) 1969", "D) 1972"],
    correctLetter: "C",
    layoutStyle: "dark",
  },
  {
    id: "his-2",
    aspect: "History",
    question: "Which ancient civilization built Machu Picchu in the Andes Mountains?",
    options: ["A) Maya", "B) Aztec", "C) Olmec", "D) Inca"],
    correctLetter: "D",
    layoutStyle: "light",
  },
  {
    id: "his-3",
    aspect: "History",
    question: "Who served as the first President of the United States?",
    options: ["A) George Washington", "B) Thomas Jefferson", "C) John Adams", "D) Benjamin Franklin"],
    correctLetter: "A",
    layoutStyle: "grid",
  },
  {
    id: "his-4",
    aspect: "History",
    question: "Who pioneered movable metal-type printing in Europe around 1440?",
    options: ["A) Leonardo da Vinci", "B) Johannes Gutenberg", "C) Galileo Galilei", "D) Isaac Newton"],
    correctLetter: "B",
    layoutStyle: "dark",
  },

  // Math & Logic
  {
    id: "math-1",
    aspect: "Math & Logic",
    question: "What is 15% of 200?",
    options: ["A) 20", "B) 25", "C) 30", "D) 35"],
    correctLetter: "C",
    layoutStyle: "grid",
  },
  {
    id: "math-2",
    aspect: "Math & Logic",
    question: "What is the next number in the sequence: 2, 6, 12, 20, 30, ...?",
    options: ["A) 38", "B) 42", "C) 40", "D) 44"],
    correctLetter: "B",
    layoutStyle: "dark",
  },
  {
    id: "math-3",
    aspect: "Math & Logic",
    question: "If a train travels steadily at 90 km/h, how far does it travel in 40 minutes?",
    options: ["A) 45 km", "B) 50 km", "C) 55 km", "D) 60 km"],
    correctLetter: "D",
    layoutStyle: "light",
  },
  {
    id: "math-4",
    aspect: "Math & Logic",
    question: "What is the square root of 144?",
    options: ["A) 12", "B) 11", "C) 13", "D) 14"],
    correctLetter: "A",
    layoutStyle: "grid",
  },

  // Sports
  {
    id: "spt-1",
    aspect: "Sports",
    question: "Which national team won the 2022 FIFA Men's World Cup?",
    options: ["A) France", "B) Brazil", "C) Croatia", "D) Argentina"],
    correctLetter: "D",
    layoutStyle: "dark",
  },
  {
    id: "spt-2",
    aspect: "Sports",
    question: "How many players are on a standard basketball team on the court at one time?",
    options: ["A) 4", "B) 5", "C) 6", "D) 7"],
    correctLetter: "B",
    layoutStyle: "light",
  },
  {
    id: "spt-3",
    aspect: "Sports",
    question: "In standard tennis scoring, which point comes immediately after 30?",
    options: ["A) 35", "B) 45", "C) 40", "D) Deuce"],
    correctLetter: "C",
    layoutStyle: "grid",
  },
  {
    id: "spt-4",
    aspect: "Sports",
    question: "Which city hosted the 2024 Summer Olympic Games?",
    options: ["A) Paris", "B) Tokyo", "C) Los Angeles", "D) London"],
    correctLetter: "A",
    layoutStyle: "dark",
  },

  // Tech & Business
  {
    id: "tech-1",
    aspect: "Tech & Business",
    question: "In web technology, what does HTTP stand for?",
    options: [
      "A) High Transmission Text Protocol",
      "B) Hypertext Transfer Protocol",
      "C) Host Transport Tracking Path",
      "D) Hybrid Terminal Text Process",
    ],
    correctLetter: "B",
    layoutStyle: "light",
  },
  {
    id: "tech-2",
    aspect: "Tech & Business",
    question: "How many bits make up one standard byte?",
    options: ["A) 4", "B) 6", "C) 8", "D) 16"],
    correctLetter: "C",
    layoutStyle: "dark",
  },
  {
    id: "tech-3",
    aspect: "Tech & Business",
    question: "Which currency uses the symbol ¥ among the options below?",
    options: ["A) Japanese Yen", "B) South Korean Won", "C) Swiss Franc", "D) Indian Rupee"],
    correctLetter: "A",
    layoutStyle: "grid",
  },
  {
    id: "tech-4",
    aspect: "Tech & Business",
    question: "What does CPU stand for in computer hardware?",
    options: [
      "A) Core Program Utility",
      "B) Computer Power Unit",
      "C) Central Peripheral User",
      "D) Central Processing Unit",
    ],
    correctLetter: "D",
    layoutStyle: "light",
  },

  // Africa & World
  {
    id: "afr-1",
    aspect: "Africa & World",
    question: "Which country is home to Mount Kilimanjaro, Africa's highest mountain?",
    options: ["A) Kenya", "B) Tanzania", "C) Uganda", "D) Ethiopia"],
    correctLetter: "B",
    layoutStyle: "dark",
  },
  {
    id: "afr-2",
    aspect: "Africa & World",
    question: "What is the capital city of Kenya?",
    options: ["A) Mombasa", "B) Kisumu", "C) Nairobi", "D) Kampala"],
    correctLetter: "C",
    layoutStyle: "grid",
  },
  {
    id: "afr-3",
    aspect: "Africa & World",
    question: "Addis Ababa is the capital city of which African nation?",
    options: ["A) Ethiopia", "B) Rwanda", "C) Ghana", "D) Senegal"],
    correctLetter: "A",
    layoutStyle: "light",
  },
  {
    id: "afr-4",
    aspect: "Africa & World",
    question: "Which ocean borders the eastern coastline of Africa?",
    options: ["A) Atlantic Ocean", "B) Pacific Ocean", "C) Arctic Ocean", "D) Indian Ocean"],
    correctLetter: "D",
    layoutStyle: "dark",
  },
];

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function renderSampleQuizBlob(
  sample: SampleQuizItem,
  headerLabel = "PRACTICE QUESTION"
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 560;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Canvas unavailable"));
      return;
    }

    const isLight = sample.layoutStyle === "light";
    const isGrid = sample.layoutStyle === "grid";

    ctx.fillStyle = isLight ? "#F1F5F9" : "#0F172A";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = isLight ? "#FFFFFF" : "#1E293B";
    ctx.beginPath();
    ctx.roundRect(44, 38, 812, 484, 20);
    ctx.fill();

    if (isLight) {
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.fillStyle = isLight ? "#047857" : "#10B981";
    ctx.font = "600 17px sans-serif";
    ctx.fillText(
      `${headerLabel}  ·  ${sample.aspect.toUpperCase()}`,
      82,
      90
    );

    ctx.fillStyle = isLight ? "#0F172A" : "#F8FAFC";
    ctx.font = "700 28px sans-serif";
    const qLines = wrapCanvasText(ctx, sample.question, 736).slice(0, 3);
    qLines.forEach((line, i) => {
      ctx.fillText(line, 82, 146 + i * 40);
    });

    const startY = 266;
    if (isGrid) {
      sample.options.forEach((choice, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = 82 + col * 376;
        const y = startY + row * 94;
        ctx.fillStyle = isLight ? "#F8FAFC" : "#334155";
        ctx.beginPath();
        ctx.roundRect(x, y, 360, 72, 12);
        ctx.fill();

        ctx.fillStyle = isLight ? "#1E293B" : "#F1F5F9";
        ctx.font = "600 20px sans-serif";
        ctx.fillText(choice, x + 22, y + 43, 316);
      });
    } else {
      sample.options.forEach((choice, idx) => {
        const y = 248 + idx * 62;
        ctx.fillStyle = isLight ? "#F8FAFC" : "#334155";
        ctx.beginPath();
        ctx.roundRect(82, y, 736, 48, 10);
        ctx.fill();

        if (isLight) {
          ctx.strokeStyle = "#E2E8F0";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        ctx.fillStyle = isLight ? "#1E293B" : "#F1F5F9";
        ctx.font = "600 21px sans-serif";
        ctx.fillText(choice, 104, y + 31, 692);
      });
    }

    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to encode sample quiz image"));
      },
      "image/jpeg",
      0.9
    );
  });
}
