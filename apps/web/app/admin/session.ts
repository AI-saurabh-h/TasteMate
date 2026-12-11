import { cookies } from "next/headers";

export const adminCookie = "tastemate_outlet_session";

export function identityUrl(endpoint: "login" | "scope" | "logout") {
  const origin = process.env.API_ORIGIN || "http://127.0.0.1:3001";
  return new URL(`/v1/identity/${endpoint}`, origin);
}

export async function sessionToken() {
  return (await cookies()).get(adminCookie)?.value;
}
