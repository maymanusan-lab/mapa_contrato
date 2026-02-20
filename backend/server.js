'use strict';

require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const multer = require('multer');

const sqlite3 = require('sqlite3').verbose();
let pg = null;
try { pg = require('pg'); } catch (_) { /* pg é opcional em dev local */ }

const app = express();

// ========= Config =========
const PORT = process.env.PORT || 3001;
const JSON_LIMIT = process.env.JSON_LIMIT || '50mb';

// Auth simples (API KEY fixa no .env)
const API_KEY = String(process.env.API_KEY || '').trim();
if (!API_KEY) {
  console.warn('[WARN] API_KEY não definida. Rotas de escrita ficarão BLOQUEADAS (401). Defina API_KEY no .env.');
}

// Banco: PostgreSQL (Render) ou SQLite (fallback local)
const DATABASE_URL = String(process.env.DATABASE_URL || '').trim();
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'contratos.db');

app.use(express.json({ limit: JSON_LIMIT }));
app.use(cors());

// ========= Uploads (PDFs) =========
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Servir PDFs enviados
app.use('/uploads', express.static(UPLOADS_DIR, {
  dotfiles: 'ignore',
  maxAge: '7d',
  setHeaders(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // PDFs servidos como arquivo estático: CSP bem restritiva
    res.setHeader('Content-Security-Policy', "default-src 'none'");
  }
}));

// Multer storage (disco)
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const id = String(req.params.id || 'contrato').replace(/[^0-9]/g, '') || 'contrato';
    const safeOriginal = String(file.originalname || 'documento.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = safeOriginal.toLowerCase().endsWith('.pdf') ? '' : '.pdf';
    cb(null, `${id}-${Date.now()}-${safeOriginal}${ext}`);
  }
});

// Valida mimetype (primeira barreira). Validação “real” é pós-upload (%PDF-).
const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
  fileFilter: (req, file, cb) => {
    const mt = String(file.mimetype || '').toLowerCase();
    const ok = (mt === 'application/pdf' || mt === 'application/x-pdf' || mt === 'application/octet-stream');
    if (!ok) return cb(new Error('Apenas PDF é permitido.'));
    cb(null, true);
  }
});

// ========= Auth middleware =========
function extractToken(req) {
  const hdr = String(req.headers['x-api-key'] || '').trim();
  if (hdr) return hdr;
  const auth = String(req.headers['authorization'] || '').trim();
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? String(m[1]).trim() : '';
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!API_KEY || token !== API_KEY) {
    return res.status(401).json({ error: 'Não autorizado (token inválido ou ausente).' });
  }
  next();
}

// ========= DB adapter =========
function isPg() {
  return Boolean(DATABASE_URL);
}

function nowIso() {
  return new Date().toISOString();
}

function safeJsonParse(s, fallback) {
  try { return JSON.parse(s); } catch { return fallback; }
}

function toBoolInt(v) {
  return v ? 1 : 0;
}

function normalizeAditivos(value) {
  if (value == null) return null;
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
}

function rowToContrato(row) {
  if (!row) return row;
  const ad = (row.aditivos == null)
    ? null
    : (typeof row.aditivos === 'string' ? safeJsonParse(row.aditivos, []) : row.aditivos);

  return {
    ...row,
    id: row.id == null ? null : Number(row.id),
    valor: row.valor == null ? null : Number(row.valor),
    nf_atestada: Boolean(row.nf_atestada),
    aditivos: ad
  };
}

// Datas aceitas: dd/mm/aaaa (BR) OU yyyy-mm-dd (ISO) OU ISO datetime
function isValidDateString(s) {
  if (s == null) return true;
  const v = String(s).trim();
  if (!v) return true;

  // dd/mm/yyyy
  let m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && (dt.getUTCMonth() + 1) === mo && dt.getUTCDate() === d;
  }

  // yyyy-mm-dd
  m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && (dt.getUTCMonth() + 1) === mo && dt.getUTCDate() === d;
  }

  // ISO datetime
  const t = Date.parse(v);
  return Number.isFinite(t);
}

