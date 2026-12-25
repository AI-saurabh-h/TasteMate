import Link from "next/link";
import { redirect } from "next/navigation";
import { signOut } from "./actions";
import styles from "./admin.module.css";
import dashboard from "./dashboard.module.css";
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
    <main className={dashboard.shell}>
      <header className={dashboard.header}>
        <div>
          <p>Restaurant admin</p>
          <h1>{outletName}</h1>
        </div>
        <form action={signOut}>
          <button>Sign out</button>
        </form>
      </header>
      <section aria-labelledby="daily-actions">
        <h2 id="daily-actions">Menu and service</h2>
        <div className={dashboard.actions}>
          <Link href="/admin/catalogue">
            <strong>Edit menu draft</strong>
            <span>Change dish names and prices</span>
          </Link>
          <Link href="/admin/menu-publication">
            <strong>Publish menu</strong>
            <span>Review changes before guests see them</span>
          </Link>
          <Link href="/admin/menu-availability">
            <strong>Dish availability</strong>
            <span>Mark a dish sold out or change its hours</span>
          </Link>
          <Link href="/admin/menu-qr">
            <strong>Menu QR code</strong>
            <span>Open or print the guest menu</span>
          </Link>
        </div>
      </section>
      <div className={dashboard.details}>
        <section aria-labelledby="menu-setup">
          <h2 id="menu-setup">Menu setup</h2>
          <ul>
            <li>
              <Link href="/admin/dish-details">Edit dish details</Link>
            </li>
            <li>
              <Link href="/admin/dish-media">Edit dish photos and videos</Link>
            </li>
            <li>
              <Link href="/admin/menu-import">Import menu</Link>
            </li>
          </ul>
        </section>
        <section aria-labelledby="reports">
          <h2 id="reports">Reports and settings</h2>
          <ul>
            <li>
              <Link href="/admin/pilot">Pilot dashboard</Link>
            </li>
            <li>
              <Link href="/admin/sales">POS sales</Link>
            </li>
            <li>
              <Link href="/admin/billing">Pilot billing</Link>
            </li>
            <li>
              <Link href="/admin/voice-policy">Guest voice settings</Link>
            </li>
            {process.env.VOICE_PREVIEW_TOKEN && (
              <li>
                <Link href="/admin/voice-test">Test menu voice</Link>
              </li>
            )}
          </ul>
        </section>
      </div>
    </main>
  );
}
