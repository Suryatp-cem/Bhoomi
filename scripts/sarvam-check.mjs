import fs from "node:fs";
import path from "node:path";
import { SarvamAIClient } from "sarvamai";

for (const envFile of [".env", ".env.local"]) {
  const fullPath = path.join(process.cwd(), envFile);
  if (!fs.existsSync(fullPath)) continue;
  for (const line of fs.readFileSync(fullPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

const apiKey = process.env.SARVAM_API_KEY;
if (!apiKey) {
  throw new Error("SARVAM_API_KEY is missing from environment.");
}

const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

const response = await client.chat.completions({
  model: "sarvam-105b",
  messages: [
    { role: "system", content: "You are a concise, helpful farming assistant." },
    { role: "user", content: "In one short sentence, how does drip irrigation save water?" },
  ],
  max_tokens: 120,
  temperature: 0.3,
});

console.log(response.choices?.[0]?.message?.content ?? "");
