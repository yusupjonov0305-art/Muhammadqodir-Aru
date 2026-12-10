'use strict';

const mysql = require('mysql2/promise');
const crypto = require('crypto');

const ALLOWED_CATEGORIES = ['Web', 'AI & Bot', 'Mobil', 'Dizayn'];
const VISITOR_COOKIE = 'uzdevspace_visitor';
const POST_COOLDOWN_SECONDS = 15;

let pool;
let schemaPromise;

function json(res, statusCode, payload) {
  return res.status(statusCode).json(payload);
}

function setSecurityHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
}

function getPool() {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME } = process.env;
  if (!DB_HOST || !DB_USER || !DB_PASS) {
    const error = new Error('ENV_MISSING');
    error.code = 'ENV_MISSING';
    throw error;
  }

  // DB_HOST odatda faqat hostname bo'ladi. Tasodifan URL ko'rinishida
  // kiritilgan bo'lsa, mysql2 ga protokolsiz hostname uzatiladi.
  const host = String(DB_HOST).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!host || host.includes('/')) {
    const error = new Error('DB_HOST_INVALID');
    error.code = 'DB_HOST_INVALID';
    throw error;
  }

  if (!pool) {
    const port = Number(DB_PORT || 4000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      const error = new Error('DB_PORT_INVALID');
      error.code = 'DB_PORT_INVALID';
      throw error;
    }

    pool = mysql.createPool({
      host,
      port,
      user: DB_USER,
      password: DB_PASS,
      database: DB_NAME || 'test',
      ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
      enableKeepAlive: true,
      dateStrings: true,
      charset: 'utf8mb4'
    });
  }

  return pool;
}

