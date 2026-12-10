import { isFeatureEnabled as evaluateFlag } from "@tastemate/shared/feature-flags";

export function isFeatureEnabled(name: string): boolean {
  return evaluateFlag(name, process.env);
}
