"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { platformCookie, platformFetch, platformRequest } from "./request";

type FormState = { error?: string; saved?: string };
const cookieOptions = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV === "production",
  path: "/platform",
} as const;

export async function signIn(_: string, data: FormData): Promise<string> {
  const username = data.get("username");
  const password = data.get("password");
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    !username ||
    !password ||
    username.length > 64 ||
    password.length > 256
  )
    return "Enter your platform login ID and password.";

  const response = await platformFetch("/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (response?.status === 400 || response?.status === 401)
    return "Invalid platform login ID or password.";
  if (!response?.ok) return "Platform sign-in is temporarily unavailable.";
  const { token, expiresIn } = await response.json();
  (await cookies()).set(platformCookie, token, {
    ...cookieOptions,
    maxAge: expiresIn,
  });
  redirect("/platform");
}

export async function signOut() {
  const token = (await cookies()).get(platformCookie)?.value;
  if (token) {
    const response = await platformFetch("/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response?.ok && response?.status !== 401)
      throw new Error("Unable to sign out. Try again.");
  }
  (await cookies()).set(platformCookie, "", { ...cookieOptions, maxAge: 0 });
  redirect("/platform/login");
}

export async function onboardRestaurant(
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const response = await platformRequest("/restaurants", "POST", {
    name: data.get("name"),
    username: data.get("username"),
    password: data.get("password"),
  });
  if (response?.status === 409)
    return { error: "That manager login ID is already in use." };
  if (response?.status === 400)
    return { error: "Check the restaurant name, login ID and password." };
  if (!response?.ok)
    return { error: "Restaurant onboarding is temporarily unavailable." };
  revalidatePath("/platform");
  return { saved: "Restaurant created." };
}

export async function createPlan(
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const limit = data.get("monthlyTokenLimit");
  if (
    typeof limit !== "string" ||
    !/^\d+$/u.test(limit) ||
    Number(limit) > 1000000000
  )
    return {
      error: "Enter a monthly token allowance between 0 and 1,000,000,000.",
    };
  const response = await platformRequest("/plans", "POST", {
    name: data.get("name"),
    monthlyTokenLimit: Number(limit),
  });
  if (response?.status === 409)
    return { error: "That plan name is already in use." };
  if (response?.status === 400) return { error: "Enter a plan name." };
  if (!response?.ok) return { error: "Unable to create the plan. Try again." };
  revalidatePath("/platform");
  return { saved: "Plan created." };
}

export async function saveSubscription(
  _: FormState,
  data: FormData,
): Promise<FormState> {
  const id = data.get("outlet");
  const revision = data.get("revision");
  if (
    typeof id !== "string" ||
    !/^[0-9a-f-]{36}$/u.test(id) ||
    typeof revision !== "string" ||
    !/^\d+$/u.test(revision)
  )
    return { error: "Reload the restaurant and try again." };
  const response = await platformRequest(
    `/restaurants/${id}/subscription`,
    "PUT",
    {
      planId: data.get("planId") || null,
      aiPaused: data.get("aiAccess") === "paused",
      revision: Number(revision),
    },
  );
  if (response?.status === 409)
    return { error: "The subscription changed. Reload and try again." };
  if (!response?.ok)
    return { error: "Unable to update the subscription. Try again." };
  revalidatePath("/platform");
  return { saved: "Subscription saved." };
}
