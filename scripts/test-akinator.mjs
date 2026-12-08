import assert from "node:assert/strict";
import { register } from "node:module";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import https from "node:https";
register("./test-typescript-loader.mjs", import.meta.url);
const { AkinatorService } = await import("../lib/akinator-service.ts");
const originHelpers = await import("../lib/request-origin.ts");
class Client {
  question = "你的角色是真实人物吗？"; answers = ["是", "不是", "不知道", "可能是", "可能不是"]; currentStep = 0; progress = 0;
  session = "secret-session"; signature = "secret-signature";
  async start() { return this; }
  async step(answer) { this.currentStep++; this.progress += 25; this.question = `问题 ${this.currentStep}`; return answer === 4 ? { id_proposition: "1", name_proposition: "测试角色", description_proposition: "测试简介", photo: "https://cdn.akinator.com/image.jpg" } : { question: this.question }; }
  async back() { this.currentStep--; this.progress -= 25; this.question = "返回的问题"; return { question: this.question }; }
  async continue() { this.currentStep++; this.question = "继续猜测的问题"; return { question: this.question }; }
}
let time = 1000, calls = 0;
const service = new AkinatorService(() => { calls++; return new Client(); }, () => time);
assert.equal((await service.handle(null)).status, 400);
assert.equal((await service.handle({ action: "start", region: "https://evil.test" })).status, 400);
assert.equal((await service.handle({ action: "answer", answer: 99 })).status, 400);
assert.equal((await service.handle({ action: "answer", answer: 0, turn: 1 })).status, 410);
assert.equal(calls, 0);
let response = await service.handle({ action: "start", region: "cn" }, "untrusted-cookie");
assert.equal(response.status, 200);
const token = response.token;
assert.match(token, /^[\w-]{43}$/);
assert.notEqual(token, "untrusted-cookie");
assert.equal(response.body.game.step, 0);
assert.ok(!JSON.stringify(response).includes("secret-"));
assert.equal((await service.handle({ action: "back", turn: 1 }, token)).status, 400);
assert.equal((await service.handle({ action: "continue", turn: 1 }, token)).status, 400);
response = await service.handle({ action: "answer", answer: 0, turn: 1 }, token);
assert.equal(response.body.game.step, 1);
assert.equal((await service.handle({ action: "answer", answer: 0, turn: 1 }, token)).status, 409);
response = await service.handle({ action: "back", turn: 2 }, token);
assert.equal(response.body.game.step, 0);
response = await service.handle({ action: "answer", answer: 4, turn: 3 }, token);
assert.equal(response.body.game.guess.name, "测试角色");
assert.equal(response.body.game.guess.image, "https://cdn.akinator.com/image.jpg");
assert.equal((await service.handle({ action: "answer", answer: 0, turn: 4 }, token)).status, 400);
response = await service.handle({ action: "continue", turn: 4 }, token);
assert.equal(response.body.game.guess, null);
assert.equal(response.body.game.question, "继续猜测的问题");
assert.equal((await service.handle({ action: "end" }, token)).body.ended, true);
assert.equal((await service.handle({ action: "answer", answer: 0, turn: 5 }, token)).status, 410);
const expired = await service.handle({ action: "start" }); time += 21 * 60_000;
assert.equal((await service.handle({ action: "answer", answer: 0, turn: 1 }, expired.token)).status, 410);

