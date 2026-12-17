import {instructionButton} from './instructions.js';

const stages = [
  ['Find the right papers', 'Search OpenAlex or Crossref by title, subject, or DOI. Pick two papers to teach with and a third to try the workflow on.', 'search', '/research', 'Find papers'],
  ['Teach KATA your routine', 'Record yourself saving, tagging, and setting a priority on one paper. Repeat those actions in the same order on a second paper. Review what stays fixed and what KATA should ask for.', 'teach', '/teach', 'Start teaching'],
  ['Review and replay', 'Choose another paper in a learned workflow. Preview its changes, then apply them or cancel. You stay in control of every replay.', 'replay', '/tools', 'Open tools'],
];

let pageTurnsChoice = null;

export function pageTurnProgress(top, distance, count) {
  if (count <= 1) return 0;
  return Math.max(0, Math.min(count - 1, -top / Math.max(1, distance) * (count - 1)));
}

export function landing() {
  return `<div class="silk book-site">
    <a class="book-skip" href="#overview">Skip to content</a>
    <header class="book-nav">
      <a href="/" data-nav class="book-brand" aria-label="KATA home">KATA<span aria-hidden="true">.</span></a>
      <nav aria-label="Explore KATA">
        <a href="#method">How it works</a>
        <a href="/learn" data-nav>Learn</a>
        <a href="/developers" data-nav>Developers</a>
      </nav>
      <div class="book-nav-actions">
        ${instructionButton('start')}
        <a class="book-workspace" data-nav href="/dashboard">Workspace <span aria-hidden="true">↗</span></a>
      </div>
    </header>
    <main id="overview" tabindex="-1">
      <section class="book-spread book-intro" aria-labelledby="intro-heading">
        <div class="book-page book-page-left">
          <p class="book-kicker">KATA / Research automation</p>
          <h1 id="intro-heading">Teach it once.<br><em>Replay it.</em></h1>
          <p class="book-lede">Show KATA how you save, tag, and prioritize two papers. Preview the same steps on the next paper before you apply them.</p>
          <div class="book-actions">
            <a class="book-primary" data-nav href="/research">Find papers <span aria-hidden="true">↗</span></a>
            <a class="book-text-link" href="#method">How it works <span aria-hidden="true">↓</span></a>
          </div>
          <span class="book-folio" aria-hidden="true">01</span>
        </div>
        <div class="book-page book-page-right book-title-page">
          <div class="book-mark" aria-hidden="true"><span>K</span></div>
          <div class="book-source">
            <p class="book-kicker">Research sources</p>
            <p>OpenAlex <span aria-hidden="true">/</span> Crossref</p>
            <small>Free to use · No account required</small>
          </div>
          <span class="book-folio" aria-hidden="true">02</span>
        </div>
      </section>
      <section class="book-track" id="method" tabindex="-1" aria-labelledby="method-heading">
        <div class="book-spread book-workflow">
          <div class="book-page book-page-left book-fixed">
            <p class="book-kicker">The workflow</p>
            <h2 id="method-heading">How it <em>works.</em></h2>
            <p class="book-lede">Follow the steps from finding papers to reviewing a replay.</p>
            <p class="book-highlight" aria-label="Find papers, teach a routine, review and replay">
              <span data-book-highlight data-highlight="background">Find papers</span>
              <span data-book-highlight data-highlight="half">Teach a routine</span>
              <span data-book-highlight data-highlight="underline">Review and replay</span>
            </p>
            <button class="book-motion-toggle" type="button" data-book-motion hidden aria-pressed="false">Page turns</button>
            ${instructionButton('start')}
            <span class="book-folio" aria-hidden="true">03</span>
          </div>
          <div class="book-pages">
            ${stages.map(([title, copy, guide, path, action], i) => `
              <article class="book-page book-page-right book-step" data-book-step>
                <p class="book-kicker">Step 0${i+1} / 03</p>
                <h3>${title}</h3>
                <p class="book-lede">${copy}</p>
                <div class="book-actions">
                  <a class="book-primary" data-nav href="${path}">${action} <span aria-hidden="true">↗</span></a>
                  ${instructionButton(guide, title)}
                </div>
                <span class="book-folio" aria-hidden="true">0${i+4}</span>
              </article>`).join('')}
          </div>
          <div class="book-controls" hidden aria-label="Workflow pages">
            <button type="button" data-book-prev aria-label="Previous workflow page">←</button>
            <span data-book-status aria-live="polite"></span>
            <button type="button" data-book-next aria-label="Next workflow page">→</button>
          </div>
        </div>
      </section>
      <footer class="book-spread book-end">
        <div class="book-page book-page-left">
          <p class="book-kicker">KATA / Explore</p>
          <h2>Continue <em>reading.</em></h2>
          <a class="book-text-link" href="#overview">Back to the beginning <span aria-hidden="true">↑</span></a>
          <span class="book-folio" aria-hidden="true">07</span>
        </div>
        <div class="book-page book-page-right">
          <p class="book-kicker">Explore KATA</p>
          <nav class="book-end-links" aria-label="More about KATA">
            <a href="/learn" data-nav>Learn <span aria-hidden="true">↗</span></a>
            <a href="/developers" data-nav>Developers <span aria-hidden="true">↗</span></a>
            <a href="https://github.com/dharan1007/kata">GitHub <span aria-hidden="true">↗</span></a>
          </nav>
          <span class="book-folio" aria-hidden="true">08</span>
        </div>
      </footer>
    </main>
  </div>`;
}