function validateContratoPayload(obj) {
  if (!obj || typeof obj !== 'object') return 'Payload inválido (esperado objeto).';

  const strFields = ['fiscal', 'numero_contrato', 'credor', 'cnpj', 'objeto', 'vigencia_inicio', 'vigencia_fim'];
  for (const f of strFields) {
    if (obj[f] != null && typeof obj[f] !== 'string') return `${f} deve ser string (ou null).`;
  }

  if (obj.valor != null && !Number.isFinite(Number(obj.valor))) return 'valor deve ser numérico.';
  if (!isValidDateString(obj.vigencia_inicio)) return 'vigencia_inicio inválida (use dd/mm/aaaa ou yyyy-mm-dd).';
  if (!isValidDateString(obj.vigencia_fim)) return 'vigencia_fim inválida (use dd/mm/aaaa ou yyyy-mm-dd).';

  if (obj.aditivos != null && !(Array.isArray(obj.aditivos) || typeof obj.aditivos === 'string')) {
    return 'aditivos deve ser array (ou JSON string).';
  }
  if (obj.nf_atestada != null && typeof obj.nf_atestada !== 'boolean') return 'nf_atestada deve ser boolean.';

  return null;
}

async function createDb() {
  if (isPg()) {
    if (!pg) throw new Error("Dependência 'pg' não instalada, mas DATABASE_URL foi definido.");
    const { Pool } = pg;
    const pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: (process.env.PGSSL === 'false' || process.env.PGSSL === '0') ? false : { rejectUnauthorized: false }
    });

    async function query(sql, params) {
      return pool.query(sql, params);
    }

    async function withTransaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn({
          query: (sql, params) => client.query(sql, params)
        });
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }

    return { dialect: 'pg', query, withTransaction, close: () => pool.end() };
  }

  const db = new sqlite3.Database(DB_FILE);

  function run(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.run(sql, params, function onRun(err) {
        if (err) return reject(err);
        resolve({ lastID: this.lastID, changes: this.changes });
      });
    });
  }

  function get(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.get(sql, params, (err, row) => {
        if (err) return reject(err);
        resolve(row);
      });
    });
  }

  function all(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => {
        if (err) return reject(err);
        resolve(rows);
      });
    });
  }

  async function withTransaction(fn) {
    await run('BEGIN');
    try {
      const out = await fn({ run, get, all });
      await run('COMMIT');
      return out;
    } catch (e) {
      await run('ROLLBACK');
      throw e;
    }
  }

  return {
    dialect: 'sqlite',
    run, get, all,
    withTransaction,
    close: () => new Promise((resolve) => db.close(() => resolve()))
  };
}

let DB = null;

// ========= Status / versionamento =========
const statusCache = { version: 0, last_modified: null };

async function metaGet(key) {
  if (DB.dialect === 'pg') {
    const r = await DB.query('SELECT value FROM meta WHERE key = $1', [key]);
    return r.rows[0] ? r.rows[0].value : null;
  }
  const row = await DB.get('SELECT value FROM meta WHERE key = ?', [key]);
  return row ? row.value : null;
}

async function loadStatusCache() {
  const v = await metaGet('data_version');
  const lm = await metaGet('last_modified');
  statusCache.version = Number(v || 0);
  statusCache.last_modified = lm || null;
}

