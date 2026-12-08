import { gotScraping } from "got-scraping";
import { load } from "cheerio";
import type { AkinatorClient } from "./akinator-service";
import type { AkinatorRegion } from "./akinator-types";

type WebResponse = { statusCode: number; body: string; cookies?: string[] };
type Transport = (url: string, method: "GET" | "POST", fields: Record<string, string | number | boolean>, cookie: string) => Promise<WebResponse>;
const agent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const transport: Transport = async (url, method, fields, cookie) => {
  const response = await gotScraping({
    url, method,
    ...(method === "POST" ? { body: new URLSearchParams(Object.entries(fields).map(([key, value]) => [key, String(value)])).toString() } : {}),
    headers: { "user-agent": agent, ...(cookie ? { cookie } : {}), ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    context: { useHeaderGenerator: false }, https: { rejectUnauthorized: true },
    timeout: { request: 6500 }, retry: { limit: 0 }, throwHttpErrors: false, followRedirect: false,
    hooks: { afterResponse: [response => { if (response.rawBody.length > 1_000_000) throw Error("Response too large"); return response; }] },
  });
  return { statusCode: response.statusCode, body: response.body, cookies: response.headers["set-cookie"] };
};

function storage(html: string, key: string) {
  // Read fixed data declarations only. Never evaluate upstream JavaScript.
  return html.match(new RegExp(`localStorage\\.setItem\\(\\s*['"]${key}['"]\\s*,\\s*['"]([^'"]*)['"]\\s*\\)`))?.[1];
}
export function parseAkinatorStart(html: string) {
  const page = load(html);
  const session = storage(html, "session") || page('input[name="session"][value]').last().attr("value") || html.match(/session:\s*'([^']+)'/)?.[1];
  const signature = storage(html, "signature") || page('input[name="signature"][value]').attr("value") || html.match(/signature:\s*'([^']+)'/)?.[1];
  const question = page("#question-label").first().text().trim();
  if (!session || !question) throw Error("Unsupported Akinator page");
  const wireStep = Number(storage(html, "step") ?? (signature ? 0 : 1));
  const number = Number(storage(html, "num_question") ?? 1);
  if (!Number.isSafeInteger(wireStep) || wireStep < 0 || !Number.isSafeInteger(number) || number < 1) throw Error("Invalid Akinator position");
  return { session, signature, question, wireStep, number };
}

/** Current official web protocol: session + num_question; signature is optional
 * for older regions. The server's wire step increases even when undoing an answer,
 * so it must not double as the displayed question index. No public mirror/proxy. */
export class AkinatorWebClient implements AkinatorClient {
  question = "";
  answers = ["是", "不是", "不知道", "可能是", "可能不是"];
  currentStep = 0;
  progress = 0;
  finished = false;
  private readonly base: string;
  private cookies = new Map<string, string>();
  private session = "";
  private signature: string | undefined;
  private wireStep = 1;
  private number = 1;
  private lastProposition: number | "" = "";

  constructor(region: AkinatorRegion, private send: Transport = transport) {
    if (!["cn", "en", "jp"].includes(region)) throw Error("Unsupported Akinator region");
    this.base = `https://${region}.akinator.com`;
  }
  private async request(path: "/" | "/game" | "/answer" | "/cancel_answer" | "/exclude", fields?: Record<string, string | number | boolean>) {
    const response = await this.send(`${this.base}${path}`, fields ? "POST" : "GET", fields ?? {}, [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; "));
    if (response.statusCode !== 200) throw Object.assign(Error("Akinator HTTP error"), { response: { status: response.statusCode } });
    if (response.body.length > 1_000_000) throw Error("Response too large");
    for (const cookie of response.cookies ?? []) {
      const pair = cookie.split(";", 1)[0], index = pair.indexOf("=");
      if (index > 0 && pair.length < 4096 && this.cookies.size < 32) this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
    return response.body;
  }
  async start() {
    await this.request("/"); // Preserve the backend affinity cookies before creating a game.
    const start = parseAkinatorStart(await this.request("/game", { sid: 1, cm: true }));
    this.session = start.session; this.signature = start.signature; this.question = start.question;
    this.wireStep = start.wireStep; this.number = start.number; this.currentStep = this.number - 1; this.progress = 0;
    this.finished = false; this.lastProposition = "";
    return { question: this.question };
  }
  private async move(path: "/answer" | "/cancel_answer" | "/exclude", answer?: number) {
    if (!this.session || this.finished) throw Error("Game is not active");
    const raw = await this.request(path, {
      sid: 1, cm: true, session: this.session, step: this.wireStep, progression: this.progress,
      num_question: this.number, step_last_proposition: this.lastProposition,
      ...(this.signature ? { signature: this.signature } : {}),
      ...(answer !== undefined ? { answer } : {}), ...(path === "/exclude" ? { forward_answer: 1 } : {}),
    });
    let data: Record<string, unknown>;
    try { data = JSON.parse(raw); } catch { throw Error("Akinator returned a non-JSON response"); }
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("Invalid Akinator response");
    if (data.completion === "KO" || data.completion === "SOUNDLIKE") {
      this.finished = true; return { finished: true };
    }
    if (typeof data.completion === "string" && data.completion.startsWith("KO")) throw Error("Akinator session expired");
    if (typeof data.session === "string" && data.session.length < 1024) this.session = data.session;
    if (typeof data.signature === "string") this.signature = data.signature;
    if (data.step !== undefined) {
      const step = Number(data.step); if (!Number.isSafeInteger(step) || step < 0) throw Error("Invalid wire step"); this.wireStep = step;
    }
    if (data.progression !== undefined) {
      const progress = Number(data.progression); if (!Number.isFinite(progress)) throw Error("Invalid progress"); this.progress = progress;
    }
    if (data.id_proposition || data.id_base_proposition) {
      // Respect child mode even if upstream returns a restricted candidate.
      const allowed = data.valide_contrainte ?? data.valide_constrainte;
      if (allowed !== undefined && Number(allowed) === 0) { this.finished = true; return { finished: true }; }
      this.lastProposition = this.number;
      return data;
    }
    if (typeof data.question !== "string" || !data.question.trim()) throw Error("Missing Akinator question");
    this.question = load(`<p>${data.question}</p>`)("p").text();
    this.number = data.num_question !== undefined ? Number(data.num_question) : path === "/cancel_answer" ? Math.max(1, this.number - 1) : this.number + 1;
    if (!Number.isSafeInteger(this.number) || this.number < 1 || this.number > 200) throw Error("Invalid question number");
    this.currentStep = this.number - 1;
    return data;
  }
  step(answer: number) {
    if (!Number.isInteger(answer) || answer < 0 || answer > 4) throw Error("Invalid answer");
    return this.move("/answer", answer);
  }
  back() { return this.move("/cancel_answer"); }
  continue() { return this.move("/exclude"); }
}
