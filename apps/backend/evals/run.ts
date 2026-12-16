import "dotenv/config";
import { generateText, stepCountIs } from "ai";
import { groq } from "../src/lib/groq.js";
import { connectMcp, getMcpTools } from "../src/lib/mcp.js";
import { CHAT_MODEL_ID, SYSTEM_PROMPT } from "../src/chat/stream.js";
import { CASES } from "./cases.js";

// Manual, pre-release check against the real model and a running MCP server
// (MCP_SERVER_URL / MCP_AUTH_TOKEN / GROQ_API_KEY from .env). Not part of CI:
// it costs tokens and depends on a nondeterministic model.
//
//   npm run evals -w backend               # all cases
//   EVAL_MIN_PASS_RATE=0.9 npm run evals -w backend

const minPassRate = Number(process.env.EVAL_MIN_PASS_RATE ?? 0.85);

async function main() {
  if (!process.env.GROQ_API_KEY)
    throw new Error("GROQ_API_KEY is required for evals");
  const client = await connectMcp();
  const tools = await getMcpTools(client);
  let passed = 0;

  try {
    for (const c of CASES) {
      const started = Date.now();
      let verdict: string;
      try {
        const result = await generateText({
          model: groq(CHAT_MODEL_ID),
          system: SYSTEM_PROMPT,
          prompt: c.question,
          tools,
          // One step is enough to see the first tool choice.
          stopWhen: stepCountIs(1),
        });
        const call = result.steps[0]?.toolCalls[0];
        const args = (call?.input ?? {}) as Record<string, unknown>;
        if (!call) verdict = "FAIL no tool call";
        else if (call.toolName !== c.tool)
          verdict = `FAIL called ${call.toolName}`;
        else if (c.args && !c.args(args))
          verdict = `FAIL args ${JSON.stringify(args)}`;
        else verdict = "pass";
      } catch (error) {
        verdict = `FAIL error ${(error as Error).message}`;
      }
      if (verdict === "pass") passed++;
      console.log(
        `${verdict === "pass" ? "✓" : "✗"} [${c.tool}] ${c.question}  (${Date.now() - started}ms)${verdict === "pass" ? "" : `\n    ${verdict}`}`,
      );
    }
  } finally {
    await client.close();
  }

  const rate = passed / CASES.length;
  console.log(
    `\n${passed}/${CASES.length} passed (${(rate * 100).toFixed(0)}%, minimum ${(minPassRate * 100).toFixed(0)}%)`,
  );
  if (rate < minPassRate) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
