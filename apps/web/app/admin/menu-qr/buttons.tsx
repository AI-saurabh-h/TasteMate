"use client";

import { useActionState } from "react";
import { issueQr } from "./qr-actions";

export function QrButtons({ code }: { code: string | null }) {
  const [message, create, pending] = useActionState(
    issueQr.bind(null, code),
    "",
  );
  return (
    <>
      {code && (
        <button type="button" onClick={() => window.print()}>
          Print QR card
        </button>
      )}
      <form action={create}>
        <button disabled={pending}>
          {pending
            ? "Saving…"
            : code
              ? "Replace QR code"
              : "Create menu QR code"}
        </button>
        {code && (
          <p>
            Replacing the code retires the links and cards you already shared.
          </p>
        )}
        <p role="status">{message}</p>
      </form>
    </>
  );
}
