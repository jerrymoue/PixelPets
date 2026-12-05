'use strict';

/**
 * 萌宠图鉴 · 社交服务端
 * 纯 Node.js，无第三方依赖；数据保存在同目录 data.json
 * 启动：node server.js   （默认端口 3000）
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const ONLINE_MS = 2 * 60 * 1000;          // 2 分钟内有心跳即视为在线
const ADVENTURE_MS = parseInt(process.env.ADVENTURE_MS || String(10 * 60 * 1000), 10); // 默认 10 分钟
const ACTION_LIMIT = 5;                   // 每日对每位好友的每种互动上限
const ADVENTURE_DAILY_LIMIT = 3;          // 每日冒险次数上限
const MAX_FRIENDS = 50;
const MAX_FRIEND_REQS = 30;
const MAX_NOTIFICATIONS = 40;

/* ---------------- 存储 ---------------- */
let db = { users: {}, sparks: {}, messages: {}, seq: 1 };
try {
  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  const d = JSON.parse(raw);
  if (d && d.users) db = d;
} catch (e) { /* 首次启动 */ }
if (!db.users) db.users = {};
if (!db.sparks) db.sparks = {};
if (!db.messages) db.messages = {};
if (!db.seq) db.seq = 1;

const MAX_MESSAGES = 200;        // 每个会话最多保留的消息条数
const CHAT_MAX_LEN = 200;        // 单条消息最大字符数

function save() {
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    console.error('[save]', e.message);
  }
}

/* 每个用户注册时分配一个独一无二的数字编号，用于加好友；旧用户启动时补齐 */
if (!db.uidSeq) {
  let max = 100000;
  for (const id in db.users) {
    const u = db.users[id];
    if (!u.uid) u.uid = ++max;
    else if (Number(u.uid) > max) max = Number(u.uid);
  }
  db.uidSeq = max;
  save();
}
function nextUid() {
  db.uidSeq = Number(db.uidSeq || 100000) + 1;
  return db.uidSeq;
}

function nextId(prefix) {
  db.seq += 1;
  return prefix + db.seq.toString(36) + crypto.randomBytes(3).toString('hex');
}

/* ---------------- 工具 ---------------- */
function clamp(n, lo, hi) {
  n = Number(n);
  if (!isFinite(n)) n = lo;
  return Math.max(lo, Math.min(hi, n));
}

function cleanName(v, fallback) {
  const s = String(v == null ? '' : v).replace(/[\r\n\t]/g, ' ').trim().slice(0, 12);
  return s || fallback;
}

const PET_NAMES = {
  tabby: '中华田园猫（橘）', labrador: '拉布拉多', golden_retriever: '金毛寻回犬',
  shiba: '柴犬', corgi: '柯基', husky: '哈士奇', garfield: '加菲猫（异国短毛）',
  british_shorthair: '英短蓝猫', ragdoll: '布偶猫', rabbit_lop: '荷兰垂耳兔',
  hamster: '金丝熊仓鼠', hedgehog: '四趾刺猬', chinchilla: '龙猫',
  cockatiel: '玄凤鹦鹉', callduck: '柯尔鸭', panda: '大熊猫', mini_pig: '小香猪', alpaca: '羊驼'
};

function cleanPet(p) {
  p = p || {};
  const key = String(p.key || 'tabby').replace(/[^a-z_]/gi, '').slice(0, 24) || 'tabby';
  const name = String(p.name || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 8);
  return {
    key: key,
    name: name || PET_NAMES[key] || '宠物',
    level: Math.round(clamp(p.level, 1, 99)),
    hunger: Math.round(clamp(p.hunger, 0, 100)),
    mood: Math.round(clamp(p.mood, 0, 100)),
    health: Math.round(clamp(p.health, 0, 100))
  };
}

