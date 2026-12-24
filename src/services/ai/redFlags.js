const redFlagPatterns = [
  [/unconscious|unresponsive|not breathing|stopped breathing|no pulse/i, 'Altered consciousness or absent/abnormal breathing'],
  [/severe (?:difficulty|trouble) breathing|gasping for air|blue lips|cyanosis/i, 'Severe breathing difficulty or cyanosis'],
  [/severe chest pain|crushing chest pain|chest pain with sweating/i, 'Potentially serious chest pain'],
  [/face droop|arm weakness|slurred speech|sudden weakness on one side/i, 'Possible acute stroke symptoms'],
  [/uncontrolled bleeding|severe bleeding|bleeding that will not stop/i, 'Severe or uncontrolled bleeding'],
  [/anaphylaxis|throat (?:is )?closing|swelling of (?:the )?tongue/i, 'Possible severe allergic reaction'],
  [/ongoing seizure|seizure lasting|repeated seizures without regaining/i, 'Prolonged or repeated seizure activity'],
  [/overdose|poisoning|swallowed poison/i, 'Possible poisoning or overdose'],
  [/suicidal.*(?:right now|immediate|plan)|immediate risk of self.harm/i, 'Immediate risk of self-harm']
];

function collectText(value, output = []) {
  if (typeof value === 'string') output.push(value);
  else if (Array.isArray(value)) value.forEach((item) => collectText(item, output));
  else if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => collectText(item, output));
  }
  return output;
}

function hasAffirmativeMatch(text, pattern) {
  const matcher = new RegExp(pattern.source, `${pattern.flags}g`);
  let match = matcher.exec(text);
  while (match) {
    const prefix = text.slice(Math.max(0, match.index - 80), match.index);
    const clause = prefix.split(/[\r\n.!?;]|,\s*(?:but|however)\b|\b(?:but|however)\b/i).pop() || '';
    if (!/\b(?:no|not|denies?|denied|without|negative for)\b(?:\s+\w+){0,5}\s*$/i.test(clause)) {
      return true;
    }
    match = matcher.exec(text);
  }
  return false;
}

function detectEmergencyRedFlags(caseData, question) {
  const texts = collectText(caseData).concat(question);
  const detected = redFlagPatterns
    .filter(([pattern]) => texts.some((text) => hasAffirmativeMatch(text, pattern)))
    .map(([, description]) => description);
  const vitals = caseData.vitals || {};
  const oxygen = vitals.oxygenSaturation;
  const systolic = vitals.systolicBloodPressure;
  const pulse = vitals.pulseBpm;
  const respiratoryRate = vitals.respiratoryRate;
  const temperatureC = vitals.temperatureC;

  if (oxygen !== null && oxygen !== undefined && oxygen < 90) {
    detected.push('Very low oxygen saturation');
  }
  if (systolic !== null && systolic !== undefined && systolic < 90) {
    detected.push('Low systolic blood pressure');
  }
  if (pulse !== null && pulse !== undefined && (pulse < 40 || pulse > 150)) {
    detected.push('Markedly abnormal pulse');
  }
  if (respiratoryRate !== null && respiratoryRate !== undefined
    && (respiratoryRate < 8 || respiratoryRate > 30)) {
    detected.push('Markedly abnormal respiratory rate');
  }
  if (temperatureC !== null && temperatureC !== undefined
    && (temperatureC >= 40.5 || temperatureC < 32)) {
    detected.push('Extreme body temperature');
  }
  return [...new Set(detected)];
}

module.exports = { detectEmergencyRedFlags };
