const { decryptSecret, encryptSecret } = require('../auth/crypto');

function toCase(row, version) {
  if (!row) return null;
  const caseData = row.case_data_ciphertext
    ? JSON.parse(decryptSecret({
      ciphertext: row.case_data_ciphertext,
      iv: row.case_data_iv,
      tag: row.case_data_tag
    }, row.encryptionKey))
    : row.case_data;
  return {
    ...caseData,
    id: row.id,
    status: row.status || 'draft',
    version: Number(version || row.version || 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function legacyColumns(data) {
  return {
    title: 'Private de-identified case',
    discipline: data.discipline,
    ageGroup: data.context.ageBand,
    setting: data.context.setting,
    presentation: 'Encrypted case details',
    history: '{}',
    findings: '{}',
    reasoningQuestion: 'Encrypted case details'
  };
}

class PgCaseRepository {
  constructor(pool, encryptionKey) {
    this.pool = pool;
    this.encryptionKey = encryptionKey;
  }

  encryptCaseData(caseData) {
    if (!this.encryptionKey) throw new Error('Case-data encryption is not configured.');
    return encryptSecret(JSON.stringify(caseData), this.encryptionKey);
  }

  decryptCaseData(row) {
    if (row.case_data_ciphertext) {
      return JSON.parse(decryptSecret({
        ciphertext: row.case_data_ciphertext,
        iv: row.case_data_iv,
        tag: row.case_data_tag
      }, this.encryptionKey));
    }
    return row.case_data;
  }

  async listForUser(userId) {
    const result = await this.pool.query(
      `SELECT c.id, c.title, c.discipline, c.status, c.case_data,
              c.case_data_ciphertext, c.case_data_iv, c.case_data_tag,
              c.created_at, c.updated_at,
              COALESCE(MAX(v.version), 1) AS version
       FROM cases c
       LEFT JOIN case_versions v ON v.case_id = c.id
       WHERE c.created_by = $1 AND c.status = 'draft' AND c.is_public = false
       GROUP BY c.id
       ORDER BY c.updated_at DESC`,
      [userId]
    );
    return result.rows.map((row) => toCase({ ...row, encryptionKey: this.encryptionKey }, row.version));
  }

  async findForUser(caseId, userId) {
    const result = await this.pool.query(
      `SELECT c.id, c.status, c.case_data, c.case_data_ciphertext,
              c.case_data_iv, c.case_data_tag, c.created_at, c.updated_at,
              (SELECT COALESCE(MAX(version), 1)
               FROM case_versions WHERE case_id = c.id) AS version
       FROM cases c
       WHERE c.id = $1 AND c.created_by = $2 AND c.is_public = false`,
      [caseId, userId]
    );
    return toCase(
      result.rows[0] ? { ...result.rows[0], encryptionKey: this.encryptionKey } : null,
      result.rows[0]?.version
    );
  }

  async create(userId, caseData) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const saved = await this.insertCase(client, userId, caseData);
      await client.query('COMMIT');
      return saved;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async update(caseId, userId, caseData) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const owned = await client.query(
        'SELECT id FROM cases WHERE id = $1 AND created_by = $2 AND is_public = false FOR UPDATE',
        [caseId, userId]
      );
      if (owned.rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      const columns = legacyColumns(caseData);
      const encrypted = this.encryptCaseData(caseData);
      await client.query(
        `UPDATE cases
         SET title = $3, discipline = $4, age_group = $5, setting = $6,
             presentation = $7, history = $8::jsonb, findings = $9::jsonb,
             reasoning_question = $10, case_data = '{}'::jsonb,
             case_data_ciphertext = $11, case_data_iv = $12, case_data_tag = $13
         WHERE id = $1 AND created_by = $2`,
        [
          caseId,
          userId,
          columns.title,
          columns.discipline,
          columns.ageGroup,
          columns.setting,
          columns.presentation,
          columns.history,
          columns.findings,
          columns.reasoningQuestion,
          encrypted.ciphertext,
          encrypted.iv,
          encrypted.tag
        ]
      );
      const versionResult = await client.query(
        'SELECT COALESCE(MAX(version), 0) + 1 AS version FROM case_versions WHERE case_id = $1',
        [caseId]
      );
      const version = Number(versionResult.rows[0].version);
      await this.insertVersion(client, caseId, userId, columns, encrypted, version);
      const result = await client.query(
        `SELECT id, status, case_data, case_data_ciphertext, case_data_iv,
                case_data_tag, created_at, updated_at
         FROM cases WHERE id = $1`,
        [caseId]
      );
      await client.query('COMMIT');
      return toCase({ ...result.rows[0], version, encryptionKey: this.encryptionKey }, version);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async duplicate(caseId, userId) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const source = await client.query(
        `SELECT case_data, case_data_ciphertext, case_data_iv, case_data_tag
         FROM cases
         WHERE id = $1 AND created_by = $2 AND is_public = false
         FOR SHARE`,
        [caseId, userId]
      );
      if (source.rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }
      const sourceData = this.decryptCaseData(source.rows[0]);
      const data = {
        ...sourceData,
        title: `Copy of ${sourceData.title}`.slice(0, 160)
      };
      const copy = await this.insertCase(client, userId, data);
      await client.query('COMMIT');
      return copy;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async insertCase(client, userId, caseData) {
    const columns = legacyColumns(caseData);
    const encrypted = this.encryptCaseData(caseData);
    const inserted = await client.query(
      `INSERT INTO cases (
         created_by, title, discipline, age_group, setting, presentation,
         history, findings, reasoning_question, status, is_public, case_data,
         case_data_ciphertext, case_data_iv, case_data_tag
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, 'draft', false,
               '{}'::jsonb, $10, $11, $12)
       RETURNING id, status, case_data, created_at, updated_at`,
      [
        userId,
        columns.title,
        columns.discipline,
        columns.ageGroup,
        columns.setting,
        columns.presentation,
        columns.history,
        columns.findings,
        columns.reasoningQuestion,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.tag
      ]
    );
    await this.insertVersion(client, inserted.rows[0].id, userId, columns, encrypted, 1);
    return toCase({
      ...inserted.rows[0],
      case_data_ciphertext: encrypted.ciphertext,
      case_data_iv: encrypted.iv,
      case_data_tag: encrypted.tag,
      version: 1,
      encryptionKey: this.encryptionKey
    }, 1);
  }

  async insertVersion(client, caseId, userId, columns, encrypted, version) {
    await client.query(
      `INSERT INTO case_versions (
         case_id, authored_by, version, title, discipline, age_group, setting,
         presentation, history, findings, reasoning_question, case_data,
         case_data_ciphertext, case_data_iv, case_data_tag
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11,
               '{}'::jsonb, $12, $13, $14)`,
      [
        caseId,
        userId,
        version,
        columns.title,
        columns.discipline,
        columns.ageGroup,
        columns.setting,
        columns.presentation,
        columns.history,
        columns.findings,
        columns.reasoningQuestion,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.tag
      ]
    );
  }
}

module.exports = { PgCaseRepository };
