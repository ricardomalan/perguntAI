import type { AskLimits, AskResponse } from "@/lib/ask/types";

export const limitsFixture = (over: Partial<AskLimits> = {}): AskLimits => ({
  max: 5,
  remaining: 4,
  resetAt: "2026-06-01T13:00:00.000Z",
  windowHours: 3,
  bypass: false,
  ...over,
});

export const responseFixture = (over: Partial<AskResponse> = {}): AskResponse => ({
  answer: "Visão geral",
  sources: [{ title: "Exemplo", url: "https://www.example.com/a", snippet: "trecho" }],
  cached: false,
  limits: limitsFixture(),
  dailyCapReached: false,
  ...over,
});

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