async function ensureSchema(db) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      // Mavjud projects jadvali bo'lsa, uning ma'lumotlari o'chirilmaydi.
      await db.query(`
        CREATE TABLE IF NOT EXISTS projects (
          id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          title VARCHAR(100) NOT NULL,
          author VARCHAR(80) NOT NULL,
          category VARCHAR(40) NOT NULL DEFAULT 'Web',
          description VARCHAR(300) NOT NULL,
          likes INT NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);

      // Har bir brauzer bitta loyihaga faqat bir marta layk bera oladi.
      await db.query(`
        CREATE TABLE IF NOT EXISTS project_likes (
          project_id INT NOT NULL,
          visitor_hash CHAR(64) NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (project_id, visitor_hash),
          KEY idx_project_likes_visitor (visitor_hash)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);

      // Bir brauzerdan loyiha yuborish orasida qisqa tanaffus.
      await db.query(`
        CREATE TABLE IF NOT EXISTS project_post_limits (
          visitor_hash CHAR(64) NOT NULL PRIMARY KEY,
          last_created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
    })();
  }

  try {
    await schemaPromise;
  } catch (error) {
    schemaPromise = null;
    throw error;
  }
}

function getLikeSecret() {
  // LIKE_SECRET tavsiya etiladi. Kiritilmasa DB_PASS barqaror maxfiy kalit sifatida ishlatiladi.
  const secret = process.env.LIKE_SECRET || process.env.DB_PASS;
  if (!secret) {
    const error = new Error('ENV_MISSING');
    error.code = 'ENV_MISSING';
    throw error;
  }
  return secret;
}

function hmac(value, secret) {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function readCookie(req, name) {
  const cookieHeader = String(req.headers.cookie || '');
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key === name) return part.slice(separator + 1).trim();
  }
  return '';
}

function getVisitorHash(req, res) {
  const secret = getLikeSecret();
  const cookieValue = readCookie(req, VISITOR_COOKIE);
  const match = /^([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(cookieValue);
  let visitorId = '';

  if (match && safeEqual(match[2], hmac(`cookie:${match[1]}`, secret))) {
    visitorId = match[1];
  } else {
    visitorId = crypto.randomBytes(32).toString('hex');
    const signature = hmac(`cookie:${visitorId}`, secret);
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0].trim().toLowerCase();
    const secure = forwardedProto === 'https' ? '; Secure' : '';
    res.setHeader(
      'Set-Cookie',
      `${VISITOR_COOKIE}=${visitorId}.${signature}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`
    );
  }

  // Bazada IP manzili emas, imzolangan brauzer identifikatorining xeshi saqlanadi.
  return hmac(`visitor:${visitorId}`, secret);
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) return req.body;
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return null;
    }
  }
  return {};
}

function constantTimeTokenMatch(provided, expected) {
  return safeEqual(String(provided || ''), String(expected || ''));
}

function parsePositiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : 0;
}

module.exports = async function handler(req, res) {
  setSecurityHeaders(res);

  const method = String(req.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) {
    res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
    return json(res, 405, { error: 'Bu so‘rov usuli qo‘llab-quvvatlanmaydi.' });
  }

  let connection;
  let inTransaction = false;

  try {
    const db = getPool();
    await ensureSchema(db);
    const visitorHash = getVisitorHash(req, res);

    if (method === 'GET') {
      const rawLimit = Number(req.query && req.query.limit);
      const rawOffset = Number(req.query && req.query.offset);
      const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(rawLimit, 60)) : 30;
      const offset = Number.isSafeInteger(rawOffset) ? Math.max(0, Math.min(rawOffset, 1000000)) : 0;
      const category = String((req.query && req.query.category) || 'ALL').trim();
      const query = String((req.query && req.query.q) || '').trim().slice(0, 100);

      if (category !== 'ALL' && !ALLOWED_CATEGORIES.includes(category)) {
        return json(res, 400, { error: 'Kategoriya qiymati noto‘g‘ri.' });
      }

      const conditions = [];
      const params = [];
      if (category !== 'ALL') {
        conditions.push('category = ?');
        params.push(category);
      }
      if (query) {
        conditions.push('(title LIKE ? OR author LIKE ? OR description LIKE ?)');
        const pattern = `%${query}%`;
        params.push(pattern, pattern, pattern);
      }
      const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const [countRows] = await db.execute(
        `SELECT COUNT(*) AS total FROM projects ${whereSql}`,
        params
      );
      const total = Number(countRows[0] && countRows[0].total) || 0;

      const [rows] = await db.execute(
        `SELECT id, title, author, category, description, likes, created_at
         FROM projects ${whereSql}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      );

      res.setHeader('X-Total-Count', String(total));
      return json(res, 200, rows);
    }

    if (method === 'POST') {
      const body = parseBody(req);
      if (!body) return json(res, 400, { error: 'JSON ma’lumot formati noto‘g‘ri.' });

      const title = String(body.title || '').trim();
      const author = String(body.author || '').trim();
      const category = String(body.category || 'Web').trim();
      const description = String(body.description || '').trim();

      if (!title || !author || !description) {
        return json(res, 400, { error: 'Barcha maydonlarni to‘ldiring.' });
      }
      if (title.length > 100 || author.length > 80 || description.length > 300) {
        return json(res, 400, { error: 'Matn uzunligi ruxsat etilgan chegaradan oshdi.' });
      }
      if (!ALLOWED_CATEGORIES.includes(category)) {
        return json(res, 400, { error: 'Kategoriya qiymati noto‘g‘ri.' });
      }

      connection = await db.getConnection();
      await connection.beginTransaction();
      inTransaction = true;

      const [newVisitor] = await connection.execute(
        `INSERT IGNORE INTO project_post_limits (visitor_hash, last_created_at)
         VALUES (?, CURRENT_TIMESTAMP)`,
        [visitorHash]
      );

      let canPost = newVisitor.affectedRows === 1;
      if (!canPost) {
        const [cooldownUpdate] = await connection.execute(
          `UPDATE project_post_limits
           SET last_created_at = CURRENT_TIMESTAMP
           WHERE visitor_hash = ?
             AND last_created_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${POST_COOLDOWN_SECONDS} SECOND)`,
          [visitorHash]
        );
        canPost = cooldownUpdate.affectedRows === 1;
      }

      if (!canPost) {
        await connection.rollback();
        inTransaction = false;
        return json(res, 429, { error: 'Juda tez yuboryapsiz. 15 soniyadan keyin qayta urinib ko‘ring.' });
      }

      const [insertResult] = await connection.execute(
        'INSERT INTO projects (title, author, category, description) VALUES (?, ?, ?, ?)',
        [title, author, category, description]
      );

      await connection.commit();
      inTransaction = false;
      return json(res, 201, { ok: true, id: insertResult.insertId });
    }

    if (method === 'PATCH') {
      const body = parseBody(req);
      if (!body) return json(res, 400, { error: 'JSON ma’lumot formati noto‘g‘ri.' });
      const id = parsePositiveInteger(body.id);
      if (!id) return json(res, 400, { error: 'Loyiha ID qiymati noto‘g‘ri.' });

      connection = await db.getConnection();
      await connection.beginTransaction();
      inTransaction = true;

      const [projectRows] = await connection.execute(
        'SELECT id FROM projects WHERE id = ? FOR UPDATE',
        [id]
      );
      if (!projectRows.length) {
        await connection.rollback();
        inTransaction = false;
        return json(res, 404, { error: 'Loyiha topilmadi.' });
      }

      const [likeResult] = await connection.execute(
        'INSERT IGNORE INTO project_likes (project_id, visitor_hash) VALUES (?, ?)',
        [id, visitorHash]
      );
      if (likeResult.affectedRows !== 1) {
        await connection.rollback();
        inTransaction = false;
        return json(res, 409, { error: 'Siz bu loyihaga avval layk bosgansiz.' });
      }

      await connection.execute(
        'UPDATE projects SET likes = COALESCE(likes, 0) + 1 WHERE id = ?',
        [id]
      );
      await connection.commit();
      inTransaction = false;
      return json(res, 200, { ok: true });
    }

    if (method === 'DELETE') {
      const expectedToken = process.env.ADMIN_TOKEN;
      if (!expectedToken) {
        return json(res, 503, { error: 'Admin himoyasi sozlanmagan. Vercel’da ADMIN_TOKEN kiriting.' });
      }
      const providedToken = req.headers['x-admin-token'];
      if (!constantTimeTokenMatch(providedToken, expectedToken)) {
        return json(res, 401, { error: 'Admin kaliti noto‘g‘ri.' });
      }

      const id = parsePositiveInteger((req.query && req.query.id) || (req.body && req.body.id));
      if (!id) return json(res, 400, { error: 'Loyiha ID ko‘rsatilmagan yoki noto‘g‘ri.' });

      connection = await db.getConnection();
      await connection.beginTransaction();
      inTransaction = true;

      await connection.execute('DELETE FROM project_likes WHERE project_id = ?', [id]);
      const [deleteResult] = await connection.execute('DELETE FROM projects WHERE id = ?', [id]);
      if (deleteResult.affectedRows !== 1) {
        await connection.rollback();
        inTransaction = false;
        return json(res, 404, { error: 'O‘chiriladigan loyiha topilmadi.' });
      }

      await connection.commit();
      inTransaction = false;
      return json(res, 200, { ok: true });
    }

    return json(res, 405, { error: 'Bu so‘rov usuli qo‘llab-quvvatlanmaydi.' });
  } catch (error) {
    if (connection && inTransaction) {
      try { await connection.rollback(); } catch (_) { /* rollback xatosi asosiy xatoni almashtirmasin */ }
    }

    console.error('[UzDevSpace API]', error && (error.code || error.message || error));

    if (error && error.code === 'ENV_MISSING') {
      return json(res, 500, { error: 'Vercel Environment Variables sozlamalarini tekshiring.' });
    }
    if (error && error.code === 'DB_PORT_INVALID') {
      return json(res, 500, { error: 'DB_PORT qiymati noto‘g‘ri. TiDB Cloud portini tekshiring.' });
    }
    if (error && error.code === 'DB_HOST_INVALID') {
      return json(res, 500, { error: 'DB_HOST qiymatini tekshiring. Faqat TiDB server hostname manzilini kiriting.' });
    }

    return json(res, 500, { error: 'Server yoki ma’lumotlar bazasida xatolik yuz berdi. Vercel Function Logs bo‘limini tekshiring.' });
  } finally {
    if (connection) connection.release();
  }
};
