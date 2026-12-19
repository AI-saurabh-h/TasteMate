"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { components } from "../../../../../packages/contracts/generated/api";
import styles from "./menu.module.css";

type Overlay = components["schemas"]["AvailabilityOverlay"];
type Labels = { soldOut: string; outsideHours: string; unknown: string };
const StockContext = createContext<{
  overlay?: Overlay;
  labels: Labels;
} | null>(null);

export function useAvailability() {
  return useContext(StockContext)?.overlay?.dishes;
}

export function LiveStock({
  code,
  version,
  initial,
  labels,
  children,
}: {
  code: string;
  version: number;
  initial?: Overlay;
  labels: Labels;
  children: ReactNode;
}) {
  const [overlay, setOverlay] = useState(initial);
  useEffect(() => {
    let controller: AbortController | undefined;
    async function refresh() {
      if (controller && !controller.signal.aborted) return;
      const request = new AbortController();
      controller = request;
      try {
        const response = await fetch(`/menu/${code}/availability`, {
          cache: "no-store",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(3000)]),
        });
        const value: Overlay | undefined = response.ok
          ? await response.json()
          : undefined;
        if (!request.signal.aborted)
          setOverlay(value?.version === version ? value : undefined);
      } catch {
        if (!request.signal.aborted) setOverlay(undefined);
      } finally {
        if (controller === request) controller = undefined;
      }
    }
    const timer = setInterval(() => void refresh(), 5000);
    if (!initial) void refresh();
    return () => {
      clearInterval(timer);
      controller?.abort();
    };
  }, [code, version, initial]);
  return (
    <StockContext.Provider value={{ overlay, labels }}>
      {!overlay && (
        <p role="status" className={styles.notice}>
          {labels.unknown}
        </p>
      )}
      {children}
    </StockContext.Provider>
  );
}

export function StockLabel({ dishId }: { dishId: string }) {
  const stock = useContext(StockContext);
  const status = stock?.overlay?.dishes.find(
    (dish) => dish.dishId === dishId,
  )?.status;
  if (!stock || !status || status === "available") return null;
  return (
    <p className={styles.stock} role="status">
      {status === "sold_out" ? stock.labels.soldOut : stock.labels.outsideHours}
    </p>
  );
}
