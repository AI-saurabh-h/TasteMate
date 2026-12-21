// Local-only language understanding. No transcript persistence or generated menu claims.
import { createServer } from "node:http";
import { getLlama, LlamaChatSession } from "node-llama-cpp";
const token = process.env.RECOMMENDATION_WORKLOAD_TOKEN;
if (!token) throw new Error("Workload token required");
const llama = await getLlama({ gpu: false, build: "never" });
const model = await llama.loadModel({ modelPath: process.argv[2] });
const context = await model.createContext({ threads: 2, contextSize: 1536 });
const seq = context.getSequence();
const choices =
  "quick light filling comfort mild spicy sweet savoury rich crispy creamy soft protein popular paneer snack dessert price ingredients appearance preparation portion calories customization time taste pairing texture other".split(
    " ",
  );
const grammar = await llama.createGrammar({
  grammar: "root ::= " + choices.map((x) => JSON.stringify(x)).join(" | "),
});
const systemPrompt =
  "Classify the diner's main food need. Output one label only: " +
  choices.join(", ") +
  ". Rushing means quick. Starving means filling. Small appetite means light. Avoid chilli means mild. How long means time. Unknown or unrelated means other.";
let prefix;
async function predict(question) {
  const session = new LlamaChatSession({ contextSequence: seq, systemPrompt });
  try {
    return await session.prompt(question, {
      grammar,
      maxTokens: 6,
      temperature: 0,
      signal: AbortSignal.timeout(12000),
    });
  } finally {
    session.dispose({ disposeSequence: false });
    // Only retain the fixed prefix from the synthetic warmup, never guest tokens.
    prefix ??= seq.contextTokens.slice(0, model.tokenize(systemPrompt).length);
    await seq.adaptStateToTokens(prefix, false);
  }
}
await predict("Looking for a bite");
let busy = false;
createServer(async (req, res) => {
  if (
    req.method !== "POST" ||
    req.url !== "/preference" ||
    req.headers.authorization !== "Bearer " + token
  )
    return res.writeHead(404).end();
  if (busy) return res.writeHead(503).end();
  busy = true;
  try {
    let data = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      data += chunk;
      if (data.length > 4096) throw Error();
    }
    const { question } = JSON.parse(data);
    if (
      typeof question !== "string" ||
      question.length > 500 ||
      !question.trim()
    )
      throw Error();
    const label = await predict(question);
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ label }));
  } catch {
    res.writeHead(503).end();
  } finally {
    busy = false;
  }
}).listen(3012, "127.0.0.1", () => console.log("Local waiter ready"));
