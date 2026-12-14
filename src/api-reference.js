const sensitiveKey = /(?:authorization|auth[_-]?token|access[_-]?token|refresh[_-]?token|id[_-]?token|bearer|token|api[_ -]?key|client[_-]?secret|password|passwd|secret|credential|cookie|session(?:[_-]?id)?|private[_-]?key|signing[_-]?key)/i;

function maskSensitiveText(value) {
  return String(value)
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/ig, '$1••••••••')
    .replace(/([?&](?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|api[_-]?key|secret)=)[^&#\s]+/ig, '$1••••••••')
    .replace(/\b(?:sk|rk)-[A-Za-z0-9_-]{20,}\b/g, '••••••••')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '••••••••')
    .replace(/\b((?:authorization|auth[_-]?token|access[_-]?token|refresh[_-]?token|id[_-]?token|bearer|token|api[_ -]?key|client[_-]?secret|password|passwd|secret|credential|cookie|session(?:[_-]?id)?|private[_-]?key|signing[_-]?key)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}&]+)/ig, '$1••••••••');
}

export function maskSensitiveOutput(value, reveal = false) {
  const source = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  if (reveal || !source) return source;
  try {
    const redact = (item, key = '') => {
      if (sensitiveKey.test(key) && item != null && item !== '') return '••••••••';
      if (Array.isArray(item)) return item.map(value => redact(value));
      if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([name, value]) => [name, redact(value, name)]));
      if (typeof item === 'string') return maskSensitiveText(item);
      return item;
    };
    return JSON.stringify(redact(JSON.parse(source)), null, 2);
  } catch {
    return maskSensitiveText(source);
  }
}

function resolveSchema(spec, schema, depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 8) return schema ?? {};
  if (typeof schema.$ref !== 'string' || !schema.$ref.startsWith('#/')) return schema;
  let current = spec;
  for (const key of schema.$ref.slice(2).split('/').map(value => value.replaceAll('~1', '/').replaceAll('~0', '~'))) {
    if (!current || typeof current !== 'object' || !Object.hasOwn(current, key)) return schema;
    current = current[key];
  }
  return current && typeof current === 'object'
    ? {...current, ...Object.fromEntries(Object.entries(schema).filter(([key]) => key !== '$ref'))}
    : schema;
}

function typeName(spec, schema) {
  const value = resolveSchema(spec, schema);
  if (value.type === 'array') return 'array of ' + typeName(spec, value.items);
  if (value.type) return value.type;
  if (value.enum) return 'choice';
  if (value.oneOf) return 'one of';
  return 'value';
}

function fieldNotes(spec, schema) {
  const resolved = resolveSchema(spec, schema);
  return [
    resolved.description,
    resolved.enum?.length ? 'Allowed values: ' + resolved.enum.join(', ') : '',
    resolved.default !== undefined ? 'Default: ' + JSON.stringify(resolved.default) : '',
    resolved.minimum !== undefined ? 'Minimum: ' + resolved.minimum : '',
    resolved.maximum !== undefined ? 'Maximum: ' + resolved.maximum : '',
    resolved.maxLength !== undefined ? 'Maximum length: ' + resolved.maxLength : ''
  ].filter(Boolean);
}

function inputList(spec, entries, requiredNames, esc) {
  if (!entries.length) return '<p class="api-body-note">No named inputs.</p>';
  return '<ul class="api-input-list">' + entries.map(([name, raw]) => {
    const schema = resolveSchema(spec, raw);
    const notes = fieldNotes(spec, schema);
    return '<li><div><code>' + esc(name) + '</code><span>' +
      (requiredNames.includes(name) ? '<b>Required</b>' : 'Optional') + ' · ' + esc(typeName(spec, schema)) +
      '</span></div>' + (notes.length ? '<p>' + esc(notes.join(' · ')) + '</p>' : '') + '</li>';
  }).join('') + '</ul>';
}

function shellQuote(value) {
  return "'" + String(value).replaceAll("'", "'\\''") + "'";
}

