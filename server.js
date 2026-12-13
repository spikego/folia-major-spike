/**
 * Folia SPIKE+ Cloud —— 云端多用户服务端
 * 单端口 HTTP 服务：静态托管前端 + 账号系统 + 用户数据隔离同步 + 分享 + 音源代理
 *
 * 零外部编译依赖：仅 express；密码用 Node 内置 crypto.scrypt；数据存储用 JSON 文件。
 */

import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SHARES_FILE = path.join(DATA_DIR, 'shares.json');
const DATA_ROOT = path.join(DATA_DIR, 'userdata');
const SECRET = process.env.FOLIA_SECRET || 'folia-spike-cloud-dev-secret-change-me';

// ---------- 持久化工具 ----------
function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, '{}');
  if (!fs.existsSync(SHARES_FILE)) fs.writeFileSync(SHARES_FILE, '{}');
}
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}
ensureDirs();

// ---------- 密码哈希 (scrypt) ----------
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  try {
    const [salt, hash] = stored.split(':');
    const test = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(test), Buffer.from(hash));
  } catch { return false; }
}

// ---------- 签名会话 token ----------
function signToken(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verifyToken(token) {
  try {
    const [body, sig] = token.split('.');
    const expect = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    // 30 天有效
    if (Date.now() - payload.iat > 30 * 24 * 3600 * 1000) return null;
    return payload;
  } catch { return null; }
}
function getSession(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)folia_sid=([^;]+)/);
  if (!m) return null;
  return verifyToken(decodeURIComponent(m[1]));
}
function requireAuth(req, res, next) {
  const s = getSession(req);
  if (!s) return res.status(401).json({ error: '未登录' });
  req.session = s;
  next();
}

// 用户数据文件路径
function userDataFile(userId) {
  return path.join(DATA_ROOT, `${userId}.json`);
}
function readUserData(userId) {
  return readJSON(userDataFile(userId), {});
}
function writeUserData(userId, data) {
  writeJSON(userDataFile(userId), data);
}

const app = express();
app.use(express.json({ limit: '12mb' }));

// ---------- 账号 API ----------
app.post('/api/auth/register', (req, res) => {
  const { username, password, invite } = req.body || {};
  const name = String(username || '').trim().toLowerCase();
  const pass = String(password || '');
  if (!name || name.length < 2 || name.length > 32) return res.status(400).json({ error: '用户名需 2-32 字符' });
  if (pass.length < 6) return res.status(400).json({ error: '密码至少 6 位' });
  const users = readJSON(USERS_FILE, {});
  if (users[name]) return res.status(409).json({ error: '用户名已存在' });
  // 首个注册的账号自动成为管理员/会员；其他账号默认普通成员（可凭邀请码成为会员）
  const isFirst = Object.keys(users).length === 0;
  const inviteCode = (process.env.FOLIA_INVITE_CODE || 'FOLIAVIP').toUpperCase();
  const isMember = isFirst || (invite && String(invite).trim().toUpperCase() === inviteCode);
  users[name] = {
    id: crypto.randomUUID(),
    username: name,
    displayName: String(username || '').trim(),
    passwordHash: hashPassword(pass),
    isMember,
    isAdmin: isFirst,
    createdAt: Date.now(),
  };
  writeJSON(USERS_FILE, users);
  writeUserData(users[name].id, {});
  const token = signToken({ uid: users[name].id, uname: name });
  res.setHeader('Set-Cookie', `folia_sid=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}`);
  res.json({ ok: true, user: publicUser(users[name]) });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const name = String(username || '').trim().toLowerCase();
  const users = readJSON(USERS_FILE, {});
  const u = users[name];
  if (!u || !verifyPassword(String(password || ''), u.passwordHash)) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }
  const token = signToken({ uid: u.id, uname: name });
  res.setHeader('Set-Cookie', `folia_sid=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}`);
  res.json({ ok: true, user: publicUser(u) });
});

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'folia_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});

function publicUser(u) {
  return { id: u.id, username: u.username, displayName: u.displayName, isMember: !!u.isMember, isAdmin: !!u.isAdmin, createdAt: u.createdAt };
}

app.get('/api/auth/me', (req, res) => {
  const s = getSession(req);
  if (!s) return res.json({ user: null });
  const users = readJSON(USERS_FILE, {});
  const u = users[s.uname];
  if (!u || u.id !== s.uid) return res.json({ user: null });
  res.json({ user: publicUser(u) });
});

// ---------- 用户数据同步 API（按用户隔离） ----------
app.get('/api/data', requireAuth, (req, res) => {
  res.json({ data: readUserData(req.session.uid) });
});

app.post('/api/data', requireAuth, (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: '数据格式错误' });
  }
  writeUserData(req.session.uid, req.body);
  res.json({ ok: true, savedAt: Date.now() });
});

// ---------- 分享 API：会员可分享，非会员凭链接试听 ----------
// 分享Ticket由会员签发，携带其 uid，有效期可设（默认3天）
app.post('/api/share/create', requireAuth, (req, res) => {
  const users = readJSON(USERS_FILE, {});
  const u = users[req.session.uname];
  if (!u || !u.isMember) return res.status(403).json({ error: '仅会员可创建分享' });
  const { payload, ttlDays } = req.body || {};
  const days = Math.min(30, Math.max(1, Number(ttlDays) || 3));
  const token = crypto.randomBytes(12).toString('base64url');
  const shares = readJSON(SHARES_FILE, {});
  shares[token] = {
    ownerId: u.id,
    ownerName: u.displayName,
    payload: payload && typeof payload === 'object' ? payload : {},
    createdAt: Date.now(),
    expiresAt: Date.now() + days * 24 * 3600 * 1000,
  };
  writeJSON(SHARES_FILE, shares);
  res.json({ ok: true, token, ttlDays: days });
});

app.get('/api/share/:token', (req, res) => {
  const shares = readJSON(SHARES_FILE, {});
  const s = shares[req.params.token];
  if (!s) return res.status(404).json({ error: '分享不存在' });
  if (Date.now() > s.expiresAt) return res.status(410).json({ error: '分享已过期' });
  res.json({ ok: true, ownerName: s.ownerName, payload: s.payload, expiresAt: s.expiresAt, isMemberShared: true });
});

app.get('/api/share/:token/owner-member', (req, res) => {
  const shares = readJSON(SHARES_FILE, {});
  const s = shares[req.params.token];
  if (!s || Date.now() > s.expiresAt) return res.json({ isMember: false });
  const users = readJSON(USERS_FILE, {});
  const owner = Object.values(users).find(u => u.id === s.ownerId);
  res.json({ isMember: !!(owner && owner.isMember), ownerName: s.ownerName });
});

// ---------- 管理：把某用户设为会员 ----------
app.post('/api/admin/set-member', requireAuth, (req, res) => {
  const users = readJSON(USERS_FILE, {});
  const me = users[req.session.uname];
  if (!me || !me.isAdmin) return res.status(403).json({ error: '无权限' });
  const { username, isMember } = req.body || {};
  const target = users[String(username || '').trim().toLowerCase()];
  if (!target) return res.status(404).json({ error: '用户不存在' });
  target.isMember = !!isMember;
  writeJSON(USERS_FILE, users);
  res.json({ ok: true, user: publicUser(target) });
});

// ---------- 健康检查 ----------
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'folia-spike-cloud', ts: Date.now() }));

// ---------- 静态前端 ----------
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Folia SPIKE+ Cloud 运行于 0.0.0.0:${PORT}`);
  const users = readJSON(USERS_FILE, {});
  console.log(`已注册用户数: ${Object.keys(users).length}`);
});
