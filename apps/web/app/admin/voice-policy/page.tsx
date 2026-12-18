import { redirect } from "next/navigation";
import styles from "../admin.module.css";
import { VoicePolicyForm } from "./form";
import { type VoicePolicy, voicePolicyRequest } from "./request";

export default async function VoicePolicyPage() {
  const response = await voicePolicyRequest();
  if (response.status === 401) redirect("/admin/login");
  const policy: VoicePolicy | null = response.ok ? await response.json() : null;

  return (
    <main className={styles.shell}>
      <section className={styles.panel}>
        <a href="/admin">Restaurant admin</a>
        <h1>Guest voice</h1>
        {policy ? (
          <>
            <p>
              {policy.platformPaused
                ? "Voice is paused at the platform."
                : policy.paused
                  ? "Voice is paused for this restaurant."
                  : "Voice is enabled during the configured hours."}
            </p>
            <dl>
              <dt>Monthly allowance</dt>
              <dd>{policy.monthlyMinutes} min</dd>
              <dt>Reconciled usage</dt>
              <dd>{(policy.usedMs / 60_000).toFixed(2)} min</dd>
              <dt>Unreconciled reservations</dt>
              <dd>{(policy.reservedMs / 60_000).toFixed(2)} min</dd>
            </dl>
            <VoicePolicyForm policy={policy} />
          </>
        ) : (
          <p role="status">Voice settings are temporarily unavailable.</p>
        )}
      </section>
    </main>
  );
}