function sampleFor(spec, path, method, operation, id, origin) {
  const url = origin + path;
  if (path === '/api/mcp' && method === 'post') {
    const schema = resolveSchema(spec, operation.requestBody?.content?.['application/json']?.schema);
    const meta = schema?.properties?.params?.properties?._meta?.properties ?? {};
    const version = meta['io.modelcontextprotocol/protocolVersion']?.const ?? '';
    const body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {_meta: {
        'io.modelcontextprotocol/protocolVersion': version,
        'io.modelcontextprotocol/clientCapabilities': {},
        'io.modelcontextprotocol/clientInfo': {name: 'kata-reference-client', version: '1.0'}
      }}
    };
    const bodyText = JSON.stringify(body);
    const command = 'curl -sS -X POST ' + shellQuote(url) +
      " -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream'" +
      ' -H ' + shellQuote('MCP-Protocol-Version: ' + version) +
      " -H 'Mcp-Method: tools/list' --data " + shellQuote(bodyText);
    return {id, command, token:true, version, url, bodyText};
  }
  if (method === 'get') {
    const query = (operation.parameters ?? [])
      .filter(parameter => parameter.in === 'query' && (parameter.required || parameter.schema?.default !== undefined))
      .map(parameter => [parameter.name, parameter.schema?.default ?? (parameter.name === 'query' ? 'climate adaptation' : '')])
      .filter(([, value]) => value !== '')
      .map(([name, value]) => ' --data-urlencode ' + shellQuote(name + '=' + value)).join('');
    return {id, token:false, command:'curl -sS --get ' + shellQuote(url) + query};
  }
  const media = Object.keys(operation.requestBody?.content ?? {})[0] || 'application/json';
  return {
    id,
    token:false,
    command:'curl -sS -X ' + method.toUpperCase() + ' ' + shellQuote(url) +
      ' -H ' + shellQuote('Content-Type: ' + media) +
      " -H 'Accept: application/json' --data-binary @request.json"
  };
}

function parameterMarkup(spec, params, esc) {
  const rows = params.map(parameter => {
    const schema = resolveSchema(spec, parameter.schema);
    const notes = fieldNotes(spec, schema);
    return '<li><div><code>' + esc(parameter.name) + '</code><span>' + esc(parameter.in || 'parameter') + ' · ' +
      (parameter.required ? '<b>Required</b>' : 'Optional') + ' · ' + esc(typeName(spec, schema)) +
      '</span></div>' + (notes.length ? '<p>' + esc(notes.join(' · ')) + '</p>' : '') + '</li>';
  }).join('');
  return rows ? '<ul class="api-input-list">' + rows + '</ul>' : '<p class="api-body-note">No parameters.</p>';
}

