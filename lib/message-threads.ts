import "server-only";
import { awardDiscussionXp, communityRewardStatus, db, listMessages } from "@/lib/community-db";
import { levelFromXp, type MessageReply, type PublicUser, type SiteNotification, type UserTier } from "@/lib/community-types";

export class ThreadError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export function messageKey(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) throw new ThreadError("留言编号不正确。");
  return value;
}
function visibleMessage(id: string) {
  const row = db().prepare("SELECT id,user_id,content FROM messages WHERE id=? AND deleted_at IS NULL").get(id) as { id: string; user_id: string | null; content: string } | undefined;
  if (!row) throw new ThreadError("这条留言已被删除或不存在。", 404);
  return row;
}
const replySelect = `SELECT r.*,u.username,u.avatar_name,u.tier,
  (SELECT COALESCE(SUM(amount),0) FROM xp_events x WHERE x.user_id=u.id) AS xp,
  target_user.username AS reply_to_name
  FROM message_replies r LEFT JOIN users u ON u.id=r.user_id
  LEFT JOIN message_replies target ON target.id=r.reply_to_id
  LEFT JOIN users target_user ON target_user.id=target.user_id`;
function mapReply(row: Record<string, unknown>, viewer: PublicUser | null): MessageReply {
  return { id: String(row.id), messageId: String(row.message_id), userId: row.user_id as string | null,
    name: String(row.username || "已注销用户"), content: String(row.content),
    replyToId: row.reply_to_id as string | null, replyToName: row.reply_to_name as string | null,
    createdAt: String(row.created_at), avatarUrl: row.avatar_name ? `/api/uploads/${row.avatar_name}` : null,
    tier: (row.tier || "free") as UserTier, level: levelFromXp(Number(row.xp || 0)),
    canDelete: Boolean(viewer && (viewer.role === "admin" || viewer.id === row.user_id)) };
}
export function readThread(id: string, viewer: PublicUser | null, actor: string | null, offset = 0, focus?: string | null) {
  visibleMessage(id);
  const database = db();
  if (!Number.isInteger(offset) || offset < 0 || offset > 100000) throw new ThreadError("页码不正确。");
  if (focus) {
    const target = database.prepare("SELECT created_at,id FROM message_replies WHERE id=? AND message_id=? AND deleted_at IS NULL").get(focus, id) as { created_at: string; id: string } | undefined;
    if (target) {
      const before = database.prepare("SELECT COUNT(*) AS n FROM message_replies WHERE message_id=? AND deleted_at IS NULL AND (created_at<? OR (created_at=? AND id<?))").get(id, target.created_at, target.created_at, target.id) as { n: number };
      offset = Math.floor(Number(before.n) / 30) * 30;
    }
  }
  const rows = database.prepare(`${replySelect} WHERE r.message_id=? AND r.deleted_at IS NULL ORDER BY r.created_at,r.id LIMIT 30 OFFSET ?`).all(id, offset) as Record<string, unknown>[];
  const count = database.prepare("SELECT COUNT(*) AS n FROM message_replies WHERE message_id=? AND deleted_at IS NULL").get(id) as { n: number };
  return { message: listMessages(1, viewer, actor, id)[0], replies: rows.map(row => mapReply(row, viewer)), total: Number(count.n), offset, hasMore: offset + rows.length < Number(count.n) };
}
export function createReply(user: PublicUser, id: string, value: unknown, replyTo: unknown, clientId: unknown) {
  return createReplyWithReward(user, id, value, replyTo, clientId).reply;
}
export function createReplyWithReward(user: PublicUser, id: string, value: unknown, replyTo: unknown, clientId: unknown) {
  const content = typeof value === "string" ? value.trim() : "";
  if (!content || content.length > 500) throw new ThreadError("回复需要填写，且不能超过 500 个字符。");
  if (typeof clientId !== "string" || !/^[0-9a-f-]{36}$/i.test(clientId)) throw new ThreadError("回复请求无效，请刷新后重试。");
  const replyToId = replyTo === null || replyTo === undefined ? null : messageKey(replyTo);
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    if (!database.prepare("SELECT id FROM users WHERE id=? AND disabled=0").get(user.id)) throw new ThreadError("请重新登录后回复。", 401);
    const message = visibleMessage(id);
    const previous = database.prepare(`${replySelect} WHERE r.user_id=? AND r.client_id=?`).get(user.id, clientId) as Record<string, unknown> | undefined;
    if (previous) {
      if (previous.message_id !== id || previous.content !== content || previous.reply_to_id !== replyToId || previous.deleted_at) throw new ThreadError("这个回复已提交，请刷新后再试。", 409);
      database.exec("COMMIT");
      return { reply: mapReply(previous, user), reward: { xpGained: 0, replayed: true, rewards: communityRewardStatus(user.id) } };
    }
    const target = replyToId ? database.prepare("SELECT user_id FROM message_replies WHERE id=? AND message_id=? AND deleted_at IS NULL").get(replyToId, id) as { user_id: string | null } | undefined : undefined;
    if (replyToId && !target) throw new ThreadError("要回复的内容已不存在，请刷新对话。", 404);
    const date = new Date(), now = date.toISOString();
    const recent = database.prepare("SELECT 1 FROM message_replies WHERE user_id=? AND created_at>? LIMIT 1").get(user.id, new Date(Date.now() - 10000).toISOString());
    if (recent) throw new ThreadError("回复太快了，请稍等 10 秒再发送。", 429);
    const replyId = crypto.randomUUID();
    database.prepare("INSERT INTO message_replies(id,message_id,user_id,reply_to_id,content,client_id,created_at) VALUES(?,?,?,?,?,?,?)").run(replyId, id, user.id, replyToId, content, clientId, now);
    const reward = awardDiscussionXp(user.id, "message_reply", replyId, date);
    // The original author and the directly addressed person each receive one notice.
    const recipients = new Set([message.user_id, target?.user_id].filter((recipient): recipient is string => Boolean(recipient && recipient !== user.id)));
    for (const recipient of recipients) database.prepare("INSERT INTO site_notifications(id,user_id,reply_id,created_at) VALUES(?,?,?,?)").run(crypto.randomUUID(), recipient, replyId, now);
    const row = database.prepare(`${replySelect} WHERE r.id=?`).get(replyId) as Record<string, unknown>;
    database.exec("COMMIT");
    return { reply: mapReply(row, user), reward };
  } catch (error) { database.exec("ROLLBACK"); throw error; }
}
export function removeReply(user: PublicUser, messageId: string, replyId: string) {
  visibleMessage(messageId);
  const result = db().prepare("UPDATE message_replies SET deleted_at=? WHERE id=? AND message_id=? AND deleted_at IS NULL AND (user_id=? OR ?='admin')").run(new Date().toISOString(), replyId, messageId, user.id, user.role);
  if (!Number(result.changes)) throw new ThreadError("回复不存在，或你没有删除权限。", 403);
}

