function toCase(row, version) {
  if (!row) return null;
  return {
    ...row.case_data,
    id: row.id,
    status: row.status || 'draft',
    version: Number(version || row.version || 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function legacyColumns(data) {
  return {
    title: data.title,
    discipline: data.discipline,
    ageGroup: data.context.ageBand,
    setting: data.context.setting,
    presentation: data.presentingComplaint.complaint || 'Draft simulated case',
    history: JSON.stringify({
      structuredHistory: data.history,
      context: data.context,
      template: data.template
    }),
    findings: JSON.stringify({
      vitals: data.vitals,
      examination: data.examination,
      investigations: data.investigations,
      medicines: data.medicines,
      templateData: data.templateData
    }),
    reasoningQuestion: 'What clinical or public-health reasoning questions should be explored?'
  };
}

class PgCaseRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async listForUser(userId) {
    const result = await this.pool.query(
      `SELECT c.id, c.title, c.discipline, c.status, c.case_data,
              c.created_at, c.updated_at,
              COALESCE(MAX(v.version), 1) AS version
       FROM cases c
       LEFT JOIN case_versions v ON v.case_id = c.id
       WHERE c.created_by = $1 AND c.status = 'draft' AND c.is_public = false
       GROUP BY c.id
       ORDER BY c.updated_at DESC`,
      [userId]
    );
    return result.rows.map((row) => toCase(row, row.version));
  }

  async findForUser(caseId, userId) {
    const result = await this.pool.query(
      `SELECT c.id, c.status, c.case_data, c.created_at, c.updated_at,
              (SELECT COALESCE(MAX(version), 1)
               FROM case_versions WHERE case_id = c.id) AS version
       FROM cases c
       WHERE c.id = $1 AND c.created_by = $2 AND c.is_public = false`,
      [caseId, userId]
    );
    return toCase(result.rows[0], result.rows[0]?.version);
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
      await client.query(
        `UPDATE cases
         SET title = $3, discipline = $4, age_group = $5, setting = $6,
             presentation = $7, history = $8::jsonb, findings = $9::jsonb,
             reasoning_question = $10, case_data = $11::jsonb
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
          JSON.stringify(caseData)
        ]
      );
      const versionResult = await client.query(
        'SELECT COALESCE(MAX(version), 0) + 1 AS version FROM case_versions WHERE case_id = $1',
        [caseId]
      );
      const version = Number(versionResult.rows[0].version);
      await this.insertVersion(client, caseId, userId, caseData, columns, version);
      const result = await client.query(
        `SELECT id, status, case_data, created_at, updated_at
         FROM cases WHERE id = $1`,
        [caseId]
      );
      await client.query('COMMIT');
      return toCase({ ...result.rows[0], version }, version);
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
        `SELECT case_data FROM cases
         WHERE id = $1 AND created_by = $2 AND is_public = false
         FOR SHARE`,
        [caseId, userId]
      );
      if (source.rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }
      const data = {
        ...source.rows[0].case_data,
        title: `Copy of ${source.rows[0].case_data.title}`.slice(0, 160)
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
    const inserted = await client.query(
      `INSERT INTO cases (
         created_by, title, discipline, age_group, setting, presentation,
         history, findings, reasoning_question, status, is_public, case_data
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, 'draft', false, $10::jsonb)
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
        JSON.stringify(caseData)
      ]
    );
    await this.insertVersion(client, inserted.rows[0].id, userId, caseData, columns, 1);
    return toCase({ ...inserted.rows[0], version: 1 }, 1);
  }

  async insertVersion(client, caseId, userId, caseData, columns, version) {
    await client.query(
      `INSERT INTO case_versions (
         case_id, authored_by, version, title, discipline, age_group, setting,
         presentation, history, findings, reasoning_question, case_data
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12::jsonb)`,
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
        JSON.stringify(caseData)
      ]
    );
  }
}

module.exports = { PgCaseRepository };
