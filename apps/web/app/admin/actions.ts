"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminCookie, identityUrl, sessionToken } from "./session";

export async function signIn(
  _previous: string,
  data: FormData,
): Promise<string> {
  const username = data.get("username");
  const password = data.get("password");
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    username.length > 64 ||
    password.length > 256 ||
    !username ||
    !password
  ) {
    return "Enter your login ID and password.";
  }

  let response: Response;
  try {
    response = await fetch(identityUrl("login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return "Sign-in is temporarily unavailable.";
  }
  if (response.status === 400 || response.status === 401)
    return "Invalid login ID or password.";
  if (!response.ok) return "Sign-in is temporarily unavailable.";

  const { token, expiresIn } = await response.json();
  (await cookies()).set(adminCookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/admin",
    maxAge: expiresIn,
  });
  redirect("/admin");
}

export async function signOut(): Promise<void> {
  const token = await sessionToken();
  if (token) {
    const response = await fetch(identityUrl("logout"), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Unable to sign out. Try again.");
  }
  (await cookies()).set(adminCookie, "", { path: "/admin", maxAge: 0 });
  redirect("/admin/login");
}
