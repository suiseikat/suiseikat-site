import assert from 'node:assert/strict';
import { mkdir,mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { register } from 'node:module';
register('./test-typescript-loader.mjs',import.meta.url);
await mkdir('.tmp',{recursive:true});
const directory=await mkdtemp(path.resolve('.tmp/session-renewal-'));
Object.assign(process.env,{SITE_DATA_FILE:path.join(directory,'site.sqlite'),UPLOAD_DATA_DIR:path.join(directory,'uploads'),MESSAGE_DATA_FILE:path.join(directory,'unused.json'),SITE_ADMIN_USERNAME:'',SITE_ADMIN_EMAIL:'',SITE_ADMIN_PASSWORD:''});
const db=await import('../lib/community-db.ts');
const session=await import('../lib/session.ts');
const login=await import('../app/api/auth/login/route.ts');
const me=await import('../app/api/auth/me/route.ts');
const user=db.createUser('session_test','session@example.test','test-only-hash');
const token=session.createSession(user.id).token;
const request=value=>new Request('https://example.test/api/auth/me',{headers:{cookie:`${session.SESSION_COOKIE}=${value}`}});
const readExpiry=value=>db.db().prepare('SELECT expires_at FROM sessions WHERE token_hash=?').get(session.tokenHash(value))?.expires_at;
const setExpiry=(value,time)=>db.db().prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(new Date(time).toISOString(),session.tokenHash(value));
const days=86400000;
try {
  assert.equal(session.SESSION_SECONDS,30*86400);
  const firstExpiry=readExpiry(token);
  assert.equal((await me.GET(request(token))).headers.get('set-cookie'),null,'fresh login is not rewritten');
  assert.equal(readExpiry(token),firstExpiry);
  setExpiry(token,Date.now()+days);
  const before=Date.now();
  const response=await me.GET(request(token));
  const cookie=response.headers.get('set-cookie');
  assert.ok(cookie?.includes('Max-Age=2592000'));
  assert.match(cookie,/HttpOnly/i);assert.match(cookie,/Secure/i);assert.match(cookie,/SameSite=lax/i);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(response.headers.get('vary'),'Cookie');
  assert.equal((await response.json()).user.id,user.id);
  assert.ok(Date.parse(readExpiry(token))>=before+30*days);
  const renewedExpiry=readExpiry(token);
  assert.equal((await me.GET(request(token))).headers.get('set-cookie'),null,'within-hour renewal is throttled');
  assert.equal(readExpiry(token),renewedExpiry);
  const other=session.createSession(user.id).token;
  setExpiry(other,Date.now()+days);
  const otherExpiry=readExpiry(other);
  setExpiry(token,Date.now()+2*days);await me.GET(request(token));
  assert.equal(readExpiry(other),otherExpiry,'other device is not renewed');
  setExpiry(token,Date.now()-1);
  const expired=await me.GET(request(token));
  assert.equal((await expired.json()).user,null);assert.equal(expired.headers.get('set-cookie'),null);
  assert.equal(session.refreshSession(request(token)),null,'expired token cannot be revived');
  session.destroySession(request(other));
  assert.equal(session.refreshSession(request(other)),null,'logged-out token cannot be revived');
  const disabled=session.createSession(user.id).token;setExpiry(disabled,Date.now()+days);
  db.db().prepare('UPDATE users SET disabled=1 WHERE id=?').run(user.id);
  const denied=await me.GET(request(disabled));
  assert.equal((await denied.json()).user,null);assert.equal(denied.headers.get('set-cookie'),null);
  assert.equal(session.refreshSession(request(disabled)),null);
  assert.equal((await (await me.GET(request('%E0%A4%A'))).json()).user,null,'malformed cookie is handled');
  assert.equal((await (await me.GET(request('invalid'))).json()).user,null);
  process.env.NODE_ENV='production';
  process.env.SITE_LAN_HTTP_ORIGIN='http://192.168.1.107:3100';
  const password='disposable-test-password';
  const lanUser=db.createUser('lan_test','lan@example.test',session.hashPassword(password));
  const loginRequest=(host,protocol)=>new Request('http://127.0.0.1:3000/api/auth/login',{
    method:'POST',headers:{host,'x-forwarded-proto':protocol,'content-type':'application/json'},
    body:JSON.stringify({identity:'lan_test',password}),
  });
  const lanLogin=await login.POST(loginRequest('192.168.1.107:3100','http'));
  assert.equal(lanLogin.status,200);
  const lanCookie=lanLogin.headers.get('set-cookie');
  assert.match(lanCookie,/HttpOnly/i);
  assert.match(lanCookie,/SameSite=lax/i);
  assert.match(lanCookie,/Max-Age=2592000/);
  assert.doesNotMatch(lanCookie,/;\s*Secure\b/i);
  const lanToken=lanCookie.split(';')[0].split('=')[1];
  setExpiry(lanToken,Date.now()+days);
  const lanViewer=await me.GET(new Request('http://127.0.0.1:3000/api/auth/me',{
    headers:{host:'192.168.1.107:3100',cookie:lanCookie.split(';')[0]},
  }));
  assert.equal((await lanViewer.json()).user.id,lanUser.id);
  assert.doesNotMatch(lanViewer.headers.get('set-cookie'),/;\s*Secure\b/i);
  for(const [host,protocol] of [['suiseikat.xyz','https'],['suiseikat.xyz','http'],['192.168.1.107:3100','https'],['192.168.1.108:3100','http']]) {
    const restricted=await login.POST(loginRequest(host,protocol));
    assert.match(restricted.headers.get('set-cookie'),/;\s*Secure\b/i,`${protocol}://${host}`);
  }
  console.log('PASS: 30-day renewal, hourly throttling, device isolation, invalid session rejection and dedicated LAN cookie policy');
} finally {db.db().close();globalThis.__suieikatCommunityDb=undefined;}
