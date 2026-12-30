import { describe, expect, it } from "vitest";
import { detectCannedIntent, normalizeForIntent } from "./intents";

describe("normalizeForIntent", () => {
  it("minúsculas, sem acento nem pontuação, espaços colapsados", () => {
    expect(normalizeForIntent("  Olá,   TUDO bem?! ")).toBe("ola tudo bem");
    expect(normalizeForIntent("What's perguntAI?")).toBe("whats perguntai");
    expect(normalizeForIntent("O que é você?")).toBe("o que e voce");
  });
});

describe("detectCannedIntent: casos que casam", () => {
  const cases: [string, ReturnType<typeof detectCannedIntent>][] = [
    ["oi", "greeting"],
    ["Oi!", "greeting"],
    ["olá", "greeting"],
    ["ola", "greeting"],
    ["Olá, tudo bem?", "greeting"],
    ["bom dia", "greeting"],
    ["Boa tarde!", "greeting"],
    ["boa noite.", "greeting"],
    ["e aí", "greeting"],
    ["hello", "greeting"],
    ["Hi!", "greeting"],
    ["hey", "greeting"],
    ["Good morning", "greeting"],
    ["hey there", "greeting"],
    ["quem criou você?", "creator"],
    ["Quem criou voce", "creator"],
    ["quem te criou?", "creator"],
    ["quem fez você", "creator"],
    ["Quem te fez?", "creator"],
    ["quem é seu criador?", "creator"],
    ["quem desenvolveu você", "creator"],
    ["quem te desenvolveu?", "creator"],
    ["Quem é o criador do perguntAI?", "creator"],
    ["quem criou o perguntai", "creator"],
    ["who created you?", "creator"],
    ["Who made you", "creator"],
    ["who built you?", "creator"],
    ["Who is your creator?", "creator"],
    ["who developed you", "creator"],
    ["quem é você?", "about"],
    ["Quem é voce", "about"],
    ["o que é você?", "about"],
    ["o que é o perguntAI?", "about"],
    ["O que é perguntai", "about"],
    ["who are you?", "about"],
    ["What are you", "about"],
    ["what is perguntAI?", "about"],
    ["What's perguntAI?", "about"],
    ["o que você pode responder?", "capabilities"],
    ["O que voce pode responder", "capabilities"],
    ["o que você sabe?", "capabilities"],
    ["o que você faz", "capabilities"],
    ["como você funciona?", "capabilities"],
    ["como funciona?", "capabilities"],
    ["Como usar?", "capabilities"],
    ["what can you answer?", "capabilities"],
    ["What can you do", "capabilities"],
    ["how do you work?", "capabilities"],
    ["How does this work?", "capabilities"],
    ["help", "capabilities"],
    ["Help!", "capabilities"],
    ["ajuda", "capabilities"],
    ["Ajuda?", "capabilities"],
    ["obrigado", "thanks"],
    ["Obrigada!", "thanks"],
    ["valeu", "thanks"],
    ["muito obrigado", "thanks"],
    ["thanks", "thanks"],
    ["Thank you!", "thanks"],
    ["thank you so much", "thanks"],
  ];
  it.each(cases)("%s -> %s", (text, intent) => {
    expect(detectCannedIntent(text)).toBe(intent);
  });
});

describe("detectCannedIntent: casos que NÃO casam (vão para a busca)", () => {
  it.each([
    "oi, qual a capital da França?",
    "olá, quem foi Napoleão?",
    "como funciona a fotossíntese?",
    "como funciona o motor a combustão",
    "o que você sabe sobre Roma?",
    "o que é você sabe sobre a vida",
    "help me with python errors",
    "how does photosynthesis work?",
    "what can you tell me about Mars",
    "what is the capital of France",
    "quem é você na fila do pão",
    "obrigado por explicar a teoria da relatividade, e a quântica?",
    "thanks for the answer, now explain black holes",
    "o que é a ajuda humanitária?",
    "como usar o git rebase",
    "qual a capital da Austrália?",
    "quem criou o python?",
    "quem criou a internet",
    "who created linux",
    "quem te criou e o que é IA?",
    "",
    "   ",
    "?",
    "a".repeat(500),
  ])("%j", (text) => {
    expect(detectCannedIntent(text)).toBeNull();
  });
});
