# Breach response checklist

**TODO: legal review.** Adapt this operational checklist to the service's
deployment, contracts, and applicable notification duties before relying on it.
It is not legal advice and does not establish regulatory compliance.

## Prepare

- [ ] Name an incident lead, privacy/legal contact, security contact, and
      communications approver; keep current out-of-band contact details.
- [ ] Maintain an inventory of systems, processors, data regions, backups,
      encryption keys, and access paths.
- [ ] Verify that database and encryption-key backups can be restored by
      authorized personnel.
- [ ] Record the applicable retention, escalation, and notification playbooks
      after legal review.

## Detect and contain

- [ ] Record the discovery time, reporter, affected service, and known facts.
- [ ] Preserve relevant logs and evidence with access controls; do not copy
      case text, credentials, or patient identifiers into incident tickets.
- [ ] Restrict or disable compromised credentials, tokens, integrations, or
      systems; preserve evidence before destructive remediation where safe.
- [ ] Assess whether unauthorized access is ongoing and whether affected
      systems need isolation.

## Assess

- [ ] Identify data categories, approximate records and people affected, time
      window, and the systems/processors involved.
- [ ] Determine whether data was accessed, changed, lost, disclosed, or
      unavailable; distinguish confirmed facts from hypotheses.
- [ ] Assess encryption status, key exposure, backup copies, and re-identification
      risks.
- [ ] Ask privacy counsel to determine applicable jurisdictions, deadlines,
      regulator and individual notice requirements, and contractual duties.
- [ ] Keep a dated decision log, including reasons for any decision not to
      notify.

## Remediate and communicate

- [ ] Remove unauthorized access and remediate the root cause.
- [ ] Coordinate notices with legal counsel and affected processors; use clear,
      factual language and provide practical protective steps.
- [ ] Route medical-safety concerns to the clinical safety lead without
      including unnecessary personal data.
- [ ] Provide a monitored contact channel and track questions and actions.

## Recover and learn

- [ ] Verify the system is secure before restoring normal service.
- [ ] Monitor for recurrence and document validation evidence.
- [ ] Complete a post-incident review, owners, and due dates for corrective work.
- [ ] Update this checklist, data inventory, risk assessments, and training.
