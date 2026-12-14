// Targets are read-only landmarks. No sample data or workflow commands run from help.
export const guides = {
  start: {
    title: 'Your first workflow', path: '/',
    steps: [
      ['Find three papers', 'Open Research. Enter a subject, title, or DOI and select Search. Leave three papers unsaved so you can teach with two and try the result on a third.', '#research-query', '/research'],
      ['Show KATA twice', 'In Teach, choose Record A. Save a paper, add a tag, set a priority, then finish the demo. Select Record B in Teach and repeat the steps on a different paper.', '[data-record="A"]', '/teach'],
      ['Check what KATA learned', 'In Learn from multiple examples, name the workflow and review the examples. Check which values stay fixed. Install only if the actions match your routine.', '[name="workflowName"]', '/teach'],
      ['Try another paper', 'Under Run a learned workflow, choose your third paper. Select Preview changes. Cancel to leave it alone, or apply the reviewed changes.', '[data-studio="replay"]', '/tools']
    ],
    tip: 'Your papers stay in this browser. Use Export JSON in Settings to take a backup before changing browsers.'
  },
  dashboard: {
    title: 'Use your workspace', path: '/dashboard',
    steps: [
      ['Start with a paper', 'Choose Research with live data to search. Open library takes you straight to filters, imports, and saved searches.', '.goal-grid [data-go="/research"]'],
      ['Choose how to repeat your work', 'Use Teach a tool to demonstrate steps on two papers. Use Automate triage to specify rules like a publication year or citation threshold.', '.goal-grid [data-go="/teach"]'],
      ['Check the results', 'Return here for recent papers and totals. Activity shows what ran and which actions failed.', '.metrics']
    ],
    tip: 'An empty library can mean you opened a different browser or profile. Check the original profile before restoring a backup.'
  },
  status: {
    title: 'Check your connection', path: '/dashboard',
    steps: [
      ['Check the HTTP API', 'Online means KATA can reach its server. If it stays on Checking, go to Settings and choose Recheck.', '[data-health]', '/settings'],
      ['Check browser tools separately', 'WebMCP depends on browser support. Re-register if you see a registration error. Compatibility mode still lets you use the website.', '[data-refresh-webmcp]', '/settings'],
      ['Check a provider', 'Try a search with one source at a time. Read any partial-results notice before working with the results.', '#research-source', '/research']
    ],
    tip: 'If only one source is unavailable, choose the other and remove filters that require OpenAlex.'
  },
  search: {
    title: 'Find papers', path: '/research',
    steps: [
      ['Choose your source', 'Pick OpenAlex, Crossref, or both. Use OpenAlex alone for year ranges or work types.', '#research-source'],
      ['Enter your search', 'Replace the search terms with your topic, a paper title, or a DOI. Set the maximum number of results per source.', '#research-query'],
      ['Run the search', 'Select Search to send the query to the chosen sources. If a source fails, read the notice above Results. Earlier results may still be shown.', 'form.search button.primary'],
      ['Choose a paper', 'Read the title, year, and authors. Open Source when available. Choose Save to add the paper to Workspace, or leave it unsaved for a recording.', '.research-layout > section']
    ],
    tip: 'For an empty result, remove work types and years, then try a shorter query. To teach a workflow, leave at least two papers unsaved.'
  },
  filters: {
    title: 'Refine a search', path: '/research',
    steps: [
      ['Narrow the dates', 'Select OpenAlex, then enter both From year and Through year in chronological order. Leave both blank to search all years.', '#research-year-from'],
      ['Choose work types', 'Select one or more types with OpenAlex. Hold Ctrl on Windows or Command on Mac to toggle individual choices.', '#research-work-types'],
      ['Browse more results', 'Choose one source, use a text query, and enable page browsing. With OpenAlex you can also enter author, institution, or venue IDs here.', 'input[name="browse"]'],
      ['Load further pages', 'Search again. Use Load next page when it appears. Only the first page triggers after-search rules.', 'form.search button.primary']
    ],
    tip: 'To search both providers, turn off page browsing and clear the OpenAlex-only filters.'
  },
  saved: {
    title: 'Organize saved papers', path: '/research',
    steps: [
      ['Save a result', 'Choose Save beside a paper. Its title then appears in Workspace. On narrow screens, scroll below the results.', '.research-layout > section'],
      ['Label your paper', 'Find that title in Workspace, enter a tag and select Add. Choose low, medium, or high priority from its menu.', '.research-layout > aside'],
      ['Add a private note', 'Type into Note and leave the field to save. Export a backup from Settings to keep notes when you move browsers.', '[data-note]']
    ],
    tip: 'A citation export omits notes and tags. Settings → Export JSON includes the full workspace.'
  },
  library: {
    title: 'Search your library', path: '/research',
    steps: [
      ['Find a saved paper', 'Open Library search, imports and saved searches. Filter by title, author, DOI, year, or tag. This searches only saved work.', '#library input[type="search"]'],
      ['Sort or narrow', 'Choose the sort order or pick a collection. Check the match count, especially when only the first 50 titles are shown.', '#library select[aria-label="Sort saved papers"]'],
      ['Take your citations with you', 'Use Export matches as BibTeX for the filtered set. For all saved papers, open Saved papers and choose Export citations (.ris).', '#library']
    ],
    tip: 'Library filters do not query publishers. To add more papers, run Search above or import a citation file.'
  },
  collections: {
    title: 'Collections and bulk edits', path: '/research',
    steps: [
      ['Make a collection', 'Enter a new collection name, choose its parent, and select Create collection. To move an existing collection, select it first and choose a different parent.', '[aria-label="New collection name"]'],
      ['Choose papers', 'Filter saved papers and check the number of matches. Every match is affected, including titles beyond the first 50.', '#library input[type="search"]'],
      ['Review the change', 'Enter a tag or select a destination collection. Choose Review bulk edit. Read the titles and count before applying.', '[aria-label="Tag all matches"]'],
      ['Remove with care', 'Review removal of matches shows the papers that would lose saved copies, notes, and tags. Choose Keep saved papers to cancel.', '#library']
    ],
    tip: 'Export JSON in Settings before removing papers. A citation file cannot recover notes.'
  },
  citations: {
    title: 'Import and export citations', path: '/research',
    steps: [
      ['Choose a citation file', 'In Import RIS or BibTeX, select a UTF-8 file up to 2 MB with up to 500 entries. Every paper needs a title.', '#library input[type="file"]'],
      ['Check the titles', 'Look through the proposed additions. Choose Import reviewed papers to save them. Only titles, authors, years, and DOIs are imported.', '#library input[type="file"]'],
      ['Export the right set', 'Filter your library and choose Export matches as BibTeX, or open Saved papers and export the full set as RIS.', '#library']
    ],
    tip: 'If nothing is added, check for duplicates and missing titles. Use Settings for a full KATA backup.'
  },
  searches: {
    title: 'Reuse a search', path: '/research',
    steps: [
      ['Set the fields', 'Enter search terms and choose the source, result limit, and any filters you want to reuse.', '#research-query'],
      ['Save the query', 'Under Saved searches choose Save current search fields. KATA saves your choices, not a frozen copy of the results.', '#library h3:last-of-type'],
      ['Load and search', 'Choose Load beside a saved search. Review the fields at the top, then select Search to get fresh results.', 'form.search button.primary']
    ],
    tip: 'Duplicate searches are skipped. Keep up to 64 distinct searches in this browser.'
  },
  recording: {
    title: 'Record a paper review', path: '/research',
    steps: [
      ['Check that recording is active', 'Look for the demo letter. If paused, choose Resume recording. If you have no active recording, start one in Teach.', '.record-banner'],
      ['Perform the actions', 'Save an unsaved result. In Workspace, enter a tag, select Add, then set priority. Use the same order for each demo.', '.research-layout'],
      ['Check the step list', 'Pause recording for unrelated edits. Add private note input creates a blank prompt for later, without teaching your note text.', '.record-banner + div'],
      ['End the demo', 'Select Finish demo. Return to Teach to record another paper or compare the examples.', '.record-banner [data-stop-recording]']
    ],
    tip: 'Recording changes real papers. To record again without replacing a finished example, keep it in Teach first.'
  },
  teach: {
    title: 'Teach a workflow', path: '/teach',
    steps: [
      ['Prepare two different papers', 'Search in Research and leave two results unsaved. Return to Teach. A fresh recording replaces the current steps in its slot.', '#research-query', '/research'],
      ['Record A', 'Choose Record A. In Research, save the first paper, add a tag, set its priority, and choose Finish demo.', '[data-record="A"]'],
      ['Record B', 'Come back to Teach. Choose Record B and repeat the same actions in the same order on the second paper. Finish the demo.', '[data-record="B"]'],
      ['Compare and install', 'Under Learn from multiple examples enter a unique workflow name. Review the examples, inspect the actions, then install the named workflow.', '[name="workflowName"]']
    ],
    tip: 'The papers must differ. Each recording needs the same sequence of actions. Open Edit recording to correct the order.'
  },
  examples: {
    title: 'Review your examples', path: '/teach',
    steps: [
      ['Compare the steps', 'Expand Edit recording under a completed demo to reorder or remove steps. Choose Save recording edits to keep your corrections.', '.teach-grid'],
      ['Keep additional examples', 'Two completed demos are enough. To add more, choose Keep example before using a slot again. You can review 2 to 64 examples.', '[data-studio="teach"]'],
      ['Inspect what changes', 'Give the workflow a unique name and select Review examples. Check fixed values and inputs. Paper IDs, tags, and priorities are sent to this KATA server for review.', '[name="workflowName"]'],
      ['Install after review', 'Choose Install beside the reviewed name only when every step is correct. Find the installed workflow below, or open Tools.', '[data-studio="teach"] form']
    ],
    tip: 'If a step differs, correct the indicated demo. If the examples are identical, choose another paper.'
  },
  permissions: {
    title: 'Manage browser access', path: '/teach',
    steps: [
      ['Identify the tool', 'Under Installed learned tools check the name, description, and accepted inputs. You can run a reviewed workflow locally without sharing it.', '.page > .section .section-bar'],
      ['Choose whether to share', 'Allow browser clients to run this tool makes it available to compatible clients. Grant access only if you trust those clients to change this library.', '[data-toggle-exposure]'],
      ['Review access', 'Choose Stop exposing to withdraw browser access. Open Tools and refresh the list to check your browser registration.', '[data-refresh-webmcp]', '/tools']
    ],
    tip: 'Compatibility mode means browser registration is unavailable. Local replay still works for installed workflows with a run form.'
  },
  replay: {
    title: 'Replay on another paper', path: '/tools',
    steps: [
      ['Locate your workflow', 'Open Tools and find Run a learned workflow. If it is missing, review and install a workflow in Teach first.', '[data-studio="replay"]'],
      ['Choose inputs', 'Pick another paper by title and fill in any other requested values. If a title is missing, search for it in Research first.', '[data-studio="replay"] form'],
      ['Preview before applying', 'Select Preview changes. Check the paper and every edit. Cancel preview to keep the library unchanged.', '[data-studio="replay"] form button[type="submit"]'],
      ['Confirm the result', 'Choose Apply reviewed changes only if the preview is correct. Open Research and find the paper in Workspace to check the result.', '.research-layout > aside', '/research']
    ],
    tip: 'Previews expire after five minutes. Preview again if inputs, the workflow, or your saved library changed.'
  },
  transfer: {
    title: 'Move a workflow', path: '/teach',
    steps: [
      ['Export the definition', 'Under Run a learned workflow choose Export workflow JSON. Check fixed paper IDs, tags, and priorities before sharing the file.', '[data-studio="replay"]'],
      ['Choose a trusted file', 'In Import a workflow select a reviewed KATA workflow JSON file. A full workspace backup belongs in Settings.', '[data-studio="teach"] input[type="file"]'],
      ['Review the actions', 'Check every action and value. Select Install reviewed workflow only if you want it to be able to change your local library.', '[data-studio="teach"] input[type="file"]']
    ],
    tip: 'Browser access is a separate choice. Review it under Installed learned tools.'
  },
  rules: {
    title: 'Create an automation', path: '/automations',
    steps: [
      ['Load candidate papers', 'Search in Research first. Return here to preview a rule against real results.', '#research-query', '/research'],
      ['Set the trigger', 'Name your rule. Choose Manual / agent to control when it runs, or use After search or Workspace open for a browser trigger.', '[name="trigger"]'],
      ['Limit the changes', 'Set year, citations, priority, tag, and maximum items. Keep Only unsaved works checked to skip papers you already saved.', '[name="maxItems"]'],
      ['Preview and enable', 'Select Preview exact effects. Check the number of matches and operations. Enable this exact rule only when you are ready.', 'form[data-form="automation"] button.primary']
    ],
    tip: 'No matches can mean the filters exclude every paper. A changed rule or workspace needs a fresh preview.'
  },
  manage: {
    title: 'Run or pause a rule', path: '/automations',
    steps: [
      ['Check the rule', 'Look for the name, trigger, status, and item limit under Configured automations. Create a rule first if the list is empty.', '.page > .section'],
      ['Control execution', 'Pause a rule to stop its trigger, or Resume when ready. Run now can change matching papers immediately.', '.automation-list'],
      ['Review activity', 'Open Activity and inspect the most recent entries before repeating a run.', '.activity-list', '/activity']
    ],
    tip: 'Browser triggers need KATA open. They do not run on a schedule while this browser is closed.'
  },
  tools: {
    title: 'Use browser tools', path: '/tools',
    steps: [
      ['Read the connection status', 'If the browser supports WebMCP, select Refresh to register tools again. Compatibility mode means the browser cannot register them.', '.connection'],
      ['Check the tool list', 'Review the built-in and learned tool names. For a learned tool, open Teach to control access for browser clients.', '.tool-grid'],
      ['Use a local workflow', 'With a workflow installed, scroll to Run a learned workflow. Select a paper and preview the edits before applying.', '[data-studio="replay"]']
    ],
    tip: 'If a learned workflow is missing, check its installation in Teach. Browser registration and local replay are separate.'
  },
  developers: {
    title: 'Use the API console', path: '/developers',
    steps: [
      ['Choose an endpoint', 'Open API reference and expand the GET or POST operation you want to use. The raw OpenAPI document is available as a download for API clients.', '#api-reference'],
      ['Check the inputs', 'Read the required parameters, types, and response codes. Expand the request example to inspect a copyable cURL command.', '.api-operations'],
      ['Try a live search', 'Expand GET /api/search. Enter a real research query and select a provider. Sending it makes a read-only search and does not save papers.', '.api-search-form'],
      ['Call a KATA tool', 'Choose a tool in the console. Read its schema, then enter matching JSON arguments. Send request calls the KATA server.', '.api-console-fields'],
      ['Review the response', 'Responses hide values whose field names look like credentials. Use Reveal sensitive values only when you trust the current screen.', '#developer-response']
    ],
    tip: 'The API console does not send your browser library to the server. Use the Research page to save papers in this browser.'
  },
  protocols: {
    title: 'Connect an API client', path: '/developers',
    steps: [
      ['Choose an endpoint', 'Use the API reference to read each HTTP method, route, inputs, and response codes.', '#api-reference'],
      ['Download the schema', 'Download OpenAPI JSON when your API client needs the machine-readable contract. You remain in the same KATA page.', '.api-download'],
      ['Prepare an MCP request', 'Expand POST /api/mcp to see its required headers and a tools/list example. A bearer token is needed only if the server owner configured one.', '#api-op-mcp-post'],
      ['Handle access privately', 'If your server requires a token, enter it in the optional masked field. It stays in this tab and is not sent by the help page.', '#api-mcp-token'],
      ['Understand tool scope', 'The API tool console sends arguments to the server and does not read this browser’s saved research workspace.', '.api-console-fields']
    ],
    tip: 'The raw /api/openapi route returns JSON for software clients. Human-readable endpoint details appear in API reference.'
  },
  activity: {
    title: 'Understand activity', path: '/activity',
    steps: [
      ['Find the latest action', 'Read from the top. Each entry shows its source, local time, and message. The list shows up to 100 recent entries.', '.activity-list'],
      ['Trace a failure', 'Match the time to the search, rule, or workflow. Check whether changes were already saved before retrying.', '.activity-list'],
      ['Keep a record', 'In Settings export diagnostics for troubleshooting or Export JSON for a full private backup. Clear activity only after saving what you need.', '[data-diagnostics]', '/settings']
    ],
    tip: 'An empty list is normal before your first action. Start by searching for a paper.'
  },
  backup: {
    title: 'Back up your workspace', path: '/settings',
    steps: [
      ['Save a full copy', 'Choose Export JSON to download papers, notes, rules, and workflows. Keep this file private and check that the download completed.', '[data-export]'],
      ['Check local storage', 'Read Library storage. If you choose to move to IndexedDB, close other editing tabs and make a backup first.', '.restore-panel'],
      ['Share less when troubleshooting', 'Use Export diagnostics for a report without titles, queries, or notes. It cannot restore a workspace.', '[data-diagnostics]']
    ],
    tip: 'Use the same browser profile to reopen your library. Clearing site data can remove local records.'
  },
  restore: {
    title: 'Restore a backup', path: '/settings',
    steps: [
      ['Back up first', 'Export the current workspace before replacing it. Leave only one editing tab open.', '[data-export]'],
      ['Check the file', 'Select a trusted KATA workspace JSON file up to 10 MiB. Compare the file name and reported counts with the backup you intended to load.', '[data-workspace-import]'],
      ['Confirm or cancel', 'Restore this backup replaces your current data, including notes. Choose Cancel to keep your current library. Review paused rules and browser permissions after restoring.', '.restore-panel:last-of-type']
    ],
    tip: 'A workflow JSON file is different from a workspace backup. Use Import a workflow in Teach for that file.'
  },
  reset: {
    title: 'Clear data safely', path: '/settings',
    steps: [
      ['Save your library', 'Download Export JSON and confirm you have the file before clearing anything.', '[data-export]'],
      ['Choose what to clear', 'Clear activity removes activity messages and keeps execution receipts. Reset KATA can delete the entire workspace and its recovery generations.', '.settings-grid'],
      ['Review the confirmation', 'Proceed only if you intend to delete the saved data. Choose Keep workspace to cancel a reset.', '[data-reset]']
    ],
    tip: 'Reset is not a connection fix. For server errors use Recheck instead.'
  },
  recovery: {
    title: 'Recover your library', path: '/settings',
    steps: [
      ['Preserve your work', 'If the warning offers an export, save that file first. Keep the current tab open while you check other editing tabs.'],
      ['Allow storage', 'Use the original browser profile. Allow site storage for KATA, close older editing tabs after saving, and retry.'],
      ['Restore only when necessary', 'If you have a trusted workspace backup, open Settings and review its contents before confirming a restore. Avoid resetting a library you cannot open.']
    ],
    tip: 'A recovery file may contain unreadable records. Keep it separate from your last working JSON backup.'
  },
  missing: {
    title: 'Return to KATA', path: '/',
    steps: [
      ['Check the address', 'This page is unavailable. Use Go to dashboard to reopen your workspace.', '[data-go="/dashboard"]'],
      ['Return to work', 'Choose Research to reopen the library, or Teach to continue a routine.', '.goal-grid', '/dashboard']
    ],
    tip: 'Replace an outdated bookmark with the address of the working page.'
  }
};
