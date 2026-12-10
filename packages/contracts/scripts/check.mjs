import { execFileSync, spawnSync } from "node:child_process";

const generated = "packages/contracts/generated";
const diff = spawnSync(
  "git",
  ["diff", "--exit-code", "HEAD", "--", generated],
  {
    stdio: "inherit",
  },
);
if (diff.error) {
  throw diff.error;
}

const untracked = execFileSync(
  "git",
  ["ls-files", "--others", "--exclude-standard", "--", generated],
  { encoding: "utf8" },
).trim();
if (diff.status !== 0 || untracked) {
  if (untracked) {
    console.error(`Untracked generated files:\n${untracked}`);
  }
  console.error(
    "Run pnpm contracts:generate and commit the generated contracts.",
  );
  process.exitCode = 1;
}
