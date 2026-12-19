import styles from "./report-visual.module.css";

export function ReportMeter({
  value,
  max,
  reserved = 0,
  adjustment = false,
}: {
  value: number;
  max: number;
  reserved?: number;
  adjustment?: boolean;
}) {
  if (max <= 0) return null;
  const used = Math.max(0, Math.min(100, (value * 100) / max));
  const held = Math.max(0, Math.min(100 - used, (reserved * 100) / max));
  return (
    <div className={styles.track} aria-hidden="true">
      <span
        className={styles.fill}
        data-tone={adjustment ? "adjustment" : undefined}
        style={{ width: `${used}%` }}
      />
      {held > 0 && (
        <span
          className={styles.fill}
          data-tone="reserved"
          style={{ width: `${held}%` }}
        />
      )}
    </div>
  );
}