/* 以北京时间计算日期，避免服务器 UTC 跨日 */
function dayKey(offsetDays) {
  const ms = Date.now() + 8 * 3600 * 1000 - (offsetDays || 0) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return { salt: salt, hash: hash };
}
function verifyPassword(u, pw) {
  if (!u || !u.pwd || !u.pwd.salt || !u.pwd.hash) return false;
  const h = crypto.scryptSync(String(pw), u.pwd.salt, 32);
  const saved = Buffer.from(u.pwd.hash, 'hex');
  return saved.length === h.length && crypto.timingSafeEqual(h, saved);
}
function cleanPhone(v) {
  const s = String(v == null ? '' : v).replace(/\D/g, '').slice(0, 11);
  if (!s) return '';
  return /^1[3-9]\d{9}$/.test(s) ? s : null;
}
function findByName(name) {
  const low = String(name || '').toLowerCase();
  for (const id in db.users) {
    if (String(db.users[id].name || '').toLowerCase() === low) return db.users[id];
  }
  return null;
}
function findByPhone(phone) {
  for (const id in db.users) {
    if (db.users[id].phone === phone) return db.users[id];
  }
  return null;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function findByCode(code) {
  code = String(code || '').trim().toUpperCase();
  if (!code) return null;
  for (const id in db.users) {
    if (db.users[id].code === code) return db.users[id];
  }
  return null;
}
function newCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  } while (findByCode(code));
  return code;
}
function findByUid(uid) {
  const n = parseInt(uid, 10);
  if (!isFinite(n) || n <= 0) return null;
  for (const id in db.users) {
    if (Number(db.users[id].uid) === n) return db.users[id];
  }
  return null;
}

function auth(id, token) {
  const u = db.users[String(id || '')];
  return u && u.token === String(token || '') ? u : null;
}

function petNick(u) {
  if (!u || !u.pet) return '它';
  return u.pet.name || PET_NAMES[u.pet.key] || '它';
}

function addNotif(uid, data) {
  const u = db.users[uid];
  if (!u) return;
  u.notifications.unshift(Object.assign({
    id: nextId('n'),
    at: Date.now(),
    read: false
  }, data));
  if (u.notifications.length > MAX_NOTIFICATIONS) {
    u.notifications.length = MAX_NOTIFICATIONS;
  }
}

/* ---------------- 火花 ---------------- */
function pairKey(a, b) {
  return [a, b].sort().join('|');
}
function currentSparkDays(s) {
  if (!s || !s.days) return 0;
  if (s.lastDay === dayKey() || s.lastDay === dayKey(1)) return s.days;
  return 0;
}
function touchSpark(a, b) {
  const key = pairKey(a.id, b.id);
  const today = dayKey();
  let s = db.sparks[key];
  if (!s) s = db.sparks[key] = { a: a.id, b: b.id, days: 0, lastDay: '' };
  if (s.lastDay === today) return s;
  s.days = (s.lastDay === dayKey(1)) ? (s.days || 0) + 1 : 1;
  s.lastDay = today;
  addNotif(a.id, {
    type: 'spark', from: b.id, fromName: b.name,
    text: '和 ' + b.name + ' 的火花续上了 · 第 ' + s.days + ' 天'
  });
  addNotif(b.id, {
    type: 'spark', from: a.id, fromName: a.name,
    text: '和 ' + a.name + ' 的火花续上了 · 第 ' + s.days + ' 天'
  });
  return s;
}

/* ---------------- 互动次数 ---------------- */
function actionState(u, friendId) {
  const today = dayKey();
  let a = u.actions[friendId];
  if (!a || a.day !== today) {
    a = { day: today, pet: 0, feed: 0, play: 0 };
    u.actions[friendId] = a;
  }
  return a;
}
function actionRemain(u, friendId) {
  const a = actionState(u, friendId);
  return {
    pet: Math.max(0, ACTION_LIMIT - a.pet),
    feed: Math.max(0, ACTION_LIMIT - a.feed),
    play: Math.max(0, ACTION_LIMIT - a.play)
  };
}

/* ---------------- 冒险次数 ---------------- */
function adventureQuota(u) {
  const today = dayKey();
  if (!u.advDay || u.advDay.day !== today) u.advDay = { day: today, count: 0 };
  const used = Math.max(0, Math.min(ADVENTURE_DAILY_LIMIT, Math.round(Number(u.advDay.count) || 0)));
  return { limit: ADVENTURE_DAILY_LIMIT, used: used, left: Math.max(0, ADVENTURE_DAILY_LIMIT - used) };
}

