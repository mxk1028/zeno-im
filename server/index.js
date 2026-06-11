import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const dataDir = join(rootDir, 'data');
const usersFile = join(dataDir, 'users.json');

const port = Number(process.env.ZENO_API_PORT || 8787);
const openimApiAddr = process.env.OPENIM_API_ADDR || 'http://192.168.31.199:10002';
const openimWsAddr = process.env.OPENIM_WS_ADDR || 'ws://192.168.31.199:10001';
const openimAdminUserID = process.env.OPENIM_ADMIN_USER_ID || 'imAdmin';
const openimAdminSecret = process.env.OPENIM_ADMIN_SECRET;

const userIDPattern = /^[A-Za-z0-9_]{3,32}$/;

async function ensureStore() {
  await mkdir(dataDir, { recursive: true });
  if (!existsSync(usersFile)) {
    await writeFile(usersFile, JSON.stringify({ users: [] }, null, 2), 'utf8');
  }
}

async function readUsers() {
  await ensureStore();
  const raw = await readFile(usersFile, 'utf8');
  return JSON.parse(raw);
}

async function writeUsers(store) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(usersFile, JSON.stringify(store, null, 2), 'utf8');
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = pbkdf2Sync(password, salt, 120000, 32, 'sha256').toString('hex');
  return { salt, hash };
}

function verifyPassword(password, record) {
  const next = hashPassword(password, record.passwordSalt).hash;
  return timingSafeEqual(Buffer.from(next, 'hex'), Buffer.from(record.passwordHash, 'hex'));
}

function json(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 64) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('请求格式不正确'));
      }
    });
    req.on('error', reject);
  });
}

async function postOpenIM(path, body, token) {
  const response = await fetch(`${openimApiAddr}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      operationID: `zeno-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      ...(token ? { token } : {}),
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`OpenIM HTTP ${response.status}`);
  }

  const payload = await response.json();
  if (payload.errCode !== 0) {
    throw new Error(payload.errDlt || payload.errMsg || `OpenIM errCode ${payload.errCode}`);
  }

  return payload.data;
}

async function getAdminToken() {
  if (!openimAdminSecret) {
    throw new Error('服务端缺少 OPENIM_ADMIN_SECRET 环境变量');
  }
  const data = await postOpenIM('/auth/get_admin_token', {
    userID: openimAdminUserID,
    secret: openimAdminSecret,
  });
  return data.token;
}

async function ensureOpenIMUser({ userID, nickname }) {
  const adminToken = await getAdminToken();
  try {
    await postOpenIM(
      '/user/user_register',
      {
        users: [{ userID, nickname, faceURL: '' }],
      },
      adminToken,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.toLowerCase().includes('already') && !message.includes('已经') && !message.includes('exist')) {
      throw error;
    }
  }
  return adminToken;
}

async function getUserToken(userID, adminToken) {
  const data = await postOpenIM(
    '/auth/get_user_token',
    {
      userID,
      platformID: 5,
    },
    adminToken || (await getAdminToken()),
  );
  return data.token;
}

function publicUser(record) {
  return {
    userID: record.userID,
    nickname: record.nickname,
    createdAt: record.createdAt,
  };
}

function validateCredentials({ userID, password, nickname }, mode) {
  const normalizedUserID = String(userID || '').trim();
  const normalizedNickname = String(nickname || '').trim();
  const normalizedPassword = String(password || '');

  if (!userIDPattern.test(normalizedUserID)) {
    return '账号只能使用 3-32 位字母、数字或下划线';
  }
  if (normalizedPassword.length < 6 || normalizedPassword.length > 72) {
    return '密码需要 6-72 位';
  }
  if (mode === 'register' && (!normalizedNickname || normalizedNickname.length > 24)) {
    return '昵称需要 1-24 个字符';
  }
  return '';
}

async function register(body) {
  const reason = validateCredentials(body, 'register');
  if (reason) return { status: 400, payload: { message: reason } };

  const userID = String(body.userID).trim();
  const nickname = String(body.nickname).trim();
  const password = String(body.password);
  const store = await readUsers();
  if (store.users.some((user) => user.userID.toLowerCase() === userID.toLowerCase())) {
    return { status: 409, payload: { message: '账号已存在' } };
  }

  const adminToken = await ensureOpenIMUser({ userID, nickname });
  const token = await getUserToken(userID, adminToken);
  const passwordParts = hashPassword(password);
  const record = {
    userID,
    nickname,
    passwordSalt: passwordParts.salt,
    passwordHash: passwordParts.hash,
    createdAt: new Date().toISOString(),
  };

  store.users.push(record);
  await writeUsers(store);

  return {
    status: 201,
    payload: {
      user: publicUser(record),
      im: { token, apiAddr: openimApiAddr, wsAddr: openimWsAddr },
    },
  };
}

async function login(body) {
  const reason = validateCredentials(body, 'login');
  if (reason) return { status: 400, payload: { message: reason } };

  const userID = String(body.userID).trim();
  const store = await readUsers();
  const record = store.users.find((user) => user.userID.toLowerCase() === userID.toLowerCase());
  if (!record || !verifyPassword(String(body.password), record)) {
    return { status: 401, payload: { message: '账号或密码不正确' } };
  }

  const token = await getUserToken(record.userID);
  return {
    status: 200,
    payload: {
      user: publicUser(record),
      im: { token, apiAddr: openimApiAddr, wsAddr: openimWsAddr },
    },
  };
}

async function route(req, res) {
  if (req.method === 'GET' && req.url === '/api/health') {
    return json(res, 200, { ok: true });
  }

  if (req.method !== 'POST') {
    return json(res, 404, { message: 'Not found' });
  }

  try {
    const body = await parseBody(req);
    if (req.url === '/api/auth/register') {
      const result = await register(body);
      return json(res, result.status, result.payload);
    }
    if (req.url === '/api/auth/login') {
      const result = await login(body);
      return json(res, result.status, result.payload);
    }
    return json(res, 404, { message: 'Not found' });
  } catch (error) {
    const message = error instanceof Error ? error.message : '服务暂时不可用';
    return json(res, 500, { message });
  }
}

createServer(route).listen(port, () => {
  console.log(`zeno-api listening on http://127.0.0.1:${port}`);
});
