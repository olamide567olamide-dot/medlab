const { z } = require('zod');

const text = (maximum = 2000) => z.string().trim().min(1).max(maximum);

const modelAnswerSchema = z.object({
  summary: text(4000),
  rankedDifferentials: z.array(z.object({
    name: text(200),
    reasoningFor: text(2000),
    reasoningAgainst: text(2000)
  }).strict()).max(10),
  redFlags: z.array(text(500)).max(20),
  suggestedNextInvestigations: z.array(text(500)).max(20),
  disciplineSpecificActions: z.array(text(500)).max(20),
  uncertaintyLevel: z.enum(['low', 'moderate', 'high']),
  whatWouldChangeAssessment: z.array(text(500)).max(20),
  sourcesUsed: z.array(z.string().trim().min(1).max(240)).min(1).max(12)
}).strict();

module.exports = { modelAnswerSchema };