/* ---------------- 好友申请 ---------------- */
function friendRequestsView(me) {
  const out = [];
  (me.friendReqs || []).forEach(function (r) {
    const u = db.users[r.from];
    if (!u || me.friends.indexOf(u.id) >= 0) return;
    out.push({
      id: u.id,
      name: u.name,
      uid: u.uid,
      online: (Date.now() - (u.lastSeen || 0)) < ONLINE_MS,
      pet: u.pet,
      at: r.at || 0
    });
  });
  return out.sort(function (a, b) { return b.at - a.at; }).slice(0, 20);
}

function becomeFriends(a, b) {
  if (a.friends.indexOf(b.id) < 0 && a.friends.length >= MAX_FRIENDS) {
    return { ok: false, error: '好友数量已达上限' };
  }
  if (b.friends.indexOf(a.id) < 0 && b.friends.length >= MAX_FRIENDS) {
    return { ok: false, error: '对方的好友数量已达上限' };
  }
  if (a.friends.indexOf(b.id) < 0) a.friends.push(b.id);
  if (b.friends.indexOf(a.id) < 0) b.friends.push(a.id);
  a.friendReqs = (a.friendReqs || []).filter(function (r) { return r.from !== b.id; });
  b.friendReqs = (b.friendReqs || []).filter(function (r) { return r.from !== a.id; });
  return { ok: true };
}

/* ---------------- 用户 ---------------- */
function createUser(name, pet, password, phone) {
  const id = nextId('u');
  const code = newCode();
  const u = {
    id: id,
    code: code,
    uid: nextUid(),
    token: crypto.randomBytes(24).toString('hex'),
    name: cleanName(name, '铲屎官' + code.slice(0, 4)),
    pwd: password ? hashPassword(password) : null,
    phone: phone || '',
    pet: cleanPet(pet),
    lastSeen: Date.now(),
    createdAt: Date.now(),
    friends: [],
    friendReqs: [],
    petBy: {},
    actions: {},
    notifications: [],
    adventures: {},
    advDay: { day: dayKey(), count: 0 },
    chatRead: {},
    pending: { hunger: 0, mood: 0, health: 0 }
  };
  db.users[id] = u;
  save();
  return u;
}

function nameTaken(name) {
  return !!findByName(name);
}

function apiRegister(body) {
  const name = cleanName(body.name, '');
  if (!name) return { ok: false, error: '请先给自己取个名字' };
  const password = String(body.password == null ? '' : body.password);
  if (password.length < 6) return { ok: false, error: '密码至少 6 位' };
  if (password.length > 64) return { ok: false, error: '密码太长了' };
  const phone = cleanPhone(body.phone);
  if (phone === null) return { ok: false, error: '手机号格式不对' };
  if (nameTaken(name)) return { ok: false, error: '这个名字已经有人用了，换一个吧', nameTaken: true };
  if (phone && findByPhone(phone)) {
    return { ok: false, error: '这个手机号已经绑定了其他账号', phoneTaken: true };
  }
  const u = createUser(name, body.pet, password, phone);
  u.lastSeen = Date.now();
  save();
  return syncPayload(u, u.pet);
}

function apiLogin(body) {
  const account = String(body.account == null ? '' : body.account).trim();
  const password = String(body.password == null ? '' : body.password);
  if (!account || !password) return { ok: false, error: '请输入账号和密码' };
  const u = /^1[3-9]\d{9}$/.test(account) ? findByPhone(account) : findByName(account);
  if (!u || !verifyPassword(u, password)) return { ok: false, error: '账号或密码不对' };
  ensureUser(u);
  u.lastSeen = Date.now();
  save();
  return syncPayload(u, u.pet);
}

function ensureUser(u) {
  u.friends = Array.isArray(u.friends) ? u.friends : [];
  u.friendReqs = Array.isArray(u.friendReqs)
    ? u.friendReqs.filter(function (r) { return r && typeof r.from === 'string'; })
    : [];
  u.advDay = (u.advDay && typeof u.advDay === 'object') ? u.advDay : { day: '', count: 0 };
  u.petBy = u.petBy || {};
  u.actions = u.actions || {};
  u.notifications = Array.isArray(u.notifications) ? u.notifications : [];
  u.adventures = u.adventures || {};
  u.chatRead = u.chatRead || {};
  u.pending = Object.assign({ hunger: 0, mood: 0, health: 0 }, u.pending || {});
  if (!u.uid) u.uid = nextUid();
  u.pet = cleanPet(u.pet);
}

