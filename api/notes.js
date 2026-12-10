const mysql = require('mysql2/promise');

const connect = () => {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME } = process.env;
  if (!DB_HOST || !DB_USER || !DB_PASS) throw new Error('ENV_MISSING');
  return mysql.createConnection({
    host: DB_HOST,
    port: Number(DB_PORT || 4000),
    user: DB_USER,
    password: DB_PASS,
    database: DB_NAME || 'test',
    ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    connectTimeout: 8000,
    dateStrings: true,
  });
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let conn;

  try {
    conn = await connect();

    // Jadval mavjud bo'lmasa avtomatik yaratadi
    await conn.query(`
      CREATE TABLE IF NOT EXISTS projects (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(100) NOT NULL,
        author VARCHAR(80) NOT NULL,
        category VARCHAR(40) DEFAULT 'Web',
        description VARCHAR(300) NOT NULL,
        likes INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    if (req.method === 'GET') {
      const [rows] = await conn.query(
        'SELECT id, title, author, category, description, likes, created_at FROM projects ORDER BY id DESC LIMIT 60'
      );
      return res.status(200).json(rows);
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const title = String(body.title || '').trim().slice(0, 100);
      const author = String(body.author || '').trim().slice(0, 80);
      const category = String(body.category || 'Web').trim().slice(0, 40);
      const description = String(body.description || '').trim().slice(0, 300);

      if (!title || !author || !description) {
        return res.status(400).json({ error: "Barcha maydonlarni to'ldiring!" });
      }

      await conn.execute(
        'INSERT INTO projects (title, author, category, description) VALUES (?, ?, ?, ?)',
        [title, author, category, description]
      );
      return res.status(201).json({ ok: true });
    }

    if (req.method === 'PATCH') {
      const id = Number(req.body && req.body.id);
      if (!id) return res.status(400).json({ error: "ID noto'g'ri" });
      await conn.execute('UPDATE projects SET likes = likes + 1 WHERE id = ?', [id]);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      const id = Number((req.query && req.query.id) || (req.body && req.body.id));
      if (!id) return res.status(400).json({ error: "ID ko'rsatilmadi" });
      await conn.execute('DELETE FROM projects WHERE id = ?', [id]);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Ruxsat etilmagan metod' });
  } catch (err) {
    const message = err.message === 'ENV_MISSING'
      ? "Vercel Environment Variables kiritilmagan!"
      : err.sqlMessage || err.message;
    return res.status(500).json({ error: message });
  } finally {
    if (conn) conn.end().catch(() => {});
  }
};
