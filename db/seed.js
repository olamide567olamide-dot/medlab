const pool = require('../src/services/db/pool');

const users = [
  {
    id: '18a5e921-3456-4b9d-9f4e-07db8123f101',
    email: 'amina.student@example.test',
    discipline: 'medicine',
    level: 'student',
    country: 'NG',
    language: 'en',
    units: 'metric'
  },
  {
    id: '28a5e921-3456-4b9d-9f4e-07db8123f102',
    email: 'sam.nurse@example.test',
    discipline: 'nursing',
    level: 'professional',
    country: 'GB',
    language: 'en',
    units: 'metric'
  },
  {
    id: '38a5e921-3456-4b9d-9f4e-07db8123f103',
    email: 'lee.labstudent@example.test',
    discipline: 'medical laboratory science',
    level: 'student',
    country: 'SG',
    language: 'en',
    units: 'metric'
  }
];

const cases = [
  {
    id: '48a5e921-3456-4b9d-9f4e-07db8123f104',
    title: 'Progressive breathlessness in a simulated adult',
    discipline: 'medicine',
    age_group: 'adult',
    setting: 'outpatient',
    presentation: 'A simulated adult reports several days of increasing breathlessness and fatigue.',
    history: { duration: 'several days', relevant_conditions: ['asthma'] },
    findings: { respiratory_rate_per_min: 24, oxygen_saturation_percent: 93 },
    reasoning_question: 'Which additional assessment and immediate safety checks are appropriate?'
  },
  {
    id: '58a5e921-3456-4b9d-9f4e-07db8123f105',
    title: 'Medication reconciliation after a transition of care',
    discipline: 'nursing',
    age_group: 'older adult',
    setting: 'community care',
    presentation: 'A simulated patient has discrepancies between a discharge list and medicines at home.',
    history: { information_sources: ['discharge summary', 'patient-reported list'] },
    findings: { discrepancy_count: 2 },
    reasoning_question: 'What reconciliation steps and escalation criteria should be considered?'
  },
  {
    id: '68a5e921-3456-4b9d-9f4e-07db8123f106',
    title: 'Interpreting a simulated full blood count pattern',
    discipline: 'medical laboratory science',
    age_group: 'adult',
    setting: 'laboratory',
    presentation: 'A simulated sample produces a low haemoglobin result with altered red cell indices.',
    history: { sample_status: 'synthetic teaching example' },
    findings: { haemoglobin_g_per_l: 92, mcv_fl: 72 },
    reasoning_question: 'Which quality checks and follow-up laboratory findings are relevant?'
  },
  {
    id: '78a5e921-3456-4b9d-9f4e-07db8123f107',
    title: 'Community assessment of a possible infectious disease cluster',
    discipline: 'public health',
    age_group: 'mixed ages',
    setting: 'community',
    presentation: 'A fictional teaching scenario describes a small cluster of similar self-reported symptoms.',
    history: { location: 'fictional district', exposure_window: 'approximate' },
    findings: { reported_cases: 6, confirmed_cases: 0 },
    reasoning_question: 'What initial verification, surveillance, and risk communication steps are proportionate?'
  },
  {
    id: '88a5e921-3456-4b9d-9f4e-07db8123f108',
    title: 'Reviewing a simulated prescription for dose safety',
    discipline: 'pharmacy',
    age_group: 'adolescent',
    setting: 'primary care',
    presentation: 'A fictional prescription requires a dose and interaction review before dispensing.',
    history: { medicines: ['synthetic medicine A', 'synthetic medicine B'] },
    findings: { weight_kg: 48, renal_function: 'not provided' },
    reasoning_question: 'What information should be verified before assessing dose safety?'
  }
];

async function seed() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    for (const user of users) {
      await client.query(
        `INSERT INTO users (id, email, account_status)
         VALUES ($1, $2, 'pending_verification')
         ON CONFLICT (id) DO NOTHING`,
        [user.id, user.email]
      );

      await client.query(
        `INSERT INTO profiles (user_id, discipline, level, country, language, units)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id) DO NOTHING`,
        [user.id, user.discipline, user.level, user.country, user.language, user.units]
      );
    }

    for (const item of cases) {
      await client.query(
        `INSERT INTO cases (
           id, title, discipline, age_group, setting, presentation,
           history, findings, reasoning_question, status, is_public
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'published', true)
         ON CONFLICT (id) DO NOTHING`,
        [
          item.id,
          item.title,
          item.discipline,
          item.age_group,
          item.setting,
          item.presentation,
          JSON.stringify(item.history),
          JSON.stringify(item.findings),
          item.reasoning_question
        ]
      );

      await client.query(
        `INSERT INTO case_versions (
           case_id, version, title, discipline, age_group, setting, presentation,
           history, findings, reasoning_question, change_note
         )
         VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, 'Initial synthetic teaching version')
         ON CONFLICT (case_id, version) DO NOTHING`,
        [
          item.id,
          item.title,
          item.discipline,
          item.age_group,
          item.setting,
          item.presentation,
          JSON.stringify(item.history),
          JSON.stringify(item.findings),
          item.reasoning_question
        ]
      );
    }

    await client.query('COMMIT');
    console.log(`Seeded ${users.length} synthetic users and ${cases.length} synthetic cases.`);
  } catch (error) {
    await client.query('ROLLBACK');
    const failure = new Error(
      `Database seed failed (database error ${error.code || 'UNKNOWN'}).`,
      { cause: error }
    );
    failure.code = error.code;
    throw failure;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