/* ---------------- 聊天 ---------------- */
function chatPairKey(a, b) { return pairKey(a, b); }
function chatList(a, b) {
  const k = chatPairKey(a, b);
  let arr = db.messages[k];
  if (!arr) { arr = []; db.messages[k] = arr; }
  return arr;
}
function messageView(m) {
  return { id: m.id, from: m.from, text: m.text, at: m.at };
}
/* 对方发给我、且我尚未读到的消息条数 */
function chatUnreadCount(me, fromId) {
  const arr = db.messages[chatPairKey(me.id, fromId)];
  if (!arr || !arr.length) return 0;
  const since = Number(me.chatRead && me.chatRead[fromId]) || 0;
  let n = 0;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].from === fromId && arr[i].at > since) n++;
  }
  return n;
}

function friendView(me, f) {
  const spark = db.sparks[pairKey(me.id, f.id)];
  const today = dayKey();
  const iPetted = me.petBy[f.id] === today;
  const theyPetted = f.petBy[me.id] === today;
  const adv = me.adventures[f.id];
  return {
    id: f.id,
    name: f.name,
    code: f.code,
    uid: f.uid,
    online: (Date.now() - (f.lastSeen || 0)) < ONLINE_MS,
    pet: f.pet,
    sparkDays: currentSparkDays(spark),
    iPetted: iPetted,
    theyPetted: theyPetted,
    mutualToday: iPetted && theyPetted,
    actions: actionRemain(me, f.id),
    chatUnread: chatUnreadCount(me, f.id),
    adventure: adv ? {
      startedAt: adv.startedAt,
      endsAt: adv.endsAt,
      claimed: !!adv.claimed,
      result: adv.result || null
    } : null
  };
}

function notificationView(u) {
  return u.notifications.slice(0, 30).map(function (n) {
    return {
      id: n.id, type: n.type, from: n.from, fromName: n.fromName,
      text: n.text, at: n.at, read: !!n.read
    };
  });
}

function syncPayload(me, mergedPet) {
  const friends = me.friends
    .map(function (id) { return db.users[id]; })
    .filter(Boolean)
    .map(function (f) { return friendView(me, f); });
  const unread = me.notifications.filter(function (n) { return !n.read; }).length;
  return {
    ok: true,
    serverTime: Date.now(),
    me: { id: me.id, code: me.code, uid: me.uid, name: me.name },
    token: me.token,
    pet: mergedPet || me.pet,
    friends: friends,
    friendReqs: friendRequestsView(me),
    adventureQuota: adventureQuota(me),
    notifications: notificationView(me),
    unread: unread
  };
}

/* ---------------- 接口实现 ---------------- */
function apiSync(body) {
  let me = auth(body.id, body.token);
  let merged = null;

  if (me) {
    ensureUser(me);
    if (body.pet) {
      const p = cleanPet(body.pet);
      const pend = me.pending || {};
      p.hunger = Math.round(clamp(p.hunger + (pend.hunger || 0), 0, 100));
      p.mood = Math.round(clamp(p.mood + (pend.mood || 0), 0, 100));
      p.health = Math.round(clamp(p.health + (pend.health || 0), 0, 100));
      me.pet = p;
      me.pending = { hunger: 0, mood: 0, health: 0 };
      merged = p;
    }
    me.lastSeen = Date.now();
  } else {
    return { ok: false, error: '请先注册账号', needRegister: true };
  }

  save();
  return syncPayload(me, merged);
}

