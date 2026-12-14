import { redirect } from "next/navigation";
import styles from "../catalogue/catalogue.module.css";
import { type ImportStatus, importRequest } from "./request";
import { ImportEditor } from "./editor";

export default async function MenuImportPage() {
  const response = await importRequest();
  if (response.status === 401) redirect("/admin/login");
  const status: ImportStatus | null = response.ok
    ? await response.json()
    : null;
  return (
    <main className={styles.page}>
      <a href="/admin">Restaurant admin</a>
      <h1>Import menu</h1>
      <p>
        Upload a CSV, digital PDF, or JPEG/PNG menu photo under 5 MB. Review the
        extracted names and prices before adding them to your draft.
      </p>
      <p>
        For CSV, use columns <code>name</code>, <code>price</code> in rupees,
        and optional <code>item_id</code>.
      </p>
      {status ? (
        <ImportEditor {...status} />
      ) : (
        <p role="status">Menu import is temporarily unavailable.</p>
      )}
    </main>
  );
}
