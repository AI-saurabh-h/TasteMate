import { execFileSync } from "node:child_process";

const compose = [
  "compose",
  "--project-directory",
  ".",
  "-f",
  "infra/docker-compose.yml",
];

function dockerCompose(...args) {
  return execFileSync("docker", [...compose, ...args], {
    encoding: "utf8",
    timeout: 10_000,
  }).trim();
}

async function getHealth(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }
  return response.json();
}

const checks = {
  async API() {
    const health = await getHealth(
      `http://127.0.0.1:${process.env.PORT || 3001}/health`,
    );
    if (health.status !== "ok") {
      throw new Error("Expected API status ok");
    }
  },
  async AI() {
    const health = await getHealth(
      `http://127.0.0.1:${process.env.AI_PORT || 3002}/health`,
    );
    if (health.status !== "ok") {
      throw new Error("Expected AI status ok");
    }
  },
  async Web() {
    const health = await getHealth(
      `http://127.0.0.1:${process.env.WEB_PORT || 3000}/api/health`,
    );
    if (health.status !== "ok") {
      throw new Error("Expected web status ok");
    }
  },
  async Worker() {
    const health = await getHealth(
      `http://127.0.0.1:${process.env.WORKER_PORT || 3003}/health`,
    );
    if (health.status !== "ok") {
      throw new Error("Expected worker status ok");
    }
  },
  PostgreSQL() {
    const result = dockerCompose(
      "exec",
      "-T",
      "postgres",
      "sh",
      "-ec",
      'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atqc "SELECT 1"',
    );
    if (result !== "1") {
      throw new Error("Expected SELECT 1 to return 1");
    }
  },
  Redis() {
    if (dockerCompose("exec", "-T", "redis", "redis-cli", "ping") !== "PONG") {
      throw new Error("Expected PONG");
    }
  },
  async LocalStack() {
    const address = dockerCompose("port", "localstack", "4566");
    const { services } = await getHealth(
      `http://${address}/_localstack/health`,
    );
    for (const service of ["s3", "sqs"]) {
      if (!["available", "running"].includes(services?.[service])) {
        throw new Error(
          `${service} is ${services?.[service] ?? "missing from the health response"}`,
        );
      }
    }
  },
};

for (const [name, check] of Object.entries(checks)) {
  try {
    await check();
    console.log(`${name}: healthy`);
  } catch (error) {
    console.error(`${name}: ${error.message}`);
    process.exitCode = 1;
  }
}