const blocked = new AkinatorService(() => ({ ...new Client(), start: async () => { throw Object.assign(Error("SECRET upstream body"), { response: { status: 403 } }); } }));
let blockedResult = await blocked.handle({ action: "start" });
assert.equal(blockedResult.status, 502); assert.match(blockedResult.body.error, /拦截/);
assert.ok(!JSON.stringify(blockedResult).includes("SECRET"));
for (let i = 0; i < 3; i++) await blocked.handle({ action: "start" }, blockedResult.token);
assert.equal((await blocked.handle({ action: "start" }, blockedResult.token)).status, 429);
assert.equal((await blocked.handle({ action: "answer", answer: 0, turn: 1 }, blockedResult.token)).status, 410);
const malformed = new AkinatorService(() => ({ ...new Client(), start: async () => ({ completion: "KO - TIMEOUT" }) }));
assert.equal((await malformed.handle({ action: "start" })).status, 502);
const unsafeImage = new AkinatorService(() => {
  const client = new Client(); client.step = async () => ({ id_proposition: "1", name_proposition: "x", photo: "https://evil.test/pixel" }); return client;
});
const imageStart = await unsafeImage.handle({ action: "start" });
assert.equal((await unsafeImage.handle({ action: "answer", answer: 0, turn: 1 }, imageStart.token)).body.game.guess.image, null);
let release;
const locked = new AkinatorService(() => { const client = new Client(); client.step = () => new Promise(resolve => { release = () => { client.currentStep++; resolve({ question: client.question }); }; }); return client; });
const lockedStart = await locked.handle({ action: "start" });
const waiting = locked.handle({ action: "answer", answer: 0, turn: 1 }, lockedStart.token);
assert.equal((await locked.handle({ action: "answer", answer: 0, turn: 1 }, lockedStart.token)).status, 409);
// Global cap also applies to clients rotating their browser cookies.
const capped = new AkinatorService(() => new Client());
for (let i = 0; i < 30; i++) assert.equal((await capped.handle({ action: "start" })).status, 200);
assert.equal((await capped.handle({ action: "start" })).status, 429);
release(); assert.equal((await waiting).status, 200);

// Exercise the real route boundary with an injected service, without network traffic.
const routeSource = await readFile("app/api/akinator/route.ts", "utf8");
const js = ts.transpileModule(routeSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const routeCalls = [];
const context = vm.createContext({ exports: {}, require: name => name.includes("request-origin") ? originHelpers : ({ akinator: { handle: async (...args) => { routeCalls.push(args); return { status: 200, token: "opaque-test-token", body: { game: { question: "ok" } } }; } } }), Headers, Response, URL, TextDecoder, Uint8Array, process: { env: { NODE_ENV: "production" } } });
vm.runInContext(js, context);
const post = (body, extra = {}) => context.exports.POST(new Request("https://site.test/api/akinator", { method: "POST", headers: { "content-type": "application/json", origin: "https://site.test", ...extra }, body }));
assert.equal((await post('{"action":"start"}', { origin: "https://evil.test" })).status, 403);
assert.equal((await post('{"action":"start"}', { "sec-fetch-site": "cross-site" })).status, 403);
assert.equal((await post("x", { "content-type": "text/plain" })).status, 415);
assert.equal((await post("x".repeat(1025))).status, 413);
assert.equal((await post("{oops")).status, 400);
assert.equal(routeCalls.length, 0);
const httpResult = await post('{"action":"start"}', { cookie: "other=value; suieikat_aki=opaque-owner" });
assert.equal(httpResult.status, 200); assert.equal(routeCalls[0][1], "opaque-owner");
assert.match(httpResult.headers.get("set-cookie"), /HttpOnly; SameSite=Strict; Path=\/api\/akinator; Max-Age=1200; Secure/);
assert.equal(httpResult.headers.get("cache-control"), "no-store");
assert.equal((await context.exports.POST(new Request("http://localhost:3101/api/akinator", { method: "POST", headers: { host: "127.0.0.1:3101", origin: "http://127.0.0.1:3101", "content-type": "application/json" }, body: '{"action":"start"}' }))).status, 200, "Next internal localhost URL must not reject actual browser host");
const ca = https.globalAgent.options.ca;
const { AkinatorWebClient } = await import("../lib/akinator-web-client.ts");
assert.equal(https.globalAgent.options.ca, ca, "adapter must not overwrite global TLS trust");
assert.equal(typeof new AkinatorWebClient("cn").start, "function");
const reaction = await readFile("components/fun-zone.tsx", "utf8");
assert.ok(!reaction.includes('className="test-mode-tabs"'));
assert.ok(reaction.includes('next.length === 5'));
console.log("PASS: Akinator start/answer/back/guess/continue/end, private cookies, expiration, stale/concurrent answers, input validation, rate limits, upstream failure, photo allowlist, TLS isolation and API guards; fake reaction tabs removed, five-round scoring preserved.");
