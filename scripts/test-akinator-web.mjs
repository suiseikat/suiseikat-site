import assert from "node:assert/strict";
import { register } from "node:module";
import { readFile } from "node:fs/promises";
register("./test-typescript-loader.mjs", import.meta.url);
const { AkinatorWebClient, parseAkinatorStart } = await import("../lib/akinator-web-client.ts");
const modern = `<p id="question-label">角色是 A &amp; B 吗？</p><input name="session" id="session"><script>localStorage.setItem('session', 'private-v2');localStorage.setItem('step', '1');localStorage.setItem('num_question', '1');</script>`;
assert.deepEqual(parseAkinatorStart(modern), { session: "private-v2", signature: undefined, question: "角色是 A & B 吗？", wireStep: 1, number: 1 });
assert.equal(parseAkinatorStart(`<p id="question-label">Old</p><input value="old-session" id="session" name="session"><input value="old-signature" name="signature">`).signature, "old-signature");
assert.throws(() => parseAkinatorStart("<title>Just a moment...</title>"));
const calls = [], responses = [
  { statusCode: 200, body: "homepage", cookies: ["SERVERID=one; Path=/; Secure"] },
  { statusCode: 200, body: modern, cookies: ["GPID=two; Path=/; Secure"] },
  { statusCode: 200, body: JSON.stringify({ completion: "OK", step: 2, progression: 25, question: "第二题？", session: "rotated-session" }) },
  { statusCode: 200, body: JSON.stringify({ step: 3, progression: 0, question: "第一题？" }) },
  { statusCode: 200, body: JSON.stringify({ step: 4, id_proposition: "42", name_proposition: "初音未来", description_proposition: "虚拟歌手", photo: "https://cdn.akinator.com/miku.jpg", valide_contrainte: 1 }) },
  { statusCode: 200, body: JSON.stringify({ step: 5, progression: 40, question: "继续猜？" }) },
  { statusCode: 200, body: JSON.stringify({ completion: "SOUNDLIKE" }) },
];
const client = new AkinatorWebClient("cn", async (...args) => { calls.push(args); return responses.shift(); });
await client.start();
assert.equal(client.currentStep, 0);
assert.equal(calls[1][3], "SERVERID=one"); assert.equal(calls[1][2].cm, true);
await client.step(1);
assert.equal(calls[2][2].step, 1); assert.equal(calls[2][2].num_question, 1);
assert.equal(calls[2][2].signature, undefined);
assert.equal(calls[2][3], "SERVERID=one; GPID=two");
assert.equal(client.currentStep, 1);
await client.back();
assert.equal(calls[3][2].session, "rotated-session");
assert.equal(client.currentStep, 0); assert.equal(client.progress, 0);
const guess = await client.step(0);
assert.equal(calls[4][2].step, 3, "undo advances server wire step, but not displayed question");
assert.equal(calls[4][2].num_question, 1);
assert.equal(guess.name_proposition, "初音未来");
await client.continue();
assert.equal(calls[5][2].forward_answer, 1);
assert.equal(calls[5][2].step, 4);
assert.equal(calls[5][2].step_last_proposition, 1);
assert.equal(client.question, "继续猜？");
await client.step(0); assert.equal(client.finished, true);
await assert.rejects(client.step(0));
const blocked = new AkinatorWebClient("cn", async () => ({ statusCode: 403, body: "blocked" }));
await assert.rejects(blocked.start(), error => error.response.status === 403);
const badJson = new AkinatorWebClient("cn", async (_url, method, data) => ({ statusCode: 200, body: method === "GET" ? "home" : "answer" in data ? "<html>challenge</html>" : modern }));
await badJson.start(); await assert.rejects(badJson.step(0), /non-JSON/);
const restricted = new AkinatorWebClient("cn", async (_url, method, data) => ({ statusCode: 200, body: method === "GET" ? "home" : "answer" in data ? JSON.stringify({ id_proposition: "1", name_proposition: "not displayed", valide_contrainte: 0 }) : modern }));
await restricted.start(); assert.deepEqual(await restricted.step(0), { finished: true });
assert.ok(restricted.finished);
const code = await readFile("lib/akinator-web-client.ts", "utf8");
assert.ok(code.includes("rejectUnauthorized: true"));
assert.ok(code.includes("retry: { limit: 0 }"), "do not automatically repeat a submitted answer");
assert.ok(!code.includes("scraperapi.com"));
console.log("PASS: current no-signature protocol, legacy field fallback, HTML decoding, cookie affinity, token rotation, wire/display step separation, answer/back/guess/continue, safe completion, child mode, HTTP/challenge errors, TLS validation and no answer retries.");
if (process.argv.includes("--live")) {
  const live = new AkinatorWebClient("cn");
  await live.start(); console.log("LIVE first:", live.question);
  await live.step(1); console.log("LIVE answer:", live.question);
  await live.back(); console.log("LIVE back:", live.question);
  assert.equal(live.currentStep, 0);
}
