class PgLearningRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async catalog({ discipline, difficulty } = {}) {
    const tracks = await this.pool.query(
      `SELECT id, discipline, title, description, difficulty
       FROM learning_tracks
       WHERE status = 'published'
         AND ($1::text IS NULL OR discipline = $1)
         AND ($2::text IS NULL OR difficulty = $2)
       ORDER BY discipline, title`,
      [discipline || null, difficulty || null]
    );
    const cases = await this.pool.query(
      `SELECT c.id, c.track_id, c.title, c.difficulty, c.status,
              c.scenario, c.steps, c.sources
       FROM learning_cases c JOIN learning_tracks t ON t.id = c.track_id
       WHERE c.status = 'published' AND t.status = 'published'
         AND ($1::text IS NULL OR t.discipline = $1)
         AND ($2::text IS NULL OR c.difficulty = $2)
       ORDER BY c.title`,
      [discipline || null, difficulty || null]
    );
    const quizzes = await this.pool.query(
      `SELECT q.id, q.track_id, q.prompt, q.options, q.difficulty
       FROM quiz_questions q JOIN learning_tracks t ON t.id = q.track_id
       WHERE q.status = 'published' AND t.status = 'published'
         AND ($1::text IS NULL OR t.discipline = $1)
         AND ($2::text IS NULL OR q.difficulty = $2)
       ORDER BY q.prompt`,
      [discipline || null, difficulty || null]
    );
    return { tracks: tracks.rows, cases: cases.rows, quizzes: quizzes.rows };
  }

  async getCase(id) {
    const result = await this.pool.query(
      `SELECT c.id, c.track_id, c.title, c.difficulty, c.scenario, c.steps, c.sources
       FROM learning_cases c JOIN learning_tracks t ON t.id = c.track_id
       WHERE c.id = $1 AND c.status = 'published' AND t.status = 'published'`,
      [id]
    );
    return result.rows[0] || null;
  }

  async submitCase(userId, caseId, responses) {
    const caseResult = await this.pool.query(
      `SELECT id, track_id, expert_reasoning, sources
       FROM learning_cases WHERE id = $1 AND status = 'published'`,
      [caseId]
    );
    const learningCase = caseResult.rows[0];
    if (!learningCase) return null;
    const expert = learningCase.expert_reasoning || {};
    const expected = expert.decisions || expert;
    const entries = Object.entries(expected).filter(([key]) => key !== 'decisions');
    let points = 0;
    const feedback = {};
    entries.forEach(([stepId, rule]) => {
      const accepted = Array.isArray(rule.accepted) ? rule.accepted : [];
      const answer = responses?.[stepId];
      const correct = accepted.includes(answer);
      if (correct) points += 1;
      feedback[stepId] = {
        correct,
        expertAnswer: accepted,
        explanation: rule.feedback || '',
        sources: rule.sources || learningCase.sources || []
      };
    });
    const score = entries.length ? (points / entries.length) * 100 : 0;
    const inserted = await this.pool.query(
      `INSERT INTO learning_attempts (
         user_id, track_id, learning_case_id, attempt_type,
         responses, score, feedback, completed_at
       ) VALUES ($1, $2, $3, 'case', $4::jsonb, $5, $6::jsonb, now())
       RETURNING id, score, created_at`,
      [userId, learningCase.track_id, caseId, JSON.stringify(responses),
        score.toFixed(2), JSON.stringify(feedback)]
    );
    return { attempt: inserted.rows[0], feedback };
  }

  async submitQuiz(userId, trackId, answers) {
    const result = await this.pool.query(
      `SELECT id, correct_option, explanation, sources
       FROM quiz_questions
       WHERE track_id = $1 AND status = 'published'`,
      [trackId]
    );
    if (!result.rows.length) return null;
    let correctCount = 0;
    const feedback = {};
    result.rows.forEach((question) => {
      const correct = answers?.[question.id] === question.correct_option;
      if (correct) correctCount += 1;
      feedback[question.id] = {
        correct,
        correctOption: question.correct_option,
        explanation: question.explanation,
        sources: question.sources || []
      };
    });
    const score = (correctCount / result.rows.length) * 100;
    const inserted = await this.pool.query(
      `INSERT INTO learning_attempts (
         user_id, track_id, attempt_type, responses, score, feedback, completed_at
       ) VALUES ($1, $2, 'quiz', $3::jsonb, $4, $5::jsonb, now())
       RETURNING id, score, created_at`,
      [userId, trackId, JSON.stringify(answers), score.toFixed(2), JSON.stringify(feedback)]
    );
    return { attempt: inserted.rows[0], feedback };
  }

  async attempts(userId) {
    const result = await this.pool.query(
      `SELECT a.id, a.track_id, t.title AS track_title, a.learning_case_id,
              a.attempt_type, a.score, a.feedback, a.completed_at, a.created_at
       FROM learning_attempts a JOIN learning_tracks t ON t.id = a.track_id
       WHERE a.user_id = $1 ORDER BY a.created_at DESC LIMIT 100`,
      [userId]
    );
    return { attempts: result.rows };
  }

  async updateTrack(id, fields) {
    return this.update('learning_tracks', id, fields,
      ['discipline', 'title', 'description', 'difficulty', 'status']);
  }

  async updateCase(id, fields) {
    return this.update('learning_cases', id, fields,
      ['track_id', 'title', 'difficulty', 'scenario', 'steps',
        'expert_reasoning', 'sources', 'status']);
  }

  async updateQuestion(id, fields) {
    return this.update('quiz_questions', id, fields,
      ['track_id', 'prompt', 'options', 'correct_option', 'explanation', 'sources', 'difficulty', 'status']);
  }

  async update(table, id, fields, allowed) {
    const entries = Object.entries(fields).filter(([key]) => allowed.includes(key));
    if (!entries.length) return null;
    const sets = entries.map(([key], index) => `${key} = $${index + 2}`);
    const jsonKeys = new Set(['scenario', 'steps', 'expert_reasoning', 'sources', 'options']);
    const values = entries.map(([key, value]) =>
      jsonKeys.has(key) ? JSON.stringify(value) : value);
    const result = await this.pool.query(
      `UPDATE ${table} SET ${sets.map((set, index) =>
        `${set}${jsonKeys.has(entries[index][0]) ? '::jsonb' : ''}`).join(', ')}
       WHERE id = $1 RETURNING *`,
      [id, ...values]
    );
    return result.rows[0] || null;
  }
}

module.exports = { PgLearningRepository };