async function bumpStatusTx(tx) {
  statusCache.version = Number(statusCache.version || 0) + 1;
  statusCache.last_modified = nowIso();

  if (DB.dialect === 'pg') {
    await tx.query(
      `INSERT INTO meta(key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      ['data_version', String(statusCache.version)]
    );
    await tx.query(
      `INSERT INTO meta(key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      ['last_modified', statusCache.last_modified]
    );
    return;
  }

  await tx.run(
    `INSERT INTO meta(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ['data_version', String(statusCache.version)]
  );
  await tx.run(
    `INSERT INTO meta(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ['last_modified', statusCache.last_modified]
  );
}

async function initDb() {
  DB = await createDb();

  if (DB.dialect === 'pg') {
    await DB.query(`
      CREATE TABLE IF NOT EXISTS contratos (
        id SERIAL PRIMARY KEY,
        fiscal TEXT,
        numero_contrato TEXT,
        credor TEXT,
        cnpj TEXT,
        valor DOUBLE PRECISION,
        vigencia_inicio TEXT,
        vigencia_fim TEXT,
        objeto TEXT,
        nf_atestada BOOLEAN DEFAULT FALSE,
        aditivos JSONB,
        pdf_path TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    // trigger updated_at
    await DB.query(`
      CREATE OR REPLACE FUNCTION set_updated_at()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await DB.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_contratos_updated_at') THEN
          CREATE TRIGGER trg_contratos_updated_at
          BEFORE UPDATE ON contratos
          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
        END IF;
      END $$;
    `);

    await DB.query(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);`);
    await DB.query(`INSERT INTO meta(key, value) VALUES ('data_version','0') ON CONFLICT (key) DO NOTHING;`);
    await DB.query(`INSERT INTO meta(key, value) VALUES ('last_modified', $1) ON CONFLICT (key) DO NOTHING;`, [nowIso()]);
    await loadStatusCache();
    console.log('[DB] PostgreSQL ativo (DATABASE_URL)');
    return;
  }

  // SQLite
  await DB.run(`
    CREATE TABLE IF NOT EXISTS contratos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,

      fiscal TEXT,
      numero_contrato TEXT,
      credor TEXT,
      cnpj TEXT,
      valor REAL,
      vigencia_inicio TEXT,
      vigencia_fim TEXT,
      objeto TEXT,
      nf_atestada INTEGER DEFAULT 0,

      aditivos TEXT,
      pdf_path TEXT,

      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Migração leve: coluna pdf_path
  try { await DB.run(`ALTER TABLE contratos ADD COLUMN pdf_path TEXT;`); } catch (_) {}

  // Trigger updated_at
  await DB.run(`
    CREATE TRIGGER IF NOT EXISTS trg_contratos_updated_at
    AFTER UPDATE ON contratos
    FOR EACH ROW
    BEGIN
      UPDATE contratos SET updated_at = datetime('now') WHERE id = OLD.id;
    END;
  `);

  await DB.run(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);`);
  await DB.run(`INSERT INTO meta(key, value) VALUES ('data_version', '0') ON CONFLICT(key) DO NOTHING;`);
  await DB.run(`INSERT INTO meta(key, value) VALUES ('last_modified', datetime('now')) ON CONFLICT(key) DO NOTHING;`);
  await loadStatusCache();
  console.log(`[DB] SQLite ativo (arquivo: ${DB_FILE})`);
}

// ========= Endpoints =========

// Healthcheck
app.get('/health', (req, res) => res.json({ ok: true, dialect: DB ? DB.dialect : null }));

// GET /api/status — polling inteligente
app.get('/api/status', async (req, res) => {
  res.json({ version: statusCache.version, last_modified: statusCache.last_modified });
});

// GET /api/contratos — lista completa
app.get('/api/contratos', async (req, res) => {
  try {
    if (DB.dialect === 'pg') {
      const r = await DB.query('SELECT * FROM contratos ORDER BY id ASC');
      return res.json(r.rows.map(rowToContrato));
    }
    const rows = await DB.all('SELECT * FROM contratos ORDER BY id ASC');
    res.json(rows.map(rowToContrato));
  } catch (e) {
    res.status(500).json({ error: 'Erro ao buscar contratos', details: e.message });
  }
});

// POST /api/contratos — cria 1 contrato (NUNCA array)
app.post('/api/contratos', requireAuth, async (req, res) => {
  try {
    const payload = req.body;
    if (Array.isArray(payload)) return res.status(400).json({ error: 'Use /api/contratos/import para importar um array.' });

    const err = validateContratoPayload(payload);
    if (err) return res.status(400).json({ error: err });

    const aditivos = normalizeAditivos(payload.aditivos);

    if (DB.dialect === 'pg') {
      const row = await DB.withTransaction(async (tx) => {
        const ins = await tx.query(
          `INSERT INTO contratos
            (fiscal, numero_contrato, credor, cnpj, valor, vigencia_inicio, vigencia_fim, objeto, nf_atestada, aditivos, pdf_path)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING *`,
          [
            payload.fiscal ?? null,
            payload.numero_contrato ?? null,
            payload.credor ?? null,
            payload.cnpj ?? null,
            payload.valor == null ? null : Number(payload.valor),
            payload.vigencia_inicio ?? null,
            payload.vigencia_fim ?? null,
            payload.objeto ?? null,
            Boolean(payload.nf_atestada),
            aditivos,
            payload.pdf_path ?? null
          ]
        );
        await bumpStatusTx(tx);
        return ins.rows[0];
      });

      return res.status(201).json({ ...rowToContrato(row), _status: { ...statusCache } });
    }

    const created = await DB.withTransaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO contratos
          (fiscal, numero_contrato, credor, cnpj, valor, vigencia_inicio, vigencia_fim, objeto, nf_atestada, aditivos, pdf_path)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [
          payload.fiscal ?? null,
          payload.numero_contrato ?? null,
          payload.credor ?? null,
          payload.cnpj ?? null,
          payload.valor == null ? null : Number(payload.valor),
          payload.vigencia_inicio ?? null,
          payload.vigencia_fim ?? null,
          payload.objeto ?? null,
          toBoolInt(payload.nf_atestada),
          JSON.stringify(aditivos),
          payload.pdf_path ?? null
        ]
      );
      await bumpStatusTx(tx);
      return await tx.get('SELECT * FROM contratos WHERE id = ?', [ins.lastID]);
    });

    res.status(201).json({ ...rowToContrato(created), _status: { ...statusCache } });
  } catch (e) {
    res.status(500).json({ error: 'Erro ao criar contrato', details: e.message });
  }
});

