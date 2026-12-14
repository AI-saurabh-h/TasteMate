import { redirect } from "next/navigation";
import { signOut } from "./actions";
import styles from "./admin.module.css";
import { identityUrl, sessionToken } from "./session";

export default async function OutletAdmin() {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");

  let response: Response | undefined;
  try {
    response = await fetch(identityUrl("scope"), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // Keep the user's session while the API is temporarily unavailable.
  }
  if (response?.status === 401) redirect("/admin/login");
  if (!response?.ok) {
    return (
      <main className={styles.shell}>
        <section className={styles.panel}>
          <h1>Restaurant admin</h1>
          <p role="status">The admin service is temporarily unavailable.</p>
        </section>
      </main>
    );
  }

  const { outletName }: { outletName: string } = await response.json();
  return (
    <main className={styles.shell}>
      <section className={styles.panel}>
        <h1>{outletName}</h1>
        <p>
          <a href="/admin/catalogue">Edit menu draft</a>
        </p>
        <p>
          <a href="/admin/dish-details">Edit dish details</a>
        </p>
        <p>
          <a href="/admin/dish-media">Edit dish photos and videos</a>
        </p>
        <p>
          <a href="/admin/menu-import">Import menu</a>
        </p>
        <p>
          <a href="/admin/menu-publication">Publish menu</a>
        </p>
        <p>
          <a href="/admin/menu-qr">Menu QR code</a>
        </p>
        {process.env.VOICE_PREVIEW_TOKEN && (
          <p>
            <a href="/admin/voice-test">Test menu voice</a>
          </p>
        )}
        <p>
          <a href="/admin/menu-availability">Dish availability</a>
        </p>
        <form action={signOut}>
          <button>Sign out</button>
        </form>
      </section>
    </main>
  );
}
