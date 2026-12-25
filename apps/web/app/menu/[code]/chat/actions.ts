"use server";

import { sentences } from "./sentences";
import { cookies } from "next/headers";
import { type MenuLocale, qrCodePattern } from "../../guest-data";
import {
  chatRequest,
  cookieScope,
  type GuestChatReply,
  type GuestSession,
  reviewCookie,
  sessionCookie,
  type StartedGuestSession,
} from "./request";

export async function startChat(
  code: string,
  locale: MenuLocale,
  consent: boolean,
) {
  if (!qrCodePattern.test(code)) return { status: 404 };
  const jar = await cookies();
  if (jar.has(sessionCookie)) {
    const existing = await chatRequest(code);
    if (existing.ok) {
      const session: GuestSession = await existing.json();
      return { status: 200, session, hasReview: jar.has(reviewCookie) };
    }
    if (existing.status >= 500) return { status: existing.status };
  }
  if (consent && jar.has(reviewCookie)) return { status: 409 };
  const response = await chatRequest(code, "", "POST", {
    locale,
    notice: "v1",
    consent,
  });
  if (!response.ok) return { status: response.status };
  const { token, deletionToken, session }: StartedGuestSession =
    await response.json();
  jar.set(sessionCookie, token, {
    ...cookieScope(code),
    expires: new Date(session.expiresAt),
  });
  if (deletionToken)
    jar.set(reviewCookie, deletionToken, {
      ...cookieScope(code),
      maxAge: 14 * 24 * 60 * 60,
    });
  return { status: response.status, session, hasReview: jar.has(reviewCookie) };
}

async function spokenReply(reply: string, locale?: MenuLocale) {
  const token = process.env.RECOMMENDATION_WORKLOAD_TOKEN;
  if (!token || process.env.VOICE_ENABLED !== "true" || reply.length > 750)
    return;
  try {
    const response = await fetch(
      new URL(
        "/internal/waiter-speech",
        process.env.AI_ORIGIN || "http://127.0.0.1:3002",
      ),
      {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: {
          "Content-Type": "application/json",
          "x-recommendation-token": token,
        },
        body: JSON.stringify({ reply, locale }),
      },
    );
    if (response.ok && response.headers.get("content-type") === "audio/mpeg") {
      return Buffer.from(await response.arrayBuffer()).toString("base64");
    }
  } catch {
    return undefined;
  }
}

export async function sendQuestion(
  code: string,
  message: string,
  voice = false,
  replyLocale?: MenuLocale,
) {
  if (!message.trim() || message.length > 500) return { status: 400 };
  const response = await chatRequest(code, "/turn", "POST", {
    message,
    replyLocale,
  });
  if (!response.ok) return { status: response.status };
  const { reply, cards }: GuestChatReply = await response.json();
  const audio =
    voice === true && reply ? await spokenReply(reply, replyLocale) : undefined;
  return { status: 200, reply, cards, audio };
}

// React streams these events over the existing authenticated server action.
// Raw model tokens must stay private until the menu checks have completed.
export async function streamQuestion(
  code: string,
  message: string,
  locale: MenuLocale,
) {
  return new ReadableStream<{
    status: number;
    sentence?: string;
    cards?: GuestChatReply["cards"];
  }>({
    async start(controller) {
      controller.enqueue({ status: 102 });
      const answer = await sendQuestion(code, message, false, locale);
      if (!answer.reply) {
        controller.enqueue({ status: answer.status });
      } else {
        for (const sentence of sentences(answer.reply))
          controller.enqueue({ status: 200, sentence });
        controller.enqueue({ status: 200, cards: answer.cards });
      }
      controller.close();
    },
  });
}

export async function endChat(code: string) {
  if (!qrCodePattern.test(code)) return { status: 404 };
  const response = await chatRequest(code, "", "DELETE");
  if (response.ok)
    (await cookies()).set(sessionCookie, "", {
      ...cookieScope(code),
      maxAge: 0,
    });
  return { status: response.status };
}

export async function eraseReview(code: string) {
  if (!qrCodePattern.test(code)) return { status: 404 };
  const response = await chatRequest(code, "/review", "DELETE");
  if (response.ok)
    (await cookies()).set(reviewCookie, "", {
      ...cookieScope(code),
      maxAge: 0,
    });
  return { status: response.status };
}

export async function transcribeSpeech(
  code: string,
  form: FormData,
  locale: "mr" | "hi",
) {
  if (locale !== "mr" && locale !== "hi") return "";
  const token = process.env.RECOMMENDATION_WORKLOAD_TOKEN;
  if (
    !token ||
    process.env.VOICE_ENABLED !== "true" ||
    !qrCodePattern.test(code)
  )
    return "";
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size < 500 || audio.size > 700000)
    return "";
  const kind = audio.type.split(";")[0].split("/")[1];
  if ((kind !== "webm" && kind !== "mp4") || !(await chatRequest(code)).ok)
    return "";
  const response = await fetch(
    new URL(
      "/internal/waiter-transcript?kind=" + kind + "&locale=" + locale,
      process.env.AI_ORIGIN || "http://127.0.0.1:3002",
    ),
    {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "application/octet-stream",
        "x-recommendation-token": token,
      },
      body: await audio.arrayBuffer(),
    },
  );
  if (!response.ok) return "";
  const data = await response.json();
  return typeof data.text === "string" ? data.text : "";
}