// POST /api/contratos/import — importa JSON (array) e pode RESETAR o banco
app.post('/api/contratos/import', requireAuth, async (req, res) => {
  try {
    const payload = req.body;
    if (!Array.isArray(payload)) return res.status(400).json({ error: 'Payload inválido (esperado array de contratos).' });

    for (const item of payload) {
      const err = validateContratoPayload(item);
      if (err) return res.status(400).json({ error: err });
    }

    const inserted = await DB.withTransaction(async (tx) => {
      if (DB.dialect === 'pg') {
        await tx.query('TRUNCATE TABLE contratos RESTART IDENTITY');
        for (const c of payload) {
          await tx.query(
            `INSERT INTO contratos
              (fiscal, numero_contrato, credor, cnpj, valor, vigencia_inicio, vigencia_fim, objeto, nf_atestada, aditivos, pdf_path)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              c.fiscal ?? null,
              c.numero_contrato ?? null,
              c.credor ?? null,
              c.cnpj ?? null,
              c.valor == null ? null : Number(c.valor),
              c.vigencia_inicio ?? null,
              c.vigencia_fim ?? null,
              c.objeto ?? null,
              Boolean(c.nf_atestada),
              normalizeAditivos(c.aditivos),
              c.pdf_path ?? null
            ]
          );
        }
        await bumpStatusTx(tx);
        return payload.length;
      }

      await tx.run('DELETE FROM contratos');
      for (const c of payload) {
        await tx.run(
          `INSERT INTO contratos
            (fiscal, numero_contrato, credor, cnpj, valor, vigencia_inicio, vigencia_fim, objeto, nf_atestada, aditivos, pdf_path)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [
            c.fiscal ?? null,
            c.numero_contrato ?? null,
            c.credor ?? null,
            c.cnpj ?? null,
            c.valor == null ? null : Number(c.valor),
            c.vigencia_inicio ?? null,
            c.vigencia_fim ?? null,
            c.objeto ?? null,
            toBoolInt(c.nf_atestada),
            JSON.stringify(normalizeAditivos(c.aditivos)),
            c.pdf_path ?? null
          ]
        );
      }
      await bumpStatusTx(tx);
      return payload.length;
    });

    res.json({ ok: true, mode: 'import_replace_all', inserted, version: statusCache.version, last_modified: statusCache.last_modified });
  } catch (e) {
    res.status(500).json({ error: 'Erro ao importar contratos', details: e.message });
  }
});

// PUT /api/contratos/:id — atualiza 1
app.put('/api/contratos/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'ID inválido.' });

    const payload = req.body;
    if (Array.isArray(payload)) return res.status(400).json({ error: 'Payload inválido (esperado objeto).' });

    const err = validateContratoPayload(payload);
    if (err) return res.status(400).json({ error: err });

    const aditivos = normalizeAditivos(payload.aditivos);

    const updated = await DB.withTransaction(async (tx) => {
      if (DB.dialect === 'pg') {
        const exists = await tx.query('SELECT id FROM contratos WHERE id = $1', [id]);
        if (!exists.rows[0]) return null;

        const r = await tx.query(
          `UPDATE contratos SET
            fiscal = $1,
            numero_contrato = $2,
            credor = $3,
            cnpj = $4,
            valor = $5,
            vigencia_inicio = $6,
            vigencia_fim = $7,
            objeto = $8,
            nf_atestada = $9,
            aditivos = $10,
            pdf_path = $11
           WHERE id = $12
           RETURNING *`,
          [
            payload.fiscal ?? null,
            payload.numero_contrato ?? null,
            payload.credor ?? null,
            payload.cnpj ?? null,
            payload.valor == null ? null : Number(payload.valor),
            payload.vigencia_inicio ?? null,
            payload.vigencia_fim ?? null,
            payload.objeto ?? null,
            Boolean(payload.nf_atestada),
            aditivos,
            payload.pdf_path ?? null,
            id
          ]
        );

        await bumpStatusTx(tx);
        return r.rows[0] || null;
      }

      const exists = await tx.get('SELECT id FROM contratos WHERE id = ?', [id]);
      if (!exists) return null;

      await tx.run(
        `UPDATE contratos SET
          fiscal = ?,
          numero_contrato = ?,
          credor = ?,
          cnpj = ?,
          valor = ?,
          vigencia_inicio = ?,
          vigencia_fim = ?,
          objeto = ?,
          nf_atestada = ?,
          aditivos = ?,
          pdf_path = ?
         WHERE id = ?`,
        [
          payload.fiscal ?? null,
          payload.numero_contrato ?? null,
          payload.credor ?? null,
          payload.cnpj ?? null,
          payload.valor == null ? null : Number(payload.valor),
          payload.vigencia_inicio ?? null,
          payload.vigencia_fim ?? null,
          payload.objeto ?? null,
          toBoolInt(payload.nf_atestada),
          JSON.stringify(aditivos),
          payload.pdf_path ?? null,
          id
        ]
      );

      await bumpStatusTx(tx);
      return await tx.get('SELECT * FROM contratos WHERE id = ?', [id]);
    });

    if (!updated) return res.status(404).json({ error: 'Contrato não encontrado.' });
    res.json({ ...rowToContrato(updated), _status: { ...statusCache } });
  } catch (e) {
    res.status(500).json({ error: 'Erro ao atualizar contrato', details: e.message });
  }
});

