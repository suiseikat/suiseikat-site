import "server-only";
import {createHash,randomUUID} from "node:crypto";
import {db} from "@/lib/community-db";
import {advanceTurn,placeBuilding,research,upgradeBuilding,demolish,BLUEPRINTS,TECHNOLOGIES,type BuildingKind,type Technology} from "@/lib/creative-colony";
import {makeTerrain,seedHash} from "@/lib/creative-terrain";
import {TURN_MS,NEW_SHIELD_MS,WAR_LOCK_MS,PAIR_COOLDOWN_MS,DEFEAT_SHIELD_MS,INTEL_MS,UNITS,createIsland,trainArmy,upgradeFort,parseArmy,resolveBattle,applySupplies,addLog,defensePower,settlementFrom,publicIsland,type IslandPlayer,type IslandSave,type IslandSnapshot,type BattleReport,type Intel,type UnitKind} from "@/lib/island-game";
export class IslandError extends Error{constructor(message:string,public status=400,public retryAfter?:number){super(message);}}
type PlayerRow={user_id:string;username:string;display_name:string;state_json:string;revision:number;created_at:number;shield_until:number;war_until:number;last_turn_at:number;last_attack_at:number;wins:number;losses:number};
let initialized=false;
function store(){const d=db();if(!initialized){d.exec(`
 CREATE TABLE IF NOT EXISTS island_players(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,state_json TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,shield_until INTEGER NOT NULL,war_until INTEGER NOT NULL DEFAULT 0,last_turn_at INTEGER NOT NULL,last_attack_at INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0,losses INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS island_battles(id TEXT PRIMARY KEY,attacker_id TEXT NOT NULL REFERENCES users(id),defender_id TEXT NOT NULL REFERENCES users(id),report_json TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS idx_island_battle_attacker ON island_battles(attacker_id,created_at DESC);
 CREATE INDEX IF NOT EXISTS idx_island_battle_defender ON island_battles(defender_id,created_at DESC);
 CREATE TABLE IF NOT EXISTS island_intel(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,report_json TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,target_id));
 CREATE TABLE IF NOT EXISTS island_commands(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,command_id TEXT NOT NULL,request_hash TEXT NOT NULL,result_json TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,command_id));
 CREATE INDEX IF NOT EXISTS idx_island_commands_time ON island_commands(user_id,created_at);
 `);initialized=true;}return d;}
