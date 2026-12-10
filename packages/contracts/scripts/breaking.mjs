import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

const candidates = process.argv[2]
  ? [process.argv[2]]
  : ["refs/remotes/origin/main", "refs/heads/main"];
const base = candidates.find(
  (ref) =>
    spawnSync("git", [
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${ref}^{commit}`,
    ]).status === 0,
);

if (!base) {
  console.error(
    `No baseline ref found (${candidates.join(", ")}). Fetch main or pass an explicit Git ref.`,
  );
  process.exit(1);
}

const revision = git(
  "rev-parse",
  "--verify",
  "--end-of-options",
  `${base}^{commit}`,
).trim();
const temp = mkdtempSync(join(tmpdir(), "tastemate-oasdiff-"));
try {
  for (const name of ["api", "ai"]) {
    const path = `packages/contracts/generated/${name}.openapi.json`;
    if (!git("ls-tree", revision, "--", path).trim()) {
      console.log(
        `${name}: no previous OpenAPI contract at ${base}; establishing baseline`,
      );
      continue;
    }

    const previous = join(temp, `${name}.openapi.json`);
    writeFileSync(previous, git("show", `${revision}:${path}`));
    console.log(`${name}: checking OpenAPI compatibility against ${base}`);
    const result = spawnSync(
      "oasdiff",
      ["breaking", "--fail-on", "WARN", previous, path],
      {
        stdio: "inherit",
      },
    );
    if (result.error?.code === "ENOENT") {
      console.error(
        "Install oasdiff and add it to PATH. See packages/contracts/README.md.",
      );
      process.exitCode = 1;
      break;
    }
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
