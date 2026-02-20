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

CREATE TRIGGER IF NOT EXISTS trg_contratos_updated_at
AFTER UPDATE ON contratos
FOR EACH ROW
BEGIN
  UPDATE contratos SET updated_at = datetime('now') WHERE id = OLD.id;
END;

-- Migração (se o banco já existir sem a coluna)
ALTER TABLE contratos ADD COLUMN pdf_path TEXT;
