(function () {
  'use strict';
  const byId = (id) => document.getElementById(id);
  async function api(path, options) {
    const response = await fetch(path, {
      credentials: 'include',
      headers: options?.body ? { 'Content-Type': 'application/json' } : undefined,
      ...options
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || 'Administration request failed.');
    }
    return response.json();
  }
  function table(rows, columns) {
    const element = document.createElement('table');
    const thead = document.createElement('thead');
    const head = document.createElement('tr');
    columns.forEach((column) => {
      const th = document.createElement('th');
      th.textContent = column;
      head.append(th);
    });
    thead.append(head);
    element.append(thead);
    const tbody = document.createElement('tbody');
    (rows || []).forEach((row) => {
      const tr = document.createElement('tr');
      columns.forEach((column) => {
        const td = document.createElement('td');
        td.textContent = row[column] == null ? '' : typeof row[column] === 'object'
          ? JSON.stringify(row[column]) : String(row[column]);
        tr.append(td);
      });
      tbody.append(tr);
    });
    element.append(tbody);
    return element;
  }
  async function loadUsers() {
    const search = byId('userSearch').value;
    const payload = await api(`/v1/admin/users?search=${encodeURIComponent(search)}&limit=25`);
    byId('usersData').replaceChildren(table(payload.items, ['id', 'display_name', 'email', 'role', 'discipline', 'country', 'professional_verified']));
  }
  async function loadVerifications() {
    const payload = await api('/v1/admin/verifications?status=pending&limit=25');
    byId('verificationsData').replaceChildren(table(payload.items, ['id', 'display_name', 'email', 'document_type', 'submitted_at']));
  }
  async function loadReports() {
    const payload = await api('/v1/admin/reports?status=open&limit=25');
    byId('reportsData').replaceChildren(table(payload.items, ['id', 'reporter_name', 'reason', 'post_id', 'comment_id', 'created_at']));
  }
  async function loadContent() {
    const payload = await api('/v1/admin/content?kind=pages&limit=25');
    byId('contentData').replaceChildren(table(payload.items, ['id', 'slug', 'locale', 'title', 'status', 'updated_at']));
  }
  async function loadAi() {
    const thumbsDown = byId('thumbsDown').checked;
    const payload = await api(`/v1/admin/ai-sessions?thumbsDown=${thumbsDown}&limit=25`);
    byId('aiData').replaceChildren(table(payload.items, ['id', 'question', 'thumbs_down', 'review_status', 'created_at']));
  }
  async function loadKnowledge() {
    const payload = await api('/v1/admin/knowledge-queue?limit=25');
    byId('knowledgeData').replaceChildren(table(payload.items, ['id', 'category', 'title', 'status', 'source', 'reviewed_at']));
  }
  async function loadAnalytics() {
    const payload = await api('/v1/admin/analytics');
    const wrapper = document.createElement('div');
    wrapper.className = 'cards';
    [
      ['Cases', payload.cases],
      ['AI usage', payload.aiUsage],
      ['Error rate', `${(payload.errorRate * 100).toFixed(2)}%`]
    ].forEach(([label, value]) => {
      const metric = document.createElement('div');
      metric.className = 'metric';
      metric.textContent = `${label}: ${value}`;
      wrapper.append(metric);
    });
    wrapper.append(document.createTextNode(`By discipline: ${JSON.stringify(payload.usersByDiscipline)}; by country: ${JSON.stringify(payload.usersByCountry)}`));
    byId('analyticsData').replaceChildren(wrapper);
  }
  async function loadAudit() {
    const payload = await api('/v1/admin/audit-logs?limit=25');
    byId('auditData').replaceChildren(table(payload.items, ['id', 'actor_name', 'action', 'entity_type', 'entity_id', 'created_at']));
  }
  document.addEventListener('DOMContentLoaded', async () => {
    byId('userSearch').addEventListener('change', loadUsers);
    byId('thumbsDown').addEventListener('change', loadAi);
    document.querySelectorAll('[data-export]').forEach((button) => button.addEventListener('click', () => {
      window.location.href = `/v1/admin/export/${button.dataset.export}.csv`;
    }));
    try {
      await Promise.all([loadUsers(), loadVerifications(), loadReports(), loadContent(), loadAi(), loadKnowledge(), loadAnalytics(), loadAudit()]);
    } catch (error) {
      byId('error').textContent = error.message;
      byId('error').hidden = false;
    } finally {
      byId('loading').hidden = true;
    }
  });
})();
