/* Project grid filtering: status chips + search bar. Shared by / and /projects/. */
export function initFilters({ interceptSearch = false } = {}) {
  const cards = [...document.querySelectorAll('[data-card]')];
  const chips = document.querySelector('[data-chips]');
  const search = document.querySelector('form[data-search]');
  const empty = document.querySelector('[data-empty]');
  const count = document.querySelector('[data-count]');
  if (!cards.length) return;

  const q = new URLSearchParams(location.search);
  const state = {
    status: q.get('status') === 'available' ? 'available' : q.get('status') || 'all',
    loc: q.get('loc') || '',
    type: q.get('type') || '',
    bhk: q.get('bhk') || '',
  };

  function apply() {
    let shown = 0;
    cards.forEach((c) => {
      const d = c.dataset;
      const ok =
        (state.status === 'all' || (state.status === 'available' ? d.status !== 'sold-out' : d.status === state.status)) &&
        (!state.loc || d.loc === state.loc) &&
        (!state.type || d.type === state.type) &&
        (!state.bhk || d.bhk.split(',').includes(state.bhk));
      c.hidden = !ok;
      if (ok) shown++;
    });
    if (empty) empty.hidden = shown > 0;
    if (count) count.textContent = '· Showing ' + shown + (shown === 1 ? ' project' : ' projects');
    chips?.querySelectorAll('[data-chip]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.chip === state.status)));
  }

  if (chips) {
    chips.hidden = false;
    chips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-chip]');
      if (!b) return;
      state.status = b.dataset.chip;
      apply();
    });
  }
  if (search) {
    ['loc', 'type', 'bhk'].forEach((k) => { if (state[k]) search.elements.namedItem(k).value = state[k]; });
    if (interceptSearch) {
      search.addEventListener('submit', (e) => {
        e.preventDefault();
        ['loc', 'type', 'bhk'].forEach((k) => (state[k] = search.elements.namedItem(k).value));
        state.status = 'all';
        apply();
        document.getElementById('projects')?.scrollIntoView({ block: 'start' });
      });
    }
  }
  document.querySelector('[data-reset]')?.addEventListener('click', () => {
    Object.assign(state, { status: 'all', loc: '', type: '', bhk: '' });
    search?.reset();
    apply();
  });
  apply();
}