function apiAddFriend(me, body) {
  ensureUser(me);
  let target = null;
  if (body.uid !== undefined && body.uid !== '') target = findByUid(body.uid);
  if (!target) target = findByCode(body.code);
  if (!target) return { ok: false, error: '没有找到这个编号' };
  if (target.id === me.id) return { ok: false, error: '不能添加自己' };
  if (me.friends.indexOf(target.id) >= 0) return { ok: false, error: '你们已经是好友了' };
  ensureUser(target);

  const inbound = (me.friendReqs || []).some(function (r) { return r.from === target.id; });
  if (inbound) {
    // 双方都发过申请，直接互相通过
    const res = becomeFriends(me, target);
    if (!res.ok) return res;
    addNotif(target.id, {
      type: 'friend', from: me.id, fromName: me.name,
      text: me.name + ' 通过了你的好友申请，你们成为好友了'
    });
    save();
    const payload = syncPayload(me, me.pet);
    payload.friend = friendView(me, target);
    return payload;
  }

  if ((target.friendReqs || []).some(function (r) { return r.from === me.id; })) {
    return { ok: false, error: '已经发送过好友申请，等对方同意吧' };
  }
  if ((target.friendReqs || []).length >= MAX_FRIEND_REQS) {
    return { ok: false, error: '对方的好友申请太多了，稍后再试' };
  }

  target.friendReqs.push({ from: me.id, at: Date.now() });
  addNotif(target.id, {
    type: 'friend', from: me.id, fromName: me.name,
    text: me.name + ' 想加你为好友，去社交页确认'
  });
  save();
  return { ok: true, pending: true, request: { name: target.name, uid: target.uid } };
}

function apiFriendAccept(me, body) {
  ensureUser(me);
  const from = db.users[String(body.from || body.target || '')];
  if (!from) return { ok: false, error: '这条好友申请已失效' };
  if (me.friends.indexOf(from.id) >= 0) {
    me.friendReqs = (me.friendReqs || []).filter(function (r) { return r.from !== from.id; });
    save();
    return { ok: false, error: '你们已经是好友了' };
  }
  const hasReq = (me.friendReqs || []).some(function (r) { return r.from === from.id; });
  if (!hasReq) return { ok: false, error: '没有找到这条好友申请' };
  ensureUser(from);
  const res = becomeFriends(me, from);
  if (!res.ok) return res;
  addNotif(from.id, {
    type: 'friend', from: me.id, fromName: me.name,
    text: me.name + ' 同意了你的好友申请，你们成为好友了'
  });
  save();
  const payload = syncPayload(me, me.pet);
  payload.friend = friendView(me, from);
  return payload;
}

function apiFriendDecline(me, body) {
  ensureUser(me);
  const id = String(body.from || body.target || '');
  me.friendReqs = (me.friendReqs || []).filter(function (r) { return r.from !== id; });
  save();
  return syncPayload(me, me.pet);
}

function apiRename(me, body) {
  ensureUser(me);
  const name = cleanName(body.name, '');
  if (!name) return { ok: false, error: '请输入新的名字' };
  if (name === me.name) return { ok: false, error: '新名字和现在的一样' };
  const other = findByName(name);
  if (other && other.id !== me.id) return { ok: false, error: '这个名字已经有人用了，换一个吧', nameTaken: true };

  const oldName = me.name || '好友';
  me.name = name;
  me.friends.forEach(function (id) {
    const f = db.users[id];
    if (!f) return;
    addNotif(f.id, {
      type: 'rename', from: me.id, fromName: name,
      text: oldName + ' 改名为 ' + name
    });
  });
  save();
  return syncPayload(me, me.pet);
}

function apiRemoveFriend(me, body) {
  ensureUser(me);
  const target = db.users[String(body.target || '')];
  if (!target) return { ok: false, error: '好友不存在' };
  me.friends = me.friends.filter(function (id) { return id !== target.id; });
  target.friends = (target.friends || []).filter(function (id) { return id !== me.id; });
  delete me.adventures[target.id];
  delete me.actions[target.id];
  save();
  return syncPayload(me, me.pet);
}