function searchTryout(spec, parameters, esc) {
  const fields = parameters.filter(parameter => parameter.in === 'query').map(parameter => {
    const schema = resolveSchema(spec, parameter.schema);
    const id = 'api-search-' + parameter.name.replace(/[^a-z0-9_-]/gi, '-');
    const hint = parameter.name === 'workType' ? 'Optional. OpenAlex only. Hold Ctrl or Command to choose multiple.' :
      parameter.name === 'fromYear' || parameter.name === 'toYear' ? 'Optional. Provide both years with OpenAlex.' :
      parameter.required ? 'Required.' : 'Optional.';
    let control;
    if (schema.enum?.length) {
      control = '<select id="' + id + '" name="' + esc(parameter.name) + '"' +
        (parameter.required ? ' required' : '') + ' aria-describedby="' + id + '-hint">' +
        (parameter.required ? '' : '<option value="">Use server default</option>') +
        schema.enum.map(value => '<option value="' + esc(value) + '"' +
          (value === schema.default ? ' selected' : '') + '>' + esc(value) + '</option>').join('') +
        '</select>';
    } else if (schema.type === 'array' && schema.items?.enum?.length) {
      control = '<select id="' + id + '" name="' + esc(parameter.name) + '" multiple size="4" aria-describedby="' + id + '-hint">' +
        schema.items.enum.map(value => '<option value="' + esc(value) + '">' + esc(value) + '</option>').join('') + '</select>';
    } else if (schema.type === 'integer' || schema.type === 'number') {
      control = '<input id="' + id + '" name="' + esc(parameter.name) + '" type="number" step="1"' +
        (schema.minimum !== undefined ? ' min="' + schema.minimum + '"' : '') +
        (schema.maximum !== undefined ? ' max="' + schema.maximum + '"' : '') +
        (schema.default !== undefined ? ' value="' + schema.default + '"' : '') +
        (parameter.required ? ' required' : '') + ' aria-describedby="' + id + '-hint">';
    } else {
      control = '<input id="' + id + '" name="' + esc(parameter.name) + '" type="search" maxlength="' +
        (schema.maxLength ?? 240) + '" autocomplete="off"' + (parameter.required ? ' required' : '') +
        ' aria-describedby="' + id + '-hint">';
    }
    return '<div class="api-field"><label for="' + id + '">' + esc(parameter.name) +
      (parameter.required ? ' <b>Required</b>' : '') + '</label>' + control +
      '<small id="' + id + '-hint">' + esc(hint) + '</small></div>';
  }).join('');
  return '<details class="api-try"><summary>Try this read-only search</summary>' +
    '<p class="api-body-note">Sends a real query to your selected scholarly source. It does not save papers to your workspace.</p>' +
    '<button type="button" class="guide-pill guide-small" data-guide="developers" aria-controls="kata-instructions" aria-expanded="false" aria-label="Instructions for search inputs">Instructions</button>' +
    '<form class="api-search-form" data-form="api-search"><fieldset><legend>Query parameters</legend>' +
    '<div class="api-input-grid">' + fields + '</div></fieldset>' +
    '<button type="submit" class="primary">Send GET request</button>' +
    '<p class="api-search-status" data-api-search-status role="status" aria-live="polite"></p></form>' +
    '<details class="api-search-response" data-api-search-response hidden><summary>JSON response · sensitive values masked</summary>' +
    '<div class="api-response-actions"><button type="button" data-copy-api="api-search-json">Copy masked response</button>' +
    '<button type="button" data-toggle-api-search-secrets aria-pressed="false">Reveal sensitive values</button></div>' +
    '<p data-api-search-copy-status role="status" aria-live="polite"></p><pre><code id="api-search-json"></code></pre></details></details>';
}

function operationMarkup(spec, path, method, operation, esc, origin) {
  const id = path.slice(5).replace(/[^a-z0-9]+/gi, '-') || 'root';
  const title = operation.summary || operation.operationId || 'API operation';
  const params = operation.parameters ?? [];
  const body = resolveSchema(spec, operation.requestBody?.content?.['application/json']?.schema);
  const bodyFields = body?.properties
    ? inputList(spec, Object.entries(body.properties), body.required ?? [], esc)
    : operation.requestBody
      ? '<p class="api-body-note">' + esc(body?.description || 'JSON request body. Review the schema before sending.') + '</p>'
      : '';
  const auth = path === '/api/mcp' && operation.responses?.['401']
    ? '<section class="api-subsection"><h4>Authentication</h4><p>' + esc(operation.responses['401'].description) +
      '. Enter a token only for a server you configured. The token starts masked.</p></section>'
    : '';
  const search = path === '/api/search' && method === 'get' ? searchTryout(spec, params, esc) : '';
  const responses = Object.entries(operation.responses ?? {}).map(([code, response]) =>
    '<li><b>' + esc(code) + '</b><span>' + esc(response.description || 'Response') + '</span></li>').join('');
  const example = sampleFor(spec, path, method, operation, id, origin);
  const tokenEditor = example.token
    ? '<div class="api-token"><details><summary>Optional bearer token for a protected MCP server</summary>' +
      '<p>Only enter a token you configured for this server. It stays in this tab, is not saved, and is never sent to KATA by this page.</p>' +
      '<label for="api-mcp-token">Bearer token</label><div class="api-token-input">' +
      '<input id="api-mcp-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="4096" aria-describedby="api-mcp-token-help">' +
      '<button type="button" data-toggle-mcp-token aria-pressed="false">Show input</button></div>' +
      '<small id="api-mcp-token-help">The field starts masked. Leave it empty when this server does not require authentication.</small>' +
      '<label class="api-token-reveal"><input type="checkbox" id="api-mcp-reveal-example"> Show token in the code example</label></details></div>'
    : '';
  const exampleCode = example.token
    ? '<pre><code id="' + example.id + '" data-mcp-example data-url="' + esc(example.url) +
      '" data-version="' + esc(example.version) + '" data-body="' + esc(example.bodyText) + '">' + esc(example.command) + '</code></pre>'
    : '<pre><code id="' + example.id + '">' + esc(example.command) + '</code></pre>';
  return '<details class="api-operation" id="api-op-' + id + '-' + method + '">' +
    '<summary><span class="api-method api-' + method + '">' + esc(method.toUpperCase()) + '</span>' +
    '<code>' + esc(path) + '</code><span class="api-operation-summary">' + esc(title) +
    '</span><span class="api-chevron" aria-hidden="true">+</span></summary><div class="api-operation-body">' +
    (operation.description ? '<p class="api-body-note">' + esc(operation.description) + '</p>' : '') +
    '<div class="api-contract-grid">' +
    (params.length ? '<section class="api-subsection"><h4>Parameters</h4>' + parameterMarkup(spec, params, esc) + '</section>' : '') +
    (operation.requestBody ? '<section class="api-subsection"><h4>JSON request body</h4>' + bodyFields + '</section>' : '') +
    auth + '<section class="api-subsection"><h4>Responses</h4>' +
    (responses ? '<ul class="api-status-list">' + responses + '</ul>' : '<p class="api-body-note">Response details are not listed.</p>') +
    '</section></div><details class="api-example"><summary>Request example</summary>' + tokenEditor +
    '<div class="api-example-toolbar"><span>cURL · Bash</span><button type="button" data-copy-api="' + example.id + '">Copy request</button></div>' +
    exampleCode + '<p class="api-example-status" role="status" aria-live="polite"></p>' +
    (example.token ? '<p class="api-body-note">The example is copyable without a token. Enter one only if your server requires it. Copy is disabled while a token is masked.</p>' : '') +
    '</details>' + search + '</div></details>';
}