// The document remains a complete, readable sequence when motion is unavailable.
export function mountBook(root) {
  const track = root.querySelector('.book-track');
  if (!track) return () => {};
  const spread = track.querySelector('.book-workflow');
  const steps = [...track.querySelectorAll('[data-book-step]')];
  const highlights = [...track.querySelectorAll('[data-book-highlight]')];
  const controls = track.querySelector('.book-controls');
  const previous = controls.querySelector('[data-book-prev]');
  const next = controls.querySelector('[data-book-next]');
  const status = controls.querySelector('[data-book-status]');
  const media = window.matchMedia('(min-width: 850px) and (min-height: 620px)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const motion = track.querySelector('[data-book-motion]');
  let frame = 0;
  let active = -1;
  function update() {
    frame = 0;
    if (!track.classList.contains('book-enhanced')) return;
    const distance = Math.max(1, track.offsetHeight - spread.offsetHeight);
    const progress = pageTurnProgress(track.getBoundingClientRect().top, distance, steps.length);
    const index = Math.round(progress);
    highlights.forEach((item, i) => {
      const fill = Math.max(0, Math.min(1, progress - i + 1));
      item.style.setProperty('--book-highlight-fill', `${fill * 100}%`);
    });
    steps.forEach((step, i) => {
      const turn = Math.max(0, Math.min(1, progress - i));
      step.style.setProperty('--book-turn', `${-180 * turn}deg`);
      if (i !== index && step.contains(document.activeElement)) next.focus({preventScroll:true});
      step.inert = i !== index;
      step.setAttribute('aria-hidden', String(i !== index));
    });
    if (active !== index) {
      active = index;
      highlights.forEach((item, i) => item.classList.toggle('is-current', i === index));
      status.textContent = `${index+1} / ${steps.length}`;
      if (index === 0 && document.activeElement === previous) next.focus({preventScroll:true});
      if (index === steps.length - 1 && document.activeElement === next) previous.focus({preventScroll:true});
      previous.disabled = index === 0;
      next.disabled = index === steps.length - 1;
    }
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(update); }
  function go(offset) {
    const index = Math.max(0, Math.min(steps.length - 1, active + offset));
    const distance = Math.max(1, track.offsetHeight - spread.offsetHeight);
    window.scrollBy({top:track.getBoundingClientRect().top + distance * index / (steps.length - 1), behavior:reduced.matches?'auto':'smooth'});
  }
  const prevClick = () => go(-1);
  const nextClick = () => go(1);
  function configure() {
    const enabled = media.matches && (pageTurnsChoice ?? !reduced.matches);
    track.classList.toggle('book-enhanced', enabled);
    motion.hidden = !media.matches;
    motion.setAttribute('aria-pressed', String(enabled));
    controls.hidden = !enabled;
    if (enabled) { active = -1; update(); }
    else {
      steps.forEach(step => { step.inert = false; step.removeAttribute('aria-hidden'); step.style.removeProperty('--book-turn'); });
      highlights.forEach(item => {
        item.classList.remove('is-current');
        item.style.removeProperty('--book-highlight-fill');
      });
    }
  }
  const toggleMotion = () => {
    pageTurnsChoice = !(pageTurnsChoice ?? !reduced.matches);
    configure();
    window.scrollBy({top:track.getBoundingClientRect().top - (pageTurnsChoice?0:76), behavior:'auto'});
  };
  motion.addEventListener('click', toggleMotion);
  previous.addEventListener('click', prevClick);
  next.addEventListener('click', nextClick);
  window.addEventListener('scroll', schedule, {passive:true});
  window.addEventListener('resize', schedule);
  media.addEventListener('change', configure);
  reduced.addEventListener('change', configure);
  configure();
  return () => {
    if (frame) cancelAnimationFrame(frame);
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    media.removeEventListener('change', configure);
    reduced.removeEventListener('change', configure);
    motion.removeEventListener('click', toggleMotion);
    previous.removeEventListener('click', prevClick);
    next.removeEventListener('click', nextClick);
  };
}
