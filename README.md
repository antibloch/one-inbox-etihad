# One Inbox

A staff inbox for turning copied messages, voice notes and document photos into reviewed records for six property operations departments.

## Demo video

The 4:56 walkthrough shows a message split into two department records, staff approval, a follow-up question, an Urdu voice note, and a read-only Model Context Protocol (MCP) lookup.

https://github.com/user-attachments/assets/0101636e-1095-4ee7-a6f5-c83386a62d6f

[Open the video on GitHub](https://github.com/antibloch/one-inbox-etihad/issues/1).

## Run locally

1. Copy `.env.example` to `.env`. Add a Gemini API key and set a random session secret. Generate one with `openssl rand -hex 32`. Keep `.env` private.
2. Run `docker compose up --build` from this directory.
3. Open [the local inbox](http://localhost:3000). Choose **Central intake** and enter your configured `DEMO_PASSWORD`. The six department accounts use the same demo password. Select their work area on the sign-in screen to see that department's records and approval permissions.

PostgreSQL creates the tables and inserts synthetic reference data on startup. The initial list of confirmed records is empty. The database volume retains confirmations across restarts. When changing the local PostgreSQL password, use an alphanumeric value or URL-encode it in the database URL.

For development without Docker, use Node.js 22 and an existing PostgreSQL database. Run `npm ci`, then start the service with `node --env-file=.env --import=tsx server/main.ts` and the web app with `npm run dev` in separate terminals. Set `DATABASE_URL` in `.env` for this mode. The default service address is `127.0.0.1:4000`.

## Try it

- Choose **Late fee and street light** and analyze the message. Review the Finance dispute and the Customer Service complaint as separate drafts.
- Choose **Missing date**, answer the payment-promise question, and review the revised record. When you edit a record to resolve a question yourself, select **Mark resolved manually**.
- Download the sample voice note or deposit slip from the inbox and upload it. Select **Read attachment**, inspect the extracted text, and then analyze it. The voice sample uses synthetic Urdu speech. The slip is a fictional document.
- Confirm a complete record, then open **Confirmed**. Central intake can approve and see all departments. Department accounts can approve and see their own confirmed records. Switch the proposed department by choosing the appropriate record type.

## How it works

Next.js handles intake and review. One NestJS service runs speech or image extraction with [Gemini](https://ai.google.dev/gemini-api/docs), requests scoped tool calls, and validates the model's structured proposals. Plot, owner, dealer and dues lookups use parameterized queries in read-only PostgreSQL transactions. The service checks plot codes against the source and looks up identified plots before returning drafts. Record evidence must appear verbatim in the source or staff's follow-up.

Messages, extracted text and tool results are treated as untrusted data. The model has no confirmation or write tool. Following an explicit staff confirmation, the backend checks authorization, required fields, evidence and unresolved questions. PostgreSQL uses a unique key based on the exact trimmed message text, proposed record type and occurrence. Reanalyzing that text filters out confirmed intents, and concurrent confirmations of the same intent cannot create two rows. Since pasted messages have no external message ID, identical text is treated as the same intake. Drafts and original attachments live in the open browser tab and disappear on reload. The confirmed record retains the source text, approver role and timestamp.

The demo accepts pasted text and file uploads up to 5 MiB. The app sends source material to the configured model provider, so use fictional data in this demo. Shared role credentials are for demonstration. Limits on inference requests and tool calls bound demo usage.

## Model Context Protocol

Start the server with `node --env-file=.env --import=tsx server/mcp.ts`, using the seeded database URL. In Docker Compose, use `docker compose exec -T inbox npm run --silent mcp`. Configure your client to launch one of these commands with this repository as its working directory. The four standard-input/output tools each accept a `query` string.

| Tool | Query example |
| --- | --- |
| `find_plot` | `A-118` |
| `find_owner` | `B-117` |
| `find_dealer` | `Rehmat Estate` |
| `find_dues` | `B-117` |

## Evaluation

Run `node --env-file=.env --import=tsx server/evaluate.ts` against the running web app. Set `INBOX_URL` to target a different instance. The evaluator reports case-level results, department routing, selected field accuracy, clarification decisions and provider errors. Use `--media` to include the actual audio and image uploads. It never confirms records. Expected results are in [samples/messages.json](samples/messages.json).

## Host the demo

Deploy the Dockerfile as one web service with a PostgreSQL database. Set `DATABASE_URL`, `GEMINI_API_KEY`, `DEMO_PASSWORD`, and a fresh `SESSION_SECRET` through the host's secret configuration. The public port is `PORT` or 3000. The browser uses the same origin for the inbox and its proxied service. After deployment, verify `/api/health`, sign in, and repeat a complete intake and confirmation. Share credentials separately when reviewing the demo.

The included `render.yaml` defines a demo service and its database for [Render Blueprint](https://render.com/docs/infrastructure-as-code). Set `DEMO_PASSWORD` and `GEMINI_API_KEY` during deployment. Render generates the session secret and supplies the internal database URL. The default free database is temporary and the free web service may take time to wake. See [Render's free plan limits](https://render.com/docs/free).
