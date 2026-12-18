import "reflect-metadata";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers,
  HttpException, Module, Post, ServiceUnavailableException, UnauthorizedException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { z } from "zod";
import { departments, missingFields, recordSchema, recordTypes, sourceSchema, type Department } from "../domain";
import { analyze, extract, maxMediaBytes, mediaTypes, ProviderError } from "./agent";
import { database, migrate } from "./db";

const password = process.env.DEMO_PASSWORD;
const secret = process.env.SESSION_SECRET;
if (!password || !secret || secret.length < 32 || !process.env.DATABASE_URL) {
  throw new Error("Set DATABASE_URL, DEMO_PASSWORD and a SESSION_SECRET of at least 32 characters.");
}

function sign(value: string) {
  return createHmac("sha256", secret!).update(value).digest("base64url");
}

function equal(a: string, b: string) {
  const bytes = Buffer.from(a);
  const other = Buffer.from(b);
  return bytes.length === other.length && timingSafeEqual(bytes, other);
}

function parse<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException(parsed.error.issues.map(({ path, message }) => `${path.join(".")} ${message}`.trim()));
  return parsed.data;
}

type Role = Department | "intake";
function isRole(role: string): role is Role {
  return role === "intake" || Object.hasOwn(departments, role);
}
function session(auth?: string): Role {
  const [role, expiry, signature] = (auth?.startsWith("Bearer ") ? auth.slice(7) : "").split(".");
  if (!isRole(role) || !signature || !/^\d+$/.test(expiry) || Number(expiry) < Date.now() ||
      !equal(signature, sign(`${role}.${expiry}`))) throw new UnauthorizedException("Sign in to continue.");
  return role;
}

function budget(limit: number, duration: number) {
  let expiry = 0;
  let attempts = 0;
  return () => {
    if (Date.now() >= expiry) {
      expiry = Date.now() + duration;
      attempts = 0;
    }
    if (attempts >= limit) throw new HttpException("The demo has reached its request limit. Try again later.", 429);
    attempts++;
  };
}
const minuteBudget = budget(20, 60_000);
const dailyBudget = budget(300, 86_400_000);
const loginBudget = budget(60, 60_000);
async function inference<T>(run: () => Promise<T>) {
  minuteBudget();
  dailyBudget();
  try {
    return await run();
  } catch (error) {
    if (error instanceof ProviderError) throw new ServiceUnavailableException(error.message);
    throw error;
  }
}

const text = (max: number) => z.string().trim().min(1).max(max);
const revisionSchema = z.object({ question: text(500), answer: text(1000), record: recordSchema.optional() }).strict();

@Controller("api")
class InboxController {
  @Get("health")
  async health() {
    await database.query("SELECT 1");
    return { ok: true, inferenceConfigured: Boolean(process.env.GEMINI_API_KEY) };
  }

  @Post("session")
  login(@Body() body: unknown) {
    loginBudget();
    const credentials = parse(z.object({ role: text(40), password: text(256) }), body);
    if (!isRole(credentials.role) || !equal(credentials.password, password!)) throw new UnauthorizedException("Incorrect demo credentials.");
    const value = `${credentials.role}.${Date.now() + 8 * 60 * 60 * 1000}`;
    return { token: `${value}.${sign(value)}`, role: credentials.role };
  }

  @Post("extract")
  extract(@Headers("authorization") auth: string, @Body() body: unknown) {
    session(auth);
    const { mimeType, data } = parse(z.object({
      mimeType: z.enum(mediaTypes),
      data: z.base64().min(4).max(Math.ceil(maxMediaBytes / 3) * 4),
    }), body);
    if (Buffer.byteLength(data, "base64") > maxMediaBytes) throw new BadRequestException("File exceeds 5 MiB.");
    return inference(async () => ({ source: await extract(mimeType, data) }));
  }

  @Post("analyze")
  analyze(@Headers("authorization") auth: string, @Body() body: unknown) {
    session(auth);
    const { source, revision } = parse(z.object({ source: sourceSchema, revision: revisionSchema.optional() }), body);
    return inference(() => analyze(source, revision));
  }

  @Post("records")
  async approve(@Headers("authorization") auth: string, @Body() body: unknown) {
    const role = session(auth);
    const { id, source, record } = parse(z.object({
      id: z.uuid(), source: sourceSchema, record: recordSchema,
    }).strict(), body);
    const department = recordTypes[record.type].department;
    if (role !== "intake" && role !== department) throw new ForbiddenException("This record belongs to another department.");
    const missing = missingFields(record);
    if (missing.length || record.question) throw new BadRequestException("Resolve outstanding questions and complete all required fields.");
    if (!source.includes(record.evidence)) throw new BadRequestException("Evidence must appear in the source text.");

    const args = [id, department, record.type, JSON.stringify(record.fields), source, record.evidence, role];
    const inserted = await database.query(`INSERT INTO records (id, department, type, fields, source, evidence, approved_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING RETURNING id, approved_at`, args);
    if (inserted.rows[0]) return inserted.rows[0];
    const existing = await database.query(`SELECT id, approved_at FROM records WHERE id = $1 AND department = $2
      AND type = $3 AND fields = $4::jsonb AND source = $5 AND evidence = $6 AND approved_by = $7`, args);
    if (!existing.rows[0]) throw new ConflictException("That record identifier has already been confirmed.");
    return existing.rows[0];
  }

  @Get("records")
  async list(@Headers("authorization") auth: string) {
    const role = session(auth);
    const result = await database.query(`SELECT id, department, type, fields, approved_by, approved_at
      FROM records WHERE ($1 = 'intake' OR department = $1) ORDER BY approved_at DESC LIMIT 100`, [role]);
    return result.rows;
  }
}
@Module({ controllers: [InboxController] })
class AppModule {}

async function main() {
  await migrate();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false, logger: ["error", "warn"] });
  app.useBodyParser("json", { limit: "7mb" });
  await app.listen(Number(process.env.API_PORT || 4000), process.env.API_HOST || "127.0.0.1");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