// DELETE /api/contratos/:id — remove 1
app.delete('/api/contratos/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'ID inválido.' });

    const ok = await DB.withTransaction(async (tx) => {
      if (DB.dialect === 'pg') {
        const r = await tx.query('DELETE FROM contratos WHERE id = $1 RETURNING id, pdf_path', [id]);
        if (!r.rows[0]) return null;
        await bumpStatusTx(tx);
        return r.rows[0];
      }

      const row = await tx.get('SELECT id, pdf_path FROM contratos WHERE id = ?', [id]);
      if (!row) return null;
      await tx.run('DELETE FROM contratos WHERE id = ?', [id]);
      await bumpStatusTx(tx);
      return row;
    });

    if (!ok) return res.status(404).json({ error: 'Contrato não encontrado.' });

    // best-effort: remove arquivo pdf do disco (se existir)
    try {
      if (ok.pdf_path) {
        const p = path.join(UPLOADS_DIR, String(ok.pdf_path));
        if (p.startsWith(UPLOADS_DIR) && fs.existsSync(p)) fs.unlinkSync(p);
      }
    } catch (_) {}

    res.json({ ok: true, id, _status: { ...statusCache } });
  } catch (e) {
    res.status(500).json({ error: 'Erro ao remover contrato', details: e.message });
  }
});

