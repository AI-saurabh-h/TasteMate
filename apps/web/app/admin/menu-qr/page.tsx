import Image from "next/image";
import { headers } from "next/headers";
import QRCode from "qrcode";
import styles from "../catalogue/catalogue.module.css";
import printStyles from "./print.module.css";
import { QrButtons } from "./buttons";
import { type MenuQrStatus, qrRequest } from "./request";

async function guestOrigin() {
  if (process.env.GUEST_MENU_ORIGIN)
    return new URL(process.env.GUEST_MENU_ORIGIN);
  const request = await headers();
  const host = request.get("x-forwarded-host") ?? request.get("host");
  const proto = request.get("x-forwarded-proto") === "https" ? "https" : "http";
  return host ? URL.parse(`${proto}://${host}`) : null;
}

export default async function MenuQrPage() {
  const [response, origin] = await Promise.all([qrRequest(), guestOrigin()]);
  const status: MenuQrStatus | null = response?.ok
    ? await response.json()
    : null;
  const code = status?.qr?.code;
  const link = code && origin ? new URL(`/menu/${code}`, origin).href : null;
  const image = link
    ? await QRCode.toDataURL(link, {
        width: 500,
        margin: 4,
        errorCorrectionLevel: "M",
      })
    : null;
  return (
    <main className={styles.page}>
      <div className={printStyles.controls}>
        <a href="/admin">Restaurant admin</a>
      </div>
      <h1 className={printStyles.controls}>Menu QR code</h1>
      {link && image && (
        <section className={printStyles.card}>
          <h2>Scan for the menu</h2>
          <Image
            src={image}
            width={250}
            height={250}
            unoptimized
            alt="QR code that opens the restaurant menu"
          />
          <a href={link}>{link}</a>
        </section>
      )}
      <div className={printStyles.controls}>
        {status && origin ? (
          <QrButtons code={code ?? null} />
        ) : (
          <p role="status">The menu QR service is unavailable.</p>
        )}
      </div>
    </main>
  );
}
