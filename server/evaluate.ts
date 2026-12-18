import { readFile } from "node:fs/promises";
import samples from "../samples/messages.json";
import { recordTypes, type InboxRecord } from "../domain";

const origin = process.env.INBOX_URL ?? "http://localhost:3000";
const password = process.env.DEMO_PASSWORD;
if (!password) throw new Error("Set DEMO_PASSWORD for the running inbox.");

async function request<T>(path: string, data: unknown, token?: string): Promise<T> {
  const response = await fetch(`${origin}/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.json()).message}`);
  return response.json();
}

async function main() {
  const { token } = await request<{ token: string }>("session", { role: "intake", password });
  const totals = { routing: 0, fields: 0, clarification: 0, fieldChecks: 0, questionChecks: 0, cases: 0, errors: 0 };
  const cases = samples.map((sample) => ({ ...sample, file: undefined as string | undefined, mimeType: undefined as string | undefined }));
  if (process.argv.includes("--media")) {
    cases.push(
      { ...samples[4], name: "Uploaded Urdu voice note", file: "voice-note.mp3", mimeType: "audio/mpeg" },
      { ...samples[5], name: "Uploaded deposit slip", file: "deposit-slip.png", mimeType: "image/png" },
    );
  }
  for (const sample of cases) {
    try {
      let source = sample.source;
      if (sample.file) {
        const data = (await readFile(new URL(`../public/samples/${sample.file}`, import.meta.url))).toString("base64");
        ({ source } = await request<{ source: string }>("extract", { mimeType: sample.mimeType, data }, token));
      }
      const { records } = await request<{ records: InboxRecord[] }>("analyze", { source }, token);
      const expectedRoutes = sample.expected.map(({ type }) => recordTypes[type as keyof typeof recordTypes].department).sort();
      const routes = records.map(({ type }) => recordTypes[type].department).sort();
      const routing = JSON.stringify(routes) === JSON.stringify(expectedRoutes);
      const remaining = [...records];
      const discrepancies: string[] = [];
      let matchedFields = 0, fieldChecks = 0, matchedQuestions = 0;
      for (const expected of sample.expected) {
        const index = remaining.findIndex((record) => record.type === expected.type);
        const record = index === -1 ? undefined : remaining.splice(index, 1)[0];
        if (!record) discrepancies.push(`missing ${expected.type} record`);
        for (const [key, value] of Object.entries(expected.fields)) {
          fieldChecks++;
          if (record?.fields[key]?.toLowerCase() === value?.toLowerCase()) matchedFields++;
          else discrepancies.push(`${key}: expected "${value}", got "${record?.fields[key] ?? ""}"`);
        }
        if (record && Boolean(record.question) === expected.needsClarification) matchedQuestions++;
        else discrepancies.push(`clarification mismatch for ${expected.type}`);
      }
      if (remaining.length) discrepancies.push(`unexpected records: ${remaining.map(({ type }) => type).join(", ")}`);
      totals.cases += Number(routing && discrepancies.length === 0);
      totals.routing += Number(routing);
      totals.fields += matchedFields;
      totals.fieldChecks += fieldChecks;
      totals.clarification += matchedQuestions;
      totals.questionChecks += sample.expected.length;
      console.log(JSON.stringify({ case: sample.name, routing, matchedFields, fieldChecks, matchedQuestions, discrepancies }));
    } catch (error) {
      totals.errors++;
      totals.fieldChecks += sample.expected.reduce((sum, expected) => sum + Object.keys(expected.fields).length, 0);
      totals.questionChecks += sample.expected.length;
      console.log(JSON.stringify({ case: sample.name, error: String(error) }));
    }
  }
  console.log(`Cases ${totals.cases}/${cases.length} · Routing ${totals.routing}/${cases.length} · Fields ${totals.fields}/${totals.fieldChecks} · Clarification ${totals.clarification}/${totals.questionChecks} · Provider errors ${totals.errors}`);
  if (totals.cases < cases.length) process.exitCode = 1;
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
