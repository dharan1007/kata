import {guides} from './guide-topics.js';

const pages = {
  '/': ['start', 'search', 'teach', 'replay'],
  '/dashboard': ['dashboard', 'library', 'start', 'status'],
  '/research': ['search', 'filters', 'saved', 'library', 'collections', 'citations', 'searches', 'recording'],
  '/teach': ['teach', 'examples', 'permissions', 'replay', 'transfer'],
  '/automations': ['rules', 'manage'],
  '/tools': ['tools', 'replay', 'permissions', 'transfer'],
  '/developers': ['developers', 'protocols'],
  '/activity': ['activity', 'backup'],
  '/learn': ['start', 'search', 'rules', 'teach', 'protocols', 'manage'],
  '/settings': ['backup', 'status', 'restore', 'reset', 'recovery']
};

// These selectors point to layout landmarks, never user-entered paper titles.
const areas = {
  '/dashboard': [
    ['.page > .section:first-of-type h2', 'library'],
    ['.goal-grid', 'start', 'before'],
    ['.section-bar', 'status', 'append']
  ],
  '/research': [
    ['.search details summary', 'filters'],
    ['#library > summary', 'library'],
    ['#library > [aria-label="Filter by collection"]', 'collections', 'before'],
    ['#library > h3:first-of-type', 'citations'],
    ['#library > h3:last-of-type', 'searches'],
    ['[data-kata-library] summary', 'citations'],
    ['.record-banner', 'recording', 'append'],
    ['.research-layout section .section-bar', 'search', 'append'],
    ['.research-layout aside .section-bar', 'saved', 'append']
  ],
  '/teach': [
    ['.teach-grid article .section-bar', 'teach', 'append'],
    ['.teach-grid details summary', 'examples'],
    ['form[data-form="compile"]', 'examples', 'before'],
    ['.page > .section .section-bar', 'permissions', 'append'],
    ['[data-studio="teach"] > h2', 'examples'],
    ['[data-studio="teach"] > h3', 'transfer']
  ],
  '/automations': [
    ['.preview-panel h2', 'rules'],
    ['.page .section-bar', 'manage', 'append']
  ],
  '/tools': [
    ['.connection > div', 'status', 'append'],
    ['.section-bar', 'tools', 'append']
  ],
  '/developers': [
    ['.protocol-cards article h2', 'protocols'],
    ['.section-bar', 'developers', 'append'],
    ['.page > .section:last-child h2', 'protocols']
  ],
  '/learn': ['search', 'rules', 'teach', 'protocols', 'manage'].map((topic,i) =>
    [`.docs > article:nth-of-type(${i+1}) h2`,topic]),
  '/settings': [
    ['.settings-grid article:nth-child(-n+2) h2', 'status'],
    ['.settings-grid article:nth-child(3) h2', 'backup'],
    ['.settings-grid article:nth-child(4) h2', 'reset'],
    ['.settings-grid details summary', 'reset'],
    ['.restore-panel:first-of-type h2', 'backup'],
    ['.restore-panel:last-of-type h2', 'restore']
  ]
};

export function instructionButton(topic, section = '') {
  return `<button type="button" class="guide-pill${section ? ' guide-small' : ''}" data-guide="${topic}" aria-controls="kata-instructions"
    aria-expanded="false" aria-label="Instructions for ${section || guides[topic].title}">Instructions</button>`;
}

const panel = `<div class="guide-top">
  <strong>Instructions</strong>
  <button type="button" data-help="minimize" aria-label="Minimize instructions" title="Minimize instructions">−</button>
  <button type="button" data-help="close" aria-label="Close instructions" title="Close instructions">×</button>
</div>
<div class="guide-content">
  <select aria-label="Instruction topic"></select>
  <div class="guide-current" aria-live="polite" aria-atomic="true">
    <p class="guide-progress"></p>
    <h2 tabindex="-1"></h2>
    <p class="guide-detail"></p>
  </div>
  <button type="button" class="guide-locate" data-help="locate"></button>
  <details><summary>Stuck?</summary><p></p></details>
  <div class="guide-controls">
    <button type="button" data-help="back">Back</button>
    <button type="button" data-help="next">Next step →</button>
  </div>
</div>`;