const notificationFrom = `FROM site_notifications n JOIN message_replies r ON r.id=n.reply_id
  JOIN messages m ON m.id=r.message_id LEFT JOIN users u ON u.id=r.user_id
  WHERE n.user_id=? AND r.deleted_at IS NULL AND m.deleted_at IS NULL`;
export function readNotifications(user: PublicUser, limit: number) {
  const database = db();
  const count = database.prepare(`SELECT COUNT(*) AS total,MAX(n.rowid) AS cursor,SUM(CASE WHEN n.read_at IS NULL THEN 1 ELSE 0 END) AS unread ${notificationFrom}`).get(user.id) as { total: number; unread: number | null; cursor: number | null };
  const rows = database.prepare(`SELECT n.*,r.message_id,r.id AS reply_id,r.content,m.content AS message_content,u.username,u.avatar_name ${notificationFrom} ORDER BY n.created_at DESC,n.rowid DESC LIMIT ?`).all(user.id, limit) as Record<string, unknown>[];
  const items: SiteNotification[] = rows.map(row => ({ id: String(row.id), messageId: String(row.message_id), replyId: String(row.reply_id), actor: String(row.username || "已注销用户"), avatarUrl: row.avatar_name ? `/api/uploads/${row.avatar_name}` : null, content: String(row.content), messagePreview: String(row.message_content).slice(0, 120), createdAt: String(row.created_at), readAt: row.read_at as string | null, href: `/messages?thread=${encodeURIComponent(String(row.message_id))}&reply=${encodeURIComponent(String(row.reply_id))}#reply-${encodeURIComponent(String(row.reply_id))}` }));
  return { accountId: user.id, items, unreadCount: Number(count.unread ?? 0), total: Number(count.total), snapshotCursor: Number(count.cursor ?? 0) };
}
export function markNotificationRead(user: PublicUser, id: string | null, before: number | null) {
  const now = new Date().toISOString();
  if (id) db().prepare("UPDATE site_notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?").run(now, id, user.id);
  else {
    if (before === null || !Number.isSafeInteger(before) || before < 0) throw new ThreadError("消息状态不正确，请刷新后重试。");
    db().prepare("UPDATE site_notifications SET read_at=COALESCE(read_at,?) WHERE user_id=? AND rowid<=?").run(now, user.id, before);
  }
}
