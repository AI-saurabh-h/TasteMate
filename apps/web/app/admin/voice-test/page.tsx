import { redirect } from "next/navigation";
import { identityUrl, sessionToken } from "../session";
import styles from "../catalogue/catalogue.module.css";
import { VoiceTester } from "./tester";

export default async function VoiceTestPage() {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");
  const scope = await fetch(identityUrl("scope"), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (scope?.status === 401) redirect("/admin/login");

  return (
    <main className={styles.page}>
      <a href="/admin">Restaurant admin</a>
      <h1>Test menu voice</h1>
      {scope?.ok && process.env.VOICE_PREVIEW_TOKEN ? (
        <>
          <p>
            Ask for a dish price or a recommendation from your published menu.
            Try “एखादा पदार्थ सुचवा” or “पनीर टिक्का किती रुपयांना आहे?”
          </p>
          <VoiceTester />
        </>
      ) : (
        <p role="status">The private voice preview is unavailable.</p>
      )}
    </main>
  );
}