function apiInteract(me, body) {
  ensureUser(me);
  const target = db.users[String(body.target || '')];
  if (!target || me.friends.indexOf(target.id) < 0) {
    return { ok: false, error: '对方还不是你的好友' };
  }
  ensureUser(target);
  const type = String(body.type || '');
  if (['pet', 'feed', 'play'].indexOf(type) < 0) {
    return { ok: false, error: '未知的互动方式' };
  }

  const acts = actionState(me, target.id);
  if (acts[type] >= ACTION_LIMIT) {
    return { ok: false, error: '今天对 TA 的' + ({ pet: '抚摸', feed: '喂食', play: '玩耍' }[type]) + '次数用完了' };
  }
  acts[type] += 1;

  const pet = target.pet;
  const nick = petNick(target);
  if (type === 'pet') {
    target.pending.mood += 6;
    target.pending.health += 1;
    addNotif(target.id, {
      type: 'pet', from: me.id, fromName: me.name,
      text: me.name + ' 轻轻抚摸了 ' + nick
    });
    me.petBy[target.id] = dayKey();
    if (target.petBy[me.id] === dayKey()) touchSpark(me, target);
  } else if (type === 'feed') {
    target.pending.hunger += 12;
    target.pending.mood += 3;
    addNotif(target.id, {
      type: 'feed', from: me.id, fromName: me.name,
      text: me.name + ' 给 ' + nick + ' 喂了好吃的'
    });
  } else {
    target.pending.mood += 14;
    target.pending.hunger -= 4;
    addNotif(target.id, {
      type: 'play', from: me.id, fromName: me.name,
      text: me.name + ' 陪 ' + nick + ' 玩了一会儿'
    });
  }

  save();
  return {
    ok: true,
    actions: actionRemain(me, target.id),
    friend: friendView(me, target),
    sparkDays: currentSparkDays(db.sparks[pairKey(me.id, target.id)])
  };
}

function apiAdventureStart(me, body) {
  ensureUser(me);
  const target = db.users[String(body.target || '')];
  if (!target || me.friends.indexOf(target.id) < 0) {
    return { ok: false, error: '对方还不是你的好友' };
  }
  ensureUser(target);
  const quota = adventureQuota(me);
  if (quota.left <= 0) {
    return { ok: false, error: '今天的冒险次数用完了，明天再来吧', adventureQuota: quota };
  }
  const old = me.adventures[target.id];
  if (old && !old.claimed) {
    return { ok: false, error: '你们已经在外玩耍啦' };
  }
  const now = Date.now();
  me.adventures[target.id] = {
    startedAt: now,
    endsAt: now + ADVENTURE_MS,
    claimed: false,
    result: null
  };
  me.advDay.count = quota.used + 1;
  addNotif(target.id, {
    type: 'adventure', from: me.id, fromName: me.name,
    text: me.name + ' 带着 ' + petNick(target) + ' 出去玩耍了'
  });
  save();
  return { ok: true, friend: friendView(me, target), adventureQuota: adventureQuota(me) };
}

const ADVENTURE_ITEMS = ['jerky', 'fish', 'bread', 'ball', 'yarn', 'wipe'];

function apiAdventureClaim(me, body) {
  ensureUser(me);
  const target = db.users[String(body.target || '')];
  if (!target) return { ok: false, error: '好友不存在' };
  const adv = me.adventures[target.id];
  if (!adv) return { ok: false, error: '还没有一起出去玩耍' };
  if (adv.claimed) return { ok: false, error: '这次冒险已经结算过了' };
  const left = adv.endsAt - Date.now();
  if (left > 0) {
    return { ok: false, error: '它们还在外面，' + Math.ceil(left / 1000) + ' 秒后回来', left: left };
  }

  let result;
  if (crypto.randomInt(100) < 62) {
    const item = crypto.randomInt(100) < 25
      ? ADVENTURE_ITEMS[crypto.randomInt(ADVENTURE_ITEMS.length)]
      : null;
    result = {
      outcome: 'reward',
      coins: 8 + crypto.randomInt(18),
      exp: 6 + crypto.randomInt(10),
      item: item,
      text: '它们带回了好东西！'
    };
  } else {
    result = {
      outcome: 'punish',
      coins: -(4 + crypto.randomInt(9)),
      mood: -(4 + crypto.randomInt(9)),
      hunger: -(3 + crypto.randomInt(8)),
      text: '路上遇到点小麻烦，破费了一些。'
    };
  }
  adv.claimed = true;
  adv.result = result;
  adv.claimedAt = Date.now();

  addNotif(target.id, {
    type: 'adventure',
    from: me.id,
    fromName: me.name,
    text: me.name + ' 和 ' + petNick(target) + ' 冒险归来：' + result.text
  });
  save();
  return { ok: true, result: result, friend: friendView(me, target), adventureQuota: adventureQuota(me) };
}

