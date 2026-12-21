"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { departments, missingFields, recordTypes, type InboxRecord, type LookupResult } from "../domain";
import samples from "../samples/messages.json";

type Role = keyof typeof departments | "intake";
type Session = { role: Role; token: string };
type Draft = { id: string; intakeKey: string; record: InboxRecord; source: string; lookups: LookupResult[] };
type Analysis = { records: InboxRecord[]; keys?: string[]; alreadyConfirmed?: number; question: string | null; lookups: LookupResult[] };
type Approved = { id: string; department: keyof typeof departments; type: keyof typeof recordTypes; fields: Record<string, string>; approved_at: string };
const title = (role: Role) => role === "intake" ? "Central intake" : departments[role];
const fieldLabel = (key: string) => key.replace("Pkr", " (PKR)").replace(/([a-z])([A-Z])/g, "$1 $2");

async function api<T>(path: string, token?: string, data?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(data === undefined ? {} : { "content-type": "application/json" }) },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = result?.message;
    throw new Error(Array.isArray(message) ? message.join(". ") : message ?? "The service is unavailable.");
  }
  return result;
}

function base64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read this file."));
    reader.readAsDataURL(file);
  });
}

export default function Inbox() {
  const [session, setSession] = useState<Session>();
  const [source, setSource] = useState("");
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [approved, setApproved] = useState<Approved[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"review" | "approved">("review");
  const analyzed = useRef(new Set<string>());
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError("");
    setNotice("");
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Something went wrong."); }
    finally { setBusy(""); }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void run("Signing in…", async () => setSession(await api<Session>("session", undefined, values)));
  }

  async function loadApproved(token: string) {
    setApproved(await api<Approved[]>("records", token));
  }

  async function analyzeInput(followup?: { question: string; answer: string }) {
    await run("Analyzing message…", async () => {
      const base = source.trim();
      if (!followup && analyzed.current.has(base)) {
        setNotice("This message has already been analyzed. Check Review or Confirmed for its records.");
        return;
      }
      const result = await api<Analysis>("analyze", session!.token, { source: base, revision: followup });
      const evidenceSource = followup ? `${base}\n${followup.answer}` : base;
      const incoming = result.records.map((record, index) => ({
        id: crypto.randomUUID(), intakeKey: result.keys![index], record, source: evidenceSource, lookups: result.lookups,
      }));
      setDrafts((existing) => [...existing, ...incoming.filter((draft) => !existing.some((item) => item.intakeKey === draft.intakeKey))]);
      if (!result.question) analyzed.current.add(evidenceSource);
      if (result.alreadyConfirmed) setNotice("Previously confirmed records are available in Confirmed.");
      setQuestion(result.question ?? "");
      if (followup) setSource(evidenceSource);
      setAnswer("");
      setAnswers({});
    });
  }

  async function extractFile() {
    if (!file) return;
    await run("Reading attachment…", async () => {
      if (file.size > 5 * 1024 * 1024) throw new Error("Choose a file no larger than 5 MiB.");
      const result = await api<{ source: string }>("extract", session!.token, { data: await base64(file), mimeType: file.type || "audio/ogg" });
      setSource(result.source);
      setNotice("Attachment read. Check the source text before analyzing.");
    });
  }

  function edit(id: string, record: InboxRecord) {
    setDrafts((items) => items.map((draft) => draft.id === id ? { ...draft, record } : draft));
  }

  function setField(draft: Draft, key: string, value: string) {
    const fields = { ...draft.record.fields };
    if (value.trim()) fields[key] = value;
    else delete fields[key];
    edit(draft.id, { ...draft.record, fields });
  }

  async function clarify(draft: Draft) {
    const response = answers[draft.id]?.trim();
    if (!response || !draft.record.question) return;
    await run("Checking the answer…", async () => {
      const result = await api<Analysis>("analyze", session!.token, { source: draft.source, revision: {
        question: draft.record.question, answer: response, record: draft.record,
      } });
      if (!result.records[0]) throw new Error(result.question ?? "No revised draft was returned.");
      setDrafts((items) => items.map((item) => item.id === draft.id ? {
        ...item, record: result.records[0], source: `${draft.source}\n${response}`, lookups: [...draft.lookups, ...result.lookups],
      } : item));
      setAnswers((values) => ({ ...values, [draft.id]: "" }));
    });
  }

  async function confirm(draft: Draft) {
    await run("Confirming record…", async () => {
      await api("records", session!.token, { id: draft.id, intakeKey: draft.intakeKey, source: draft.source, record: draft.record });
      setDrafts((items) => items.filter(({ id }) => id !== draft.id));
      setNotice(`Record confirmed in ${departments[recordTypes[draft.record.type].department]}.`);
    });
  }

  return <>
    <header className="masthead">
      <div className="frame masthead-inner">
        <a className="brand" href="/" aria-label="One Inbox home"><span className="mark" aria-hidden>↳</span> One Inbox</a>
        {session && <div className="account"><span>{title(session.role)}</span><button className="quiet" disabled={!!busy} onClick={() => {
          analyzed.current.clear();
          setSession(undefined); setFile(undefined); setSource(""); setDrafts([]); setApproved([]); setQuestion(""); setAnswer(""); setAnswers({}); setNotice(""); setError(""); setView("review");
        }}>Sign out</button></div>}
      </div>
    </header>
    <main className="frame">
      {!session ? <section className="login panel">
        <h1>Staff sign-in</h1>
        <p>Use your demo credentials to open the inbox.</p>
        <form onSubmit={login}>
          <label>Work area<select name="role" defaultValue="intake">
            <option value="intake">Central intake</option>
            {Object.keys(departments).map((key) => <option value={key} key={key}>{title(key as Role)}</option>)}
          </select></label>
          <label>Demo password<input name="password" type="password" autoComplete="current-password" required maxLength={256}/></label>
          <button disabled={!!busy} type="submit">{busy || "Sign in"}</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
      </section> : <>
        <div className="heading"><div><h1>Staff inbox</h1><p>Review incoming messages and confirm department records.</p></div>
          <nav aria-label="Inbox views">
            <button className={view === "review" ? "selected" : "quiet"} onClick={() => setView("review")} disabled={!!busy}>Review <span>{drafts.length}</span></button>
            <button className={view === "approved" ? "selected" : "quiet"} disabled={!!busy} onClick={() => {
              setView("approved"); void run("Loading records…", () => loadApproved(session.token));
            }}>Confirmed</button>
          </nav>
        </div>
        {(error || notice || busy) && <p className={error ? "error" : "status"} role={error ? "alert" : "status"}>{error || busy || notice}</p>}
        {view === "review" ? <div className="columns">
          <section className="panel source">
            <h2>Incoming message</h2>
            <label>Try a sample<select value="" disabled={!!busy} onChange={(event) => {
              setSource(samples[Number(event.target.value)].source); setFile(undefined); if (fileInput.current) fileInput.current.value = "";
            }}>
              <option value="" disabled>Choose a sample message</option>
              {samples.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
            </select></label>
            <label>Voice note or image<input ref={fileInput} type="file" accept="audio/*,image/png,image/jpeg,image/webp" disabled={!!busy} onChange={(event) => setFile(event.target.files?.[0])}/></label>
            <p className="sample-files"><a href="/samples/voice-note.mp3" download>Sample voice note</a><span aria-hidden> · </span><a href="/samples/deposit-slip.png" download>Sample deposit slip</a></p>
            {file && <div className="attachment">
              {file.type.startsWith("image/") ? <img src={preview} alt="Uploaded document"/> : <audio controls src={preview}/>}
              <button className="quiet" disabled={!!busy} onClick={() => void extractFile()}>Read attachment</button>
            </div>}
            <label>Source text<textarea value={source} rows={8} maxLength={8000} disabled={!!busy}
              placeholder="Paste a message or review extracted text here." onChange={(event) => setSource(event.target.value)}/></label>
            <button disabled={!!busy || !source.trim()} onClick={() => void analyzeInput()}>Analyze message</button>
            {question && <div className="followup"><label>{question}<input value={answer} maxLength={1000} onChange={(event) => setAnswer(event.target.value)}/></label>
              <button disabled={!!busy || !answer.trim()} onClick={() => void analyzeInput({ question, answer: answer.trim() })}>Apply answer</button></div>}
          </section>
          <section className="review" aria-label="Records to review">
            <h2>Records to review</h2>
            {!drafts.length && <div className="empty panel"><strong>No drafts to review</strong><p>Analyze a message to see proposed records here.</p></div>}
            {drafts.map((draft) => {
              const record = draft.record;
              const definition = recordTypes[record.type];
              const missing = missingFields(record);
              const allowed = session.role === "intake" || session.role === definition.department;
              return <article className="panel draft" key={draft.id}>
                <div className="draft-head"><div><span className="department">{departments[definition.department]}</span><h3>{definition.title}</h3></div>
                  <button className="quiet" disabled={!!busy} onClick={() => setDrafts((items) => items.filter(({ id }) => id !== draft.id))}>Discard</button></div>
                <div className="fields">
                  <label>Record type<select value={record.type} disabled={!!busy} onChange={(event) => {
                    const type = event.target.value as InboxRecord["type"];
                    const keys = [...recordTypes[type].required, ...recordTypes[type].optional] as string[];
                    edit(draft.id, { ...record, type, fields: Object.fromEntries(Object.entries(record.fields).filter(([key]) => keys.includes(key))) });
                  }}>{Object.entries(recordTypes).map(([type, def]) => <option key={type} value={type}>{def.title} · {departments[def.department]}</option>)}</select></label>
                  {[...definition.required, ...definition.optional].map((key) => <label key={key}>{fieldLabel(key)}{missing.some((field) => field === key) && <span className="required"> Required</span>}
                    <input value={record.fields[key] ?? ""} maxLength={500} disabled={!!busy} onChange={(event) => setField(draft, key, event.target.value)}/></label>)}
                </div>
                <details><summary>Source evidence and lookups</summary>
                  <blockquote>{record.evidence}</blockquote>
                  <p className="original">{draft.source}</p>
                  {draft.lookups.map((lookup, index) => <div className="lookup" key={index}>
                    <strong>{lookup.tool.replace("find_", "").replaceAll("_", " ")} · {lookup.query}</strong>
                    {lookup.matches.length ? lookup.matches.map((match, j) => <p key={j}>{Object.entries(match).map(([key, value]) => `${key.replaceAll("_", " ")}: ${value}`).join(" · ")}</p>) : <p>No match</p>}
                  </div>)}
                </details>
                {record.question && <div className="followup"><label>{record.question}<input value={answers[draft.id] ?? ""} maxLength={1000} onChange={(event) => setAnswers((values) => ({ ...values, [draft.id]: event.target.value }))}/></label>
                  <button className="quiet" disabled={!!busy || !answers[draft.id]?.trim()} onClick={() => void clarify(draft)}>Apply answer</button>
                  <button className="quiet" disabled={!!busy || !!missing.length} onClick={() => edit(draft.id, { ...record, question: null })}>Mark resolved manually</button>
                </div>}
                <button disabled={!allowed || !!busy || !!missing.length || !!record.question} onClick={() => void confirm(draft)}>Confirm record</button>
                {!allowed && <p className="permission">Confirm from central intake or the assigned department.</p>}
              </article>;
            })}
          </section>
        </div> : <section className="panel confirmed"><h2>Confirmed records</h2>
          {!approved.length && <p>No confirmed records in this view.</p>}
          {approved.map((record) => <article key={record.id}>
            <div><span className="department">{departments[record.department]}</span><h3>{recordTypes[record.type].title}</h3></div>
            <dl>{Object.entries(record.fields).map(([key, value]) => <div key={key}><dt>{fieldLabel(key)}</dt><dd>{value}</dd></div>)}</dl>
            <time dateTime={record.approved_at}>{new Date(record.approved_at).toLocaleString()}</time>
          </article>)}
        </section>}
      </>}
    </main>
  </>;
}
