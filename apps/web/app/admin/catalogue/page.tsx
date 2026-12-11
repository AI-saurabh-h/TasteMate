import Link from "next/link";
import { CatalogueEditor } from "./editor";
import { catalogueRequest } from "./request";
import type { OutletDraft } from "./types";
import styles from "./catalogue.module.css";

export default async function CataloguePage() {
  const response = await catalogueRequest("GET");
  const snapshot: OutletDraft | null = response?.ok
    ? await response.json()
    : null;
  return (
    <main className={styles.page}>
      <Link href="/admin">Restaurant admin</Link>
      <h1>Menu draft</h1>
      {snapshot ? (
        <CatalogueEditor
          key={`${snapshot.masterRevision}-${snapshot.outletRevision}`}
          snapshot={snapshot}
        />
      ) : (
        <p role="status">The menu draft is temporarily unavailable.</p>
      )}
    </main>
  );
}