function hydrate(r:PlayerRow):IslandPlayer{return{id:r.user_id,username:r.username,displayName:r.display_name,save:JSON.parse(r.state_json) as IslandSave,revision:r.revision,createdAt:r.created_at,shieldUntil:r.shield_until,warUntil:r.war_until,lastTurnAt:r.last_turn_at,lastAttackAt:r.last_attack_at,wins:r.wins,losses:r.losses};}
const SELECT="SELECT p.*,u.username,u.display_name FROM island_players p JOIN users u ON u.id=p.user_id WHERE u.disabled=0";
function player(id:string){const r=store().prepare(SELECT+" AND p.user_id=?").get(id) as PlayerRow|undefined;return r?hydrate(r):null;}
function update(p:IslandPlayer){store().prepare("UPDATE island_players SET state_json=?,revision=revision+1,shield_until=?,war_until=?,last_turn_at=?,last_attack_at=?,wins=?,losses=? WHERE user_id=? AND revision=?").run(JSON.stringify(p.save),p.shieldUntil,p.warUntil,p.lastTurnAt,p.lastAttackAt,p.wins,p.losses,p.id,p.revision);}
export function islandSnapshot(viewerId:string|null,visitId:string|null=null,now=Date.now()):IslandSnapshot{const d=store(),mine=viewerId?player(viewerId):null;const rows=d.prepare(SELECT+" ORDER BY p.created_at LIMIT 500").all() as PlayerRow[];const visited=visitId&&visitId!==viewerId?player(visitId):null;const intel=viewerId?(d.prepare("SELECT report_json FROM island_intel WHERE user_id=? AND created_at>?").all(viewerId,now-INTEL_MS) as {report_json:string}[]).map(r=>JSON.parse(r.report_json) as Intel):[];const reports=viewerId?(d.prepare("SELECT report_json FROM island_battles WHERE attacker_id=? OR defender_id=? ORDER BY created_at DESC,id DESC LIMIT 30").all(viewerId,viewerId) as {report_json:string}[]).map(r=>JSON.parse(r.report_json) as BattleReport):[];return{serverTime:now,viewerId,mine,settlements:rows.map(hydrate).map(settlementFrom),visited:visited?publicIsland(visited):null,intel,reports};}
function tileId(value:unknown){if(typeof value!=="number"||!Number.isSafeInteger(value)||value<0||value>=2520)throw new IslandError("地块坐标不正确。");return value;}
function canonical(value:unknown):string{if(Array.isArray(value))return'['+value.map(canonical).join(',')+']';if(value&&typeof value==="object")return'{'+Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';return JSON.stringify(value);}
export function islandCommand(userId:string,body:Record<string,unknown>,now=Date.now()):{notice:string;battleId?:string}{
 const allowed=new Set(['action','commandId','revision','kind','tile','tech','count','targetId','units','enabled','confirm']);if(Object.keys(body).some(k=>!allowed.has(k)))throw new IslandError("请求包含不支持的字段；资源和存档只能由服务器结算。");
 if(typeof body.commandId!=="string"||!/^[a-zA-Z0-9-]{16,80}$/.test(body.commandId))throw new IslandError("缺少有效的操作编号。");
 const d=store(),hash=createHash('sha256').update(canonical(body)).digest('hex');d.exec("BEGIN IMMEDIATE");
 try{
  const account=d.prepare("SELECT id FROM users WHERE id=? AND disabled=0").get(userId);if(!account)throw new IslandError("请重新登录。",401);
  const replay=d.prepare("SELECT request_hash,result_json FROM island_commands WHERE user_id=? AND command_id=?").get(userId,body.commandId) as {request_hash:string;result_json:string}|undefined;
  if(replay){if(replay.request_hash!==hash)throw new IslandError("操作编号已用于其他请求。",409);d.exec("COMMIT");return JSON.parse(replay.result_json);}
  const frequency=d.prepare("SELECT COUNT(*) AS n FROM island_commands WHERE user_id=? AND created_at>?").get(userId,now-60000) as {n:number};if(frequency.n>=60)throw new IslandError("操作过于频繁，请稍后再试。",429,60);
  let p=player(userId);let notice="",battleId:string|undefined;
  if(body.action==="create"){
   if(!p){const save=createIsland(`SUISEI-${seedHash(userId)}`);d.prepare("INSERT INTO island_players(user_id,state_json,created_at,shield_until,last_turn_at) VALUES(?,?,?,?,?)").run(userId,JSON.stringify(save),now,now+NEW_SHIELD_MS,now);notice="联机领地已建立。请选择合适的土地建设城镇；本机单人进度仍单独保留。";}else notice="你的联机领地已存在。";
  }else{
   if(!p)throw new IslandError("请先创建联机领地。");if(typeof body.revision!=="number"||!Number.isSafeInteger(body.revision)||body.revision!==p.revision)throw new IslandError("领地已更新，已为你重新同步。请确认后重试。",409);
   let save=p.save;const tiles=makeTerrain(save.seed,50,"island");
   if(body.action==="build"){
    const id=tileId(body.tile);if(typeof body.kind!=="string"||!Object.hasOwn(BLUEPRINTS,body.kind))throw new IslandError("建筑类型无效。");const result=placeBuilding(save.colony,tiles[id],body.kind as BuildingKind,tiles);if(result.error)throw new IslandError(result.error);save={...save,colony:result.state};notice=result.state.log[0];
   }else if(body.action==="turn"){
    if(now<p.lastTurnAt+TURN_MS)throw new IslandError("每 20 秒可结算一个回合，避免重复刷取资源。",429,Math.ceil((p.lastTurnAt+TURN_MS-now)/1000));const result=advanceTurn(save.colony);if(result.error)throw new IslandError(result.error);save=applySupplies({...save,colony:result.state});p={...p,lastTurnAt:now};notice=save.colony.log[0];
   }else if(body.action==="research"){
    if(typeof body.tech!=="string"||!Object.hasOwn(TECHNOLOGIES,body.tech))throw new IslandError("科技类型无效。");const result=research(save.colony,body.tech as Technology);if(result.error)throw new IslandError(result.error);save={...save,colony:result.state};notice=result.state.log[0];
   }else if(body.action==="upgrade"||body.action==="demolish"){
    const id=tileId(body.tile),result=body.action==="upgrade"?upgradeBuilding(save.colony,id):demolish(save.colony,id);if(result.error)throw new IslandError(result.error);save={...save,colony:result.state};notice=result.state.log[0];
   }else if(body.action==="train"){
    if(typeof body.kind!=="string"||!Object.hasOwn(UNITS,body.kind)||typeof body.count!=="number")throw new IslandError("兵种或数量不正确。");save=trainArmy(save,body.kind as UnitKind,body.count);notice=`训练完成：${body.count} 个${UNITS[body.kind as UnitKind].name}。`;save=addLog(save,notice);
   }else if(body.action==="fort"){
    save=upgradeFort(save);notice=`城防升至 ${save.fort} 级。`;save=addLog(save,notice);
   }else if(body.action==="pvp"){
    if(typeof body.enabled!=="boolean")throw new IslandError("请选择和平或交战模式。");if(body.enabled){if(body.confirm!==true)throw new IslandError("参战会解除保护，并至少保持交战状态 1 小时，请先确认。");if(save.colony.turn<10||!Object.values(save.colony.buildings).some(b=>b.kind==="town"))throw new IslandError("建立城镇并发展到第 10 回合后可加入 PVP。");p={...p,shieldUntil:now,warUntil:Math.max(p.warUntil,now+WAR_LOCK_MS)};save={...save,pvp:true};notice="已加入交战，保护已解除，1 小时后且近期无交战时可退出。";}else{if(p.warUntil>now)throw new IslandError("交战锁定期尚未结束，无法立即退出。");save={...save,pvp:false};notice="已转入和平模式，暂时无法进攻或被进攻。";}save=addLog(save,notice);
   }else if(body.action==="scout"||body.action==="attack"){
    if(typeof body.targetId!=="string"||body.targetId.length>80||body.targetId===userId)throw new IslandError("请选择其他玩家的领地。");const target=player(body.targetId);if(!target)throw new IslandError("该领地不存在或玩家已停用。",404);
    if(body.action==="scout"){
     if(!save.pvp||!target.save.pvp)throw new IslandError("侦察仅限双方已加入 PVP 的领地。");const existing=d.prepare("SELECT report_json,created_at FROM island_intel WHERE user_id=? AND target_id=?").get(userId,target.id) as {report_json:string;created_at:number}|undefined;
     if(existing&&existing.created_at>now-INTEL_MS){notice="已有有效侦察报告，未重复扣费。";}else{if(save.colony.stock.gold<5)throw new IslandError("侦察需要 5 金币。");save={...save,colony:{...save.colony,stock:{...save.colony.stock,gold:save.colony.stock.gold-5}}};const report:Intel={targetId:target.id,army:target.save.army,stock:target.save.colony.stock,defense:defensePower(target.save),createdAt:now,expiresAt:now+INTEL_MS};d.prepare("INSERT INTO island_intel VALUES(?,?,?,?) ON CONFLICT(user_id,target_id) DO UPDATE SET report_json=excluded.report_json,created_at=excluded.created_at").run(userId,target.id,JSON.stringify(report),now);notice="侦察完成，报告保留 5 分钟。数据为侦察时的快照。";}
    }else{
     if(body.confirm!==true)throw new IslandError("请先确认出征兵力和风险。");const recent=d.prepare("SELECT created_at FROM island_battles WHERE attacker_id=? AND defender_id=? ORDER BY created_at DESC LIMIT 1").get(userId,target.id) as {created_at:number}|undefined;if(recent&&recent.created_at+PAIR_COOLDOWN_MS>now)throw new IslandError("对同一玩家每小时最多进攻一次。",429,Math.ceil((recent.created_at+PAIR_COOLDOWN_MS-now)/1000));
     const sent=parseArmy(body.units),result=resolveBattle(p,target,sent,now,randomUUID());save=addLog(result.attacker,`${result.report.won?"远征获胜":"远征失利"}：对手 ${result.report.defenderName}，详情见战报。`);const targetSave=addLog(result.defender,`${result.report.won?"领地遭到突袭":"成功守住领地"}：来袭者 ${result.report.attackerName}，已获得 15 分钟保护。`);
     p={...p,lastAttackAt:now,warUntil:now+WAR_LOCK_MS,wins:p.wins+(result.report.won?1:0),losses:p.losses+(result.report.won?0:1)};update({...target,save:targetSave,shieldUntil:now+DEFEAT_SHIELD_MS,warUntil:now+WAR_LOCK_MS,wins:target.wins+(result.report.won?0:1),losses:target.losses+(result.report.won?1:0)});
     battleId=result.report.id;d.prepare("INSERT INTO island_battles VALUES(?,?,?,?,?)").run(battleId,userId,target.id,JSON.stringify(result.report),now);d.prepare("DELETE FROM island_intel WHERE user_id=? AND target_id=?").run(userId,target.id);notice=result.report.won?"远征获胜，资源与战损已结算。":"远征失利，战损已结算。";
    }
   }else throw new IslandError("不支持的操作。");
   update({...p,save});
  }
  const result={notice,...(battleId?{battleId}:{})};d.prepare("INSERT INTO island_commands VALUES(?,?,?,?,?)").run(userId,body.commandId,hash,JSON.stringify(result),now);d.prepare("DELETE FROM island_commands WHERE created_at<?").run(now-7*86400_000);d.exec("COMMIT");return result;
 }catch(error){d.exec("ROLLBACK");throw error;}
}