// POST /api/contratos/:id/upload — upload de PDF (mimetype + magic bytes)
app.post('/api/contratos/:id/upload', requireAuth, upload.single('pdf'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'ID inválido.' });

  if (!req.file) return res.status(400).json({ error: 'Arquivo PDF ausente (campo "pdf").' });

  const filepath = req.file.path;

  try {
    // validação “real”: magic bytes "%PDF-"
    const fd = fs.openSync(filepath, 'r');
    const buf = Buffer.alloc(5);
    fs.readSync(fd, buf, 0, 5, 0);
    fs.closeSync(fd);

    const head = buf.toString('utf8');
    if (head !== '%PDF-') {
      try { fs.unlinkSync(filepath); } catch (_) {}
      return res.status(415).json({ error: 'Arquivo não é um PDF válido.' });
    }

    const filename = path.basename(filepath);

    const updated = await DB.withTransaction(async (tx) => {
      if (DB.dialect === 'pg') {
        const exists = await tx.query('SELECT id FROM contratos WHERE id = $1', [id]);
        if (!exists.rows[0]) return null;

        const r = await tx.query('UPDATE contratos SET pdf_path = $1 WHERE id = $2 RETURNING *', [filename, id]);
        await bumpStatusTx(tx);
        return r.rows[0] || null;
      }

      const exists = await tx.get('SELECT id FROM contratos WHERE id = ?', [id]);
      if (!exists) return null;

      await tx.run('UPDATE contratos SET pdf_path = ? WHERE id = ?', [filename, id]);
      await bumpStatusTx(tx);
      return await tx.get('SELECT * FROM contratos WHERE id = ?', [id]);
    });

    if (!updated) {
      try { fs.unlinkSync(filepath); } catch (_) {}
      return res.status(404).json({ error: 'Contrato não encontrado.' });
    }

    res.json({ ...rowToContrato(updated), _status: { ...statusCache } });
  } catch (e) {
    try { if (fs.existsSync(filepath)) fs.unlinkSync(filepath); } catch (_) {}
    res.status(500).json({ error: 'Erro ao processar upload', details: e.message });
  }
});

// ========= Start =========
initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`API rodando em http://localhost:${PORT}`);
      console.log(`JSON_LIMIT: ${JSON_LIMIT}`);
      console.log(`DB Dialect: ${DB.dialect}`);
    });
  })
  .catch((e) => {
    console.error('Falha ao iniciar DB:', e);
    process.exit(1);
  });

process.on('SIGINT', async () => {
  try { if (DB) await DB.close(); } catch (_) {}
  process.exit(0);
});