function apiRead(me, body) {
  ensureUser(me);
  // 注意：body.id 是鉴权用的用户 id，永远非空；单条已读请用 body.nid（通知 id）
  const nid = body.nid ? String(body.nid) : '';
  if (nid) {
    me.notifications.forEach(function (n) { if (n.id === nid) n.read = true; });
  } else {
    me.notifications.forEach(function (n) { n.read = true; });
  }
  save();
  return { ok: true, unread: me.notifications.filter(function (n) { return !n.read; }).length };
}

function cleanChatText(v) {
  return String(v == null ? '' : v).replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX_LEN);
}

function apiChatSend(me, body) {
  ensureUser(me);
  const target = db.users[String(body.target || '')];
  if (!target || me.friends.indexOf(target.id) < 0) {
    return { ok: false, error: '对方还不是你的好友' };
  }
  ensureUser(target);
  const text = cleanChatText(body.text);
  if (!text) return { ok: false, error: '消息不能为空' };
  const arr = chatList(me.id, target.id);
  const msg = { id: nextId('c'), from: me.id, text: text, at: Date.now() };
  arr.push(msg);
  if (arr.length > MAX_MESSAGES) arr.splice(0, arr.length - MAX_MESSAGES);
  save();
  return { ok: true, message: messageView(msg) };
}

function apiChatPull(me, body) {
  ensureUser(me);
  const target = db.users[String(body.target || '')];
  if (!target || me.friends.indexOf(target.id) < 0) {
    return { ok: false, error: '对方还不是你的好友' };
  }
  const arr = chatList(me.id, target.id);
  const recent = arr.slice(-50).map(messageView);
  let unread = 0;
  if (body.markRead) {
    let maxAt = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].from === target.id && arr[i].at > maxAt) maxAt = arr[i].at;
    }
    if (maxAt > 0) me.chatRead[target.id] = maxAt;
    save();
  } else {
    unread = chatUnreadCount(me, target.id);
  }
  return { ok: true, messages: recent, unread: unread };
}

/* ---------------- HTTP ---------------- */
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req, cb) {
  let size = 0;
  const chunks = [];
  req.on('data', function (c) {
    size += c.length;
    if (size > 256 * 1024) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', function () {
    if (!chunks.length) return cb({});
    try { cb(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
    catch (e) { cb(null); }
  });
}

const server = http.createServer(function (req, res) {
  if (req.method === 'OPTIONS') return send(res, 200, { ok: true });

  const url = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && (url === '/' || url === '/api/health')) {
    return send(res, 200, {
      ok: true,
      service: 'pixelpets-social',
      users: Object.keys(db.users).length,
      time: new Date().toISOString()
    });
  }

  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method not allowed' });

  readBody(req, function (body) {
    if (body === null) return send(res, 400, { ok: false, error: 'bad json' });
    try {
      let out;
      if (url === '/api/sync') {
        out = apiSync(body);
      } else if (url === '/api/register') {
        out = apiRegister(body);
      } else if (url === '/api/login') {
        out = apiLogin(body);
      } else {
        const me = auth(body.id, body.token);
        if (!me) return send(res, 200, { ok: false, error: '登录状态已失效，请重新进入社交页', needInit: true });
        ensureUser(me);
        if (url === '/api/friend/add') out = apiAddFriend(me, body);
        else if (url === '/api/friend/remove') out = apiRemoveFriend(me, body);
        else if (url === '/api/friend/accept') out = apiFriendAccept(me, body);
        else if (url === '/api/friend/decline') out = apiFriendDecline(me, body);
        else if (url === '/api/me/rename') out = apiRename(me, body);
        else if (url === '/api/interact') out = apiInteract(me, body);
        else if (url === '/api/adventure/start') out = apiAdventureStart(me, body);
        else if (url === '/api/adventure/claim') out = apiAdventureClaim(me, body);
        else if (url === '/api/read') out = apiRead(me, body);
        else if (url === '/api/chat/send') out = apiChatSend(me, body);
        else if (url === '/api/chat/pull') out = apiChatPull(me, body);
        else out = { ok: false, error: 'not found' };
      }
      send(res, 200, out);
    } catch (e) {
      console.error('[api]', url, e);
      send(res, 500, { ok: false, error: 'server error' });
    }
  });
});

server.listen(PORT, '0.0.0.0', function () {
  console.log('PixelPets social server listening on :' + PORT);
});