export function installInstructions(root, { navigate, busy = () => false, getState } = {}) {
  if (!root?.nodeType || typeof MutationObserver === 'undefined') return () => {};
  const desk = document.createElement('aside');
  desk.id = 'kata-instructions';
  desk.hidden = true;
  desk.className = 'guide-desk';
  desk.setAttribute('aria-label', 'Step-by-step instructions');
  desk.innerHTML = panel;
  document.body.append(desk);
  const find = selector => desk.querySelector(selector);
  const topic = find('select');
  const locate = find('[data-help="locate"]');
  const toggle = find('[data-help="minimize"]');
  const title = find('h2');
  const tip = find('details');
  let page, origin, active, index = 0, guidedPath, highlighted, lastSlot;
  const pageKey = () => location.pathname;
  const choices = path => pages[path] ?? ['missing'];
  const anchor = () => origin?.isConnected ? origin : root.querySelector('[data-guide]');
  const step = () => guides[active].steps[index];

  function clearHighlight() {
    highlighted?.classList.remove('guide-target');
    highlighted = null;
  }
  function minimize(reduced) {
    desk.classList.toggle('guide-mini', reduced);
    const action = reduced ? 'Expand instructions' : 'Minimize instructions';
    toggle.setAttribute('aria-label', action);
    toggle.title = action;
    toggle.textContent = reduced ? '+' : '−';
    find('.guide-top strong').textContent = reduced ? 'Step ' + (index + 1) + ' · Instructions' : 'Instructions';
  }
  function close(restore = true) {
    if (desk.hidden) return;
    desk.hidden = true;
    clearHighlight();
    const opener = anchor();
    opener?.setAttribute('aria-expanded', 'false');
    if (restore) opener?.focus();
    guidedPath = null;
    origin = null;
  }
  function targetForStep() {
    const [, , selector, path] = step();
    const destination = path ?? guides[active].path;
    // Only reuse a landmark on another route when it is the same shared workflow.
    const shared = selector?.includes('[data-studio="replay"]') ||
      selector === '[data-refresh-webmcp]' || active === 'missing';
    return selector && (shared || destination === pageKey()) ? root.querySelector(selector) : null;
  }
  function refreshLink() {
    const [, , selector, path] = step();
    const destination = path ?? guides[active].path;
    const local = targetForStep();
    const travel = !local && destination !== pageKey() && navigate;
    locate.hidden = !(local || travel) || !selector;
    locate.textContent = travel ? 'Go to ' + (destination.slice(1) || 'home') + ' →' : 'Show me ↓';
  }
  function display(focus = true) {
    clearHighlight();
    const guide = guides[active];
    const [label, description] = step();
    find('.guide-progress').textContent = `Step ${index + 1} of ${guide.steps.length}`;
    title.textContent = label;
    find('.guide-detail').textContent = description;
    tip.open = false;
    find('details p').textContent = guide.tip;
    find('[data-help="back"]').disabled = !index;
    find('[data-help="next"]').textContent = index === guide.steps.length - 1 ? 'Done' : 'Next step →';
    refreshLink();
    minimize(false);
    desk.scrollTop = 0;
    if (focus) title.focus({preventScroll:true});
  }
  function open(button) {
    if (button === origin && !desk.hidden) {
      if (desk.classList.contains('guide-mini')) { minimize(false); title.focus(); }
      else close();
      return;
    }
    origin?.setAttribute('aria-expanded', 'false');
    origin = button;
    origin.setAttribute('aria-expanded', 'true');
    active = button.dataset.guide;
    index = 0;
    const items = new Set([active, ...choices(pageKey()), ...root.querySelectorAll('[data-guide]')].map(
      item => typeof item === 'string' ? item : item.dataset.guide));
    topic.replaceChildren(...[...items].map(id => new Option(guides[id].title, id)));
    topic.value = active;
    desk.hidden = false;
    display();
  }
  function pointToStep() {
    const [, , selector, path] = step();
    if (!selector) return;
    const destination = path ?? guides[active].path;
    if (!targetForStep() && destination !== pageKey() && navigate) {
      if (busy()) {
        locate.textContent = 'Finish the current action first';
        return;
      }
      guidedPath = destination;
      navigate(destination);
    }
    // Let the workflow studio attach its live forms before locating the field.
    queueMicrotask(() => {
      if (desk.hidden) return;
      clearHighlight();
      const target = targetForStep();
      if (!target) { refreshLink(); tip.open = true; return; }
      for (let parent = target; parent && parent !== root; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS') parent.open = true;
      }
      highlighted = target;
      target.classList.add('guide-target');
      if (!target.matches('button, a, input, select, textarea, [tabindex]')) target.tabIndex = -1;
      if (window.matchMedia('(max-width: 1050px), (max-height: 620px)').matches) minimize(true);
      target.scrollIntoView({block:'center', inline:'nearest'});
      const a = target.getBoundingClientRect(), b = desk.getBoundingClientRect();
      if (a.right > b.left && a.bottom > b.top && a.top < b.bottom) minimize(true);
      target.focus({preventScroll:true});
    });
  }
  function mount() {
    const path = pageKey();
    if (page !== path) {
      if (guidedPath !== path && !desk.hidden) {
        if (path === '/research' && root.querySelector('.record-banner')) {
          active = 'recording';
          index = 0;
          topic.replaceChildren(...choices(path).map(id => new Option(guides[id].title,id)));
          topic.value = active;
          display(false);
        } else close(false);
      }
      page = path;
      guidedPath = null;
    }
    const recording = root.querySelector('.record-banner');
    if (recording) lastSlot = getState?.().recording;
    const pageTopic = recording ? 'recording' : choices(path)[0];
    const heading = root.querySelector('.page-head');
    if (heading && !heading.querySelector('[data-guide]')) {
      heading.insertAdjacentHTML('beforeend', instructionButton(pageTopic));
    }
    const targets = [
      ...(areas[path] ?? []),
      ['[data-studio="replay"] > h2', 'replay'],
      ['[data-studio="replay"] article > h3', 'transfer'],
      ['.global-record', 'recording', 'append'],
      ['.stage > .callout[role="alert"], #storage-warning, :scope > .callout[role="alert"]:not(#storage-warning)', 'recovery', 'append']
    ];
    for (const [selector, id, position] of targets) {
      for (const el of root.querySelectorAll(selector)) {
        if (el.hasAttribute('data-guided')) continue;
        el.setAttribute('data-guided', '');
        const markup = instructionButton(id, guides[id].title);
        el.insertAdjacentHTML(position === 'append' ? 'beforeend' : position === 'before' ? 'beforebegin' : 'afterend', markup);
      }
    }
    if (!desk.hidden) {
      if (active === 'recording' && lastSlot && !recording && path === '/research' && origin && !origin.isConnected) {
        // A finished demo leaves the user on Research. Offer the next real action.
        active = 'teach';
        const current = getState();
        const count = (current.teachingExamples?.length ?? 0) +
          Number(Boolean(current.demos.A.length)) + Number(Boolean(current.demos.B.length));
        index = count >= 2 ? 3 : current.demos.A.length ? 2 : 1;
        if (![...topic.options].some(option => option.value === active)) topic.add(new Option(guides[active].title, active));
        topic.value = active;
        display(false);
      }
      for (const id of choices(path)) {
        if (![...topic.options].some(option => option.value === id)) topic.add(new Option(guides[id].title, id));
      }
      if (!origin?.isConnected) {
        origin = root.querySelector(`[data-guide="${active}"]`) ?? root.querySelector('[data-guide]');
        origin?.setAttribute('aria-expanded', 'true');
      }
      refreshLink();
    }
    if (!recording) lastSlot = null;
  }
  function click(event) {
    const button = event.target.closest?.('[data-guide]');
    if (!button || !Object.hasOwn(guides, button.dataset.guide)) return;
    event.preventDefault();
    event.stopPropagation();
    open(button);
  }
  function escape(event) {
    if (event.key === 'Escape' && !desk.hidden && !event.defaultPrevented) {
      event.preventDefault();
      close(desk.contains(document.activeElement));
    }
  }
  topic.addEventListener('change', () => { active = topic.value; index = 0; display(false); });
  desk.addEventListener('click', event => {
    switch (event.target.closest('button')?.dataset.help) {
      case 'close': close(); break;
      case 'minimize': minimize(!desk.classList.contains('guide-mini')); break;
      case 'locate': pointToStep(); break;
      case 'back': if (index) { index--; display(); } break;
      case 'next':
        if (index + 1 === guides[active].steps.length) close();
        else { index++; display(); }
        break;
    }
  });
  root.addEventListener('click', click, true);
  document.addEventListener('keydown', escape);
  const observer = new MutationObserver(mount);
  // Studio and library sections are attached by the preceding root observer.
  observer.observe(root, {childList:true});
  mount();
  return () => {
    observer.disconnect();
    root.removeEventListener('click', click, true);
    document.removeEventListener('keydown', escape);
    clearHighlight();
    desk.remove();
  };
}
