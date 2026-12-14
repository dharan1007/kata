import {instructionButton} from './instructions.js';

const stages = [
  ['Find the right papers', 'Search OpenAlex or Crossref by title, subject, or DOI. Pick two papers to teach with and a third to try the workflow on.', 'search', '/research', 'Find papers'],
  ['Teach KATA your routine', 'Record yourself saving, tagging, and setting a priority on one paper. Repeat those actions in the same order on a second paper. Review what stays fixed and what KATA should ask for.', 'teach', '/teach', 'Start teaching'],
  ['Review and replay', 'Choose another paper in a learned workflow. Preview its changes, then apply them or cancel. You stay in control of every replay.', 'replay', '/tools', 'Open tools'],
];

export function landing() {
  return `<div class="silk">
    <a class="silk-skip" href="#overview">Skip to content</a>
    <header class="silk-nav silk-wrap">
      <a href="/" data-nav class="silk-name" aria-label="KATA home">KATA</a>
      <nav aria-label="Explore KATA">
        <a href="#method">How it works</a>
        <a href="/learn" data-nav>Learn</a>
        <a href="/developers" data-nav>Developers</a>
        <a href="/pricing">Citation audit</a>
      </nav>
      <div class="silk-actions">
        ${instructionButton('start')}
        <a class="silk-open" data-nav href="/dashboard"><span>Open </span>workspace <b aria-hidden="true">↗</b></a>
      </div>
    </header>
    <main id="overview" tabindex="-1">
      <section class="silk-intro silk-wrap" aria-labelledby="intro-heading">
        <div class="silk-copy">
          <p class="silk-label">Research automation</p>
          <h1 id="intro-heading">Teach it once.<br><em>Replay it.</em></h1>
          <p class="silk-lede">Show KATA how you save, tag, and prioritize two papers. Preview the same steps on the next paper before you apply them.</p>
          <div class="silk-cta">
            <a class="silk-start" data-nav href="/research">Find papers <b aria-hidden="true">↗</b></a>
            <a class="silk-more" href="#method">How it works <b aria-hidden="true">↓</b></a>
          </div>
        </div>
        <div class="silk-type" aria-hidden="true">
          <span class="silk-reg">+</span><span class="silk-reg">+</span>
          <span class="silk-initial">K</span>
          <span class="silk-reg">+</span><span class="silk-reg">+</span>
        </div>
      </section>
      <div class="silk-colophon silk-wrap">
        <p>Search across <strong>OpenAlex</strong> <i aria-hidden="true">/</i> <strong>Crossref</strong></p>
        <p>Free to use <i aria-hidden="true">·</i> No account required</p>
      </div>
      <section class="silk-method silk-wrap" id="method" tabindex="-1" aria-labelledby="method-heading">
        <div>
          <p class="silk-label">The workflow</p>
          <h2 id="method-heading">How it <em>works.</em></h2>
          ${instructionButton('start')}
        </div>
        <div class="silk-stages">${stages.map(([title, copy, guide, path, action], i) => `
          <details ${i === 0 ? 'open' : ''}>
            <summary><span>0${i+1}</span>${title}</summary>
            <p>${copy}</p>
            <div><a data-nav href="${path}">${action} <b aria-hidden="true">↗</b></a>${instructionButton(guide, title)}</div>
          </details>`).join('')}
        </div>
      </section>
    </main>
    <footer class="silk-wrap">
      <a class="silk-name" href="/" data-nav aria-label="KATA home">KATA</a>
      <nav aria-label="More about KATA">
        <a href="/learn" data-nav>Learn</a><a href="/developers" data-nav>Developers</a>
        <a href="/verify-ai-citations">Verify AI Citations</a>
        <a href="/openalex-mcp">OpenAlex MCP server</a>
        <a href="/citation-audit-manifest">Citation audit manifest</a>
        <a href="https://github.com/dharan1007/kata/tree/codex/kata-research-core">GitHub <b aria-hidden="true">↗</b></a>
      </nav>
    </footer>
  </div>`;
}