export function renderApiReference(spec, esc, origin = location.origin) {
  if (!spec?.paths || !spec?.info) {
    return '<section id="api-reference" class="section api-reference"><h2>API reference unavailable</h2><p>The OpenAPI response is missing its paths or information.</p></section>';
  }
  const methods = ['get', 'post', 'put', 'patch', 'delete'];
  const operations = [];
  for (const [path, available] of Object.entries(spec.paths)) {
    for (const method of methods) {
      if (available?.[method]) operations.push(operationMarkup(spec, path, method, available[method], esc, origin));
    }
  }
  return '<section id="api-reference" class="section api-reference" aria-labelledby="api-reference-heading">' +
    '<div class="api-reference-head"><div><p class="eyebrow">HTTP · OpenAPI ' + esc(spec.openapi || '') +
    '</p><h2 id="api-reference-heading">API reference</h2><p>Browse endpoints, request inputs, authentication, and response codes.</p></div>' +
    '<a class="api-download" href="/api/openapi" download="kata-openapi-' + esc(spec.openapi || '3.1') + '.json">Download OpenAPI JSON</a></div>' +
    '<p class="api-auth-summary">The machine-readable OpenAPI endpoint stays available to clients. This guide presents the same contract in the page. Only MCP can require a bearer token, when the server owner configures one.</p>' +
    '<div class="api-operations" aria-label="KATA API endpoints">' + operations.join('') + '</div></section>';
}

export function refreshMcpExample(root) {
  const code = root.querySelector('[data-mcp-example]');
  const input = root.querySelector('#api-mcp-token');
  const reveal = root.querySelector('#api-mcp-reveal-example');
  if (!code) return;
  let body;
  try { body = JSON.parse(code.dataset.body); } catch { return; }
  const token = input?.value.trim() || '';
  const validToken = !/[\r\n\0]/.test(token);
  const lines = [
    'curl -sS -X ' + shellQuote(code.dataset.url),
    "  -H 'Content-Type: application/json'",
    "  -H 'Accept: application/json, text/event-stream'",
    '  -H ' + shellQuote('MCP-Protocol-Version: ' + code.dataset.version),
    "  -H 'Mcp-Method: tools/list'"
  ];
  if (token && validToken) lines.push('  -H ' + shellQuote('Authorization: Bearer ' + (reveal?.checked ? token : '••••••••')));
  lines.push('  --data ' + shellQuote(JSON.stringify(body)));
  code.textContent = lines.join(' \\\n');
  const copy = root.querySelector('[data-copy-api="' + CSS.escape(code.id) + '"]');
  if (copy) copy.disabled = Boolean(token && (!reveal?.checked || !validToken));
}
