(function () {
  'use strict';
  const byId = (id) => document.getElementById(id);
  async function api(path) {
    const response = await fetch(path, { credentials: 'include' });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Community request failed.');
    return payload;
  }
  function textElement(tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  async function loadSpace(spaceId) {
    const payload = await api(`/v1/community/spaces/${spaceId}/posts`);
    const posts = byId('posts');
    posts.replaceChildren();
    if (!payload.posts?.length) {
      posts.append(textElement('p', 'No posts in this space yet.'));
      return;
    }
    payload.posts.forEach((post) => {
      const article = textElement('article', '', 'post');
      article.append(textElement('h3', post.title));
      article.append(textElement('p', post.body));
      const author = textElement('p', `By ${post.author_name || 'Community member'}`);
      if (post.verified_professional) author.append(textElement('span', ' Verified professional ', 'verified'));
      article.append(author);
      posts.append(article);
    });
  }
  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const payload = await api('/v1/community/spaces');
      const spaces = byId('spaces');
      spaces.replaceChildren();
      (payload.spaces || []).forEach((space) => {
        const card = textElement('article', '', 'card');
        card.append(textElement('h3', space.title));
        card.append(textElement('p', `${space.discipline} · ${space.topic}`));
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Open';
        button.addEventListener('click', () => loadSpace(space.id));
        card.append(button);
        spaces.append(card);
      });
      if (!payload.spaces?.length) spaces.append(textElement('p', 'No community spaces are available.'));
    } catch (error) {
      byId('status').textContent = error.message;
    }
  });
})();
