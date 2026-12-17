import { Request, Response } from "express";
import { z } from "zod";
import { GeminiProvider } from "../providers/gemini.provider";
import { answerQuestionStream } from "../services/answer.service";

const askQuestionSchema = z.object({
  question: z.string().trim().min(1, "Question cannot be empty.").max(2000),
});

const defaultGeminiProvider = new GeminiProvider();

function sendSSE(res: Response, event: string, payload: unknown): void {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export async function askQuestion(req: Request, res: Response): Promise<void> {
  const parsed = askQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? "Invalid question payload.",
    });
    return;
  }

  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  res.flushHeaders();

  const abortController = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      abortController.abort(new Error("Client disconnected"));
    }
  };
  res.on("close", onClose);

  try {
    await answerQuestionStream(
      parsed.data.question,
      {
        embeddingProvider: defaultGeminiProvider,
        llmProvider: defaultGeminiProvider,
      },
      (event, payload) => sendSSE(res, event, payload),
      abortController.signal
    );
  } catch (err) {
    if (!abortController.signal.aborted) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "The AI provider is temporarily unavailable.";
      console.error("Question streaming failed:", message);
      sendSSE(res, "error", { message });
    }
  } finally {
    res.off("close", onClose);
    if (!res.writableEnded) {
      res.end();
    }
  }
}
