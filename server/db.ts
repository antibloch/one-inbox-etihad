import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { z } from "zod";

export const database = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });

export async function migrate() {
  await database.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
}

export const lookupQuery = z.string().trim().min(2).max(100);
export const lookupTools = {
  find_plot: { description: "Find a plot using its exact plot code", sql: "SELECT code, block, area, status FROM plots WHERE lower(code) = lower($1)" },
  find_owner: { description: "Find the owner using an exact plot code or owner name", sql: "SELECT plot_code, name FROM owners WHERE lower(plot_code) = lower($1) OR lower(name) = lower($1) ORDER BY plot_code LIMIT 5" },
  find_dealer: { description: "Find a dealer using an exact name or agency", sql: "SELECT name, firm FROM dealers WHERE lower(name) = lower($1) OR lower(firm) = lower($1) ORDER BY name LIMIT 5" },
  find_dues: { description: "Find current dues using an exact plot code", sql: "SELECT plot_code, installments_due, outstanding_pkr FROM dues WHERE lower(plot_code) = lower($1)" },
};

export async function lookup(name: string, value: unknown) {
  if (!Object.hasOwn(lookupTools, name)) throw new Error("Unknown lookup");
  const query = lookupQuery.parse(value);
  const client = await database.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const result = await client.query(lookupTools[name as keyof typeof lookupTools].sql, [query]);
    await client.query("COMMIT");
    return { tool: name, query, matches: result.rows };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
