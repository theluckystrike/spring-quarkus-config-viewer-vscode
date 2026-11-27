'use strict';
// Offline static parser for Spring Boot & Quarkus application.yml, application.properties, application-*.yml and bootstrap.yml.
// Zero network, zero subprocesses, plain JavaScript.

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function unquote(s) {
  const t = String(s == null ? '' : s).trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

function stripInlineComment(v) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < v.length; i += 1) {
    const ch = v[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(v[i - 1]))) {
      return v.slice(0, i).trim();
    }
  }
  return v.trim();
}

function detectFormat(fileName) {
  const b = String(fileName || '').toLowerCase();
  if (b.endsWith('.properties')) return b.startsWith('bootstrap') ? 'Bootstrap Properties' : 'Spring/Quarkus Properties';
  if (b.startsWith('bootstrap')) return 'Bootstrap YAML';
  return 'Spring/Quarkus YAML';
}

function profileFromFileName(fileName) {
  const m = String(fileName || '').match(/^application-([^.]+)\.(ya?ml|properties)$/i);
  return m ? m[1] : 'default';
}

function isSecretKey(key) {
  return /(^|\.)(password|passwd|secret|jwt[-_.]?secret|api[-_.]?key|client[-_.]?secret|private[-_.]?key|signing[-_.]?key|encryption[-_.]?key|token|access[-_.]?key)$/i.test(String(key || ''));
}

function isPlaceholderVal(val) {
  const s = String(val || '').trim();
  if (!s) return true;
  if (/^\$\{.+\}$/.test(s) || /^ENC\(.+\)$/i.test(s) || /^vault:/i.test(s)) return true;
  if (/^(changeme|replace[_-]?me|example|dummy|your[_-]|<.*>)$/i.test(s)) return true;
  return false;
}

function parseYamlDocs(text, baseProfile) {
  const lines = text.split(/\r?\n/);
  const entries = [];
  let docIndex = 0;
  let docEntries = [];
  const stack = [];

  function flushDoc() {
    if (!docEntries.length) return;
    let docProfile = baseProfile;
    for (const e of docEntries) {
      if (e.key === 'spring.config.activate.on-profile' || e.key === 'spring.profiles') {
        docProfile = e.value || docProfile;
      }
    }
    for (const e of docEntries) {
      let profile = docProfile;
      let cleanKey = e.key;
      const qm = cleanKey.match(/^%([a-zA-Z0-9_-]+)\.(.+)$/);
      if (qm) {
        profile = qm[1];
        cleanKey = qm[2];
      }
      entries.push({ ...e, profile, key: cleanKey, docIndex });
    }
    docEntries = [];
  }

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^---\s*$/.test(trimmed)) {
      flushDoc();
      docIndex += 1;
      stack.length = 0;
      continue;
    }
    if (/^\.\.\.\s*$/.test(trimmed)) {
      flushDoc();
      stack.length = 0;
      continue;
    }
    const indent = raw.search(/\S/);
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();

    if (trimmed.startsWith('- ')) {
      const val = unquote(stripInlineComment(trimmed.slice(2)));
      const parentKey = stack.map((s) => s.key).join('.');
      if (parentKey) {
        const prev = docEntries.find((e) => e.key === parentKey && e.isList);
        if (prev) {
          prev.value = prev.value ? `${prev.value}, ${val}` : val;
          prev.raw += `\n${raw}`;
        } else {
          docEntries.push({ line: i + 1, key: parentKey, value: val, raw, isList: true });
        }
      }
      continue;
    }

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const rawKey = unquote(trimmed.slice(0, colonIdx).trim());
    const rawVal = stripInlineComment(trimmed.slice(colonIdx + 1));

    if (!rawVal) {
      stack.push({ indent, key: rawKey });
    } else {
      const fullKey = stack.length ? `${stack.map((s) => s.key).join('.')}.${rawKey}` : rawKey;
      docEntries.push({ line: i + 1, key: fullKey, value: unquote(rawVal), raw, isList: false });
    }
  }
  flushDoc();
  return entries;
}

function parseProperties(text, baseProfile) {
  const lines = text.split(/\r?\n/);
  const entries = [];
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
    const m = trimmed.match(/^([^=:\s]+)\s*[=:]\s*(.*)$/);
    if (!m) continue;
    let key = m[1].trim();
    const value = unquote(m[2].trim());
    let profile = baseProfile;
    const qm = key.match(/^%([a-zA-Z0-9_-]+)\.(.+)$/);
    if (qm) {
      profile = qm[1];
      key = qm[2];
    }
    entries.push({ line: i + 1, profile, key, value, raw, docIndex: 0 });
  }
  return entries;
}

function classifyKey(key) {
  const k = key.toLowerCase();
  if (k.includes('datasource') || k.includes('hikari') || k.includes('jpa') || k.includes('hibernate') || k.includes('db-kind') || k.includes('jdbc')) return 'datasource';
  if (k.startsWith('management.') || k.includes('actuator') || k.includes('security') || k.includes('h2.console') || k.includes('ssl') || k.includes('cors') || k.includes('swagger') || isSecretKey(k)) return 'security';
  if (k.includes('profile')) return 'profile';
  return 'setting';
}

function parseSpringConfig(rawBuf, fileName = 'application.yml') {
  const text = Buffer.isBuffer(rawBuf) ? rawBuf.toString('utf8') : String(rawBuf || '');
  const totalLines = text.split(/\r?\n/).length;
  const format = detectFormat(fileName);
  const baseProfile = profileFromFileName(fileName);
  const isProps = format.endsWith('Properties');
  const rawEntries = isProps ? parseProperties(text, baseProfile) : parseYamlDocs(text, baseProfile);

  const rows = [];
  const profileItems = [];
  const datasourceItems = [];
  const securityItems = [];
  const findings = [];
  let rowIdx = 0;

  function addFinding(severity, rule, target, line, message) {
    const f = { severity, rule, target, line, message };
    findings.push(f);
    return f;
  }

  // Track base values per key to compute profile override diffs
  const baseValues = new Map();
  for (const e of rawEntries) {
    if (e.profile === 'default' && !baseValues.has(e.key)) {
      baseValues.set(e.key, e.value);
    }
  }

  let hasHikariMax = false;
  let hasDatasourceUrl = false;

  for (const e of rawEntries) {
    const k = e.key;
    const kl = k.toLowerCase();
    const v = e.value;
    const vl = v.toLowerCase();
    const kind = classifyKey(k);
    const rf = [];

    if (kl.includes('datasource') && (kl.endsWith('.url') || kl.endsWith('.jdbc.url'))) hasDatasourceUrl = true;
    if (kl.includes('maximum-pool-size') || kl.includes('max-size')) hasHikariMax = true;

    // Secret check
    const secretHit = isSecretKey(k) && !isPlaceholderVal(v);
    if (secretHit) {
      rf.push(addFinding('error', 'hardcoded-secret', k, e.line, `Property "${k}" in profile "${e.profile}" has a hardcoded literal secret instead of an environment variable placeholder.`));
    }

    // Actuator wildcard / sensitive endpoints
    if (kl === 'management.endpoints.web.exposure.include') {
      if (vl === '*' || /\b(env|heapdump|shutdown|threaddump|beans)\b/.test(vl)) {
        rf.push(addFinding('error', 'actuator-sensitive-exposure', k, e.line, `Actuator exposes sensitive endpoints (${v}) over HTTP.`));
      }
    }
    if (kl === 'management.endpoint.health.show-details' && vl === 'always') {
      rf.push(addFinding('warning', 'actuator-health-details-always', k, e.line, 'Actuator health endpoint shows full details to unauthenticated callers (always).'));
    }

    // H2 Console
    if (kl === 'spring.h2.console.enabled' && vl === 'true') {
      rf.push(addFinding('error', 'h2-console-enabled', k, e.line, 'Embedded H2 web console is enabled; disable it outside local development.'));
    }

    // JPA / Hibernate ddl-auto & show-sql
    if ((kl === 'spring.jpa.hibernate.ddl-auto' || kl === 'quarkus.hibernate-orm.database.generation') && /^(create|create-drop|update|drop-and-create)$/.test(vl)) {
      rf.push(addFinding('warning', 'unsafe-ddl-auto', k, e.line, `Schema auto-generation "${v}" can alter or drop production tables.`));
    }
    if ((kl === 'spring.jpa.show-sql' || kl === 'quarkus.hibernate-orm.log.sql') && vl === 'true') {
      rf.push(addFinding('warning', 'sql-logging-enabled', k, e.line, 'SQL logging is enabled; disable in production to avoid leaking query parameters.'));
    }

    // JDBC TLS disabled
    if (/useSSL=false|sslmode=disable/i.test(v)) {
      rf.push(addFinding('error', 'jdbc-tls-disabled', k, e.line, `JDBC URL disables TLS encryption (${v}).`));
    }

    // HikariCP / Agroal excessive pool size
    if ((kl.includes('maximum-pool-size') || kl.includes('max-size')) && Number(v) > 100) {
      rf.push(addFinding('warning', 'excessive-pool-size', k, e.line, `Connection pool max size (${v}) exceeds 100 and may exhaust database connections.`));
    }

    // Quarkus Swagger / CORS wildcard
    if (kl === 'quarkus.swagger-ui.always-include' && vl === 'true') {
      rf.push(addFinding('warning', 'quarkus-swagger-prod', k, e.line, 'Quarkus Swagger UI is configured to always-include in production builds.'));
    }
    if ((kl === 'quarkus.http.cors.origins' || kl.endsWith('.allowed-origins')) && v === '*') {
      rf.push(addFinding('warning', 'cors-wildcard-origin', k, e.line, 'Wildcard CORS origin "*" permits requests from any domain.'));
    }

    const displayVal = secretHit ? '[REDACTED SECRET]' : v;
    const status = rf.some((x) => x.severity === 'error') ? 'error' : rf.length ? 'warning' : 'ok';

    // Profile override tracking
    if (e.profile !== 'default') {
      const baseVal = baseValues.has(k) ? (isSecretKey(k) ? '[REDACTED]' : baseValues.get(k)) : '(none)';
      profileItems.push({
        line: e.line,
        profile: e.profile,
        property: k,
        baseValue: baseVal,
        overrideValue: displayVal,
        status,
        detail: baseValues.has(k) ? `Overrides default value (${baseVal})` : `Profile-only property for ${e.profile}`,
      });
    } else if (kl === 'spring.profiles.active') {
      profileItems.push({
        line: e.line,
        profile: 'default',
        property: k,
        baseValue: v,
        overrideValue: v,
        status: 'ok',
        detail: `Active profile(s): ${v}`,
      });
    }

    if (kind === 'datasource') {
      datasourceItems.push({
        line: e.line,
        profile: e.profile,
        property: k,
        value: displayVal,
        status,
        detail: rf.length ? rf[0].message : 'Datasource / pool / ORM setting',
      });
    }

    if (kind === 'security' || rf.length > 0) {
      securityItems.push({
        line: e.line,
        check: rf.length ? rf[0].rule : k,
        target: `[${e.profile}] ${k}`,
        status,
        detail: rf.length ? rf[0].message : `${k}=${displayVal}`,
      });
    }

    rowIdx += 1;
    const errorCount = rf.filter((x) => x.severity === 'error').length;
    const warningCount = rf.filter((x) => x.severity === 'warning').length;
    rows.push({
      index: rowIdx,
      line: e.line,
      name: k,
      scope: e.profile,
      kind,
      badge: kind === 'datasource' ? 'pool/db' : kind === 'security' ? 'sec/act' : kind === 'profile' ? 'profile' : 'prop',
      value: displayVal,
      security: status,
      risk: errorCount > 0 ? 'high' : warningCount > 0 ? 'medium' : 'low',
      errorCount,
      warningCount,
      raw: secretHit ? `${k}: [REDACTED]` : e.raw,
      attrs: { profile: e.profile, property: k, value: displayVal },
      findings: rf,
    });
  }

  if (hasDatasourceUrl && !hasHikariMax) {
    const f = addFinding('warning', 'missing-pool-limit', 'spring.datasource.hikari.maximum-pool-size', 1, 'Datasource URL is configured without an explicit HikariCP/Agroal max pool size.');
    securityItems.push({ line: 1, check: 'missing-pool-limit', target: 'datasource.pool', status: 'warning', detail: f.message });
  }

  const findingErrors = findings.filter((f) => f.severity === 'error').length;
  const findingWarnings = findings.filter((f) => f.severity === 'warning').length;

  return {
    meta: { format, fileName },
    totalLines,
    rows,
    profileItems,
    datasourceItems,
    securityItems,
    findings,
    stats: {
      rowCount: rows.length,
      profileCount: profileItems.length,
      datasourceCount: datasourceItems.length,
      securityCount: securityItems.length,
      findingErrors,
      findingWarnings,
    },
  };
}

function buildAuditMarkdown(entries) {
  const out = ['# Spring & Quarkus Security Audit', ''];
  let totalErrors = 0;
  let totalWarnings = 0;
  for (const e of entries) {
    totalErrors += e.parsed.stats.findingErrors;
    totalWarnings += e.parsed.stats.findingWarnings;
  }
  out.push(`- Files audited: **${entries.length}**`);
  out.push(`- Static errors: **${totalErrors}**`);
  out.push(`- Static warnings: **${totalWarnings}**`, '');

  for (const e of entries) {
    const p = e.parsed;
    out.push(`## ${e.fileName} (${p.meta.format})`, '');
    out.push(`Properties: ${p.stats.rowCount} | Profile Overrides: ${p.stats.profileCount} | Datasource/Pool: ${p.stats.datasourceCount} | Errors: ${p.stats.findingErrors} | Warnings: ${p.stats.findingWarnings}`, '');
    if (p.findings.length) {
      out.push('| Line | Severity | Rule | Target | Message |', '| ---: | --- | --- | --- | --- |');
      for (const f of p.findings) {
        out.push(`| ${f.line} | ${f.severity.toUpperCase()} | \`${f.rule}\` | \`${f.target}\` | ${f.message} |`);
      }
      out.push('');
    } else {
      out.push('No static findings reported.', '');
    }
  }
  return out.join('\n');
}

function buildDiffMarkdown(leftName, leftParsed, rightName, rightParsed) {
  const mapOf = (p) => new Map(p.rows.map((r) => [`${r.scope}::${r.name}`, r]));
  const lMap = mapOf(leftParsed);
  const rMap = mapOf(rightParsed);
  const added = [];
  const removed = [];
  const changed = [];

  for (const [k, rv] of rMap.entries()) {
    if (!lMap.has(k)) added.push(rv);
    else if (lMap.get(k).value !== rv.value) changed.push({ left: lMap.get(k), right: rv });
  }
  for (const [k, lv] of lMap.entries()) {
    if (!rMap.has(k)) removed.push(lv);
  }

  const out = [
    `# Spring & Quarkus Config Diff: ${leftName} vs ${rightName}`,
    '',
    `- Added properties: **${added.length}**`,
    `- Removed properties: **${removed.length}**`,
    `- Changed properties: **${changed.length}**`,
    `- Findings: **${leftParsed.findings.length}** -> **${rightParsed.findings.length}**`,
    '',
  ];
  if (changed.length) {
    out.push('## Changed', '', '| Profile | Property | Before | After |', '| --- | --- | --- | --- |');
    for (const c of changed) out.push(`| \`${c.left.scope}\` | \`${c.left.name}\` | \`${c.left.value}\` | \`${c.right.value}\` |`);
    out.push('');
  }
  if (added.length) {
    out.push('## Added', '', '| Profile | Property | Value |', '| --- | --- | --- |');
    for (const a of added) out.push(`| \`${a.scope}\` | \`${a.name}\` | \`${a.value}\` |`);
    out.push('');
  }
  if (removed.length) {
    out.push('## Removed', '', '| Profile | Property | Value |', '| --- | --- | --- |');
    for (const r of removed) out.push(`| \`${r.scope}\` | \`${r.name}\` | \`${r.value}\` |`);
    out.push('');
  }
  return out.join('\n');
}

function buildInventoryCsv(parsed) {
  const header = ['line', 'profile', 'kind', 'property', 'value', 'risk', 'errors', 'warnings'];
  const lines = [header.join(',')];
  for (const r of parsed.rows) {
    lines.push([r.line, r.scope, r.kind, r.name, r.value, r.risk, r.errorCount, r.warningCount].map(csvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function buildInventoryMarkdown(parsed, fileName) {
  const out = [
    `# Spring & Quarkus Inventory: ${fileName}`,
    '',
    `- Format: **${parsed.meta.format}**`,
    `- Properties: **${parsed.stats.rowCount}**`,
    `- Profile Overrides: **${parsed.stats.profileCount}**`,
    `- Errors: **${parsed.stats.findingErrors}**, Warnings: **${parsed.stats.findingWarnings}**`,
    '',
    '| Line | Profile | Type | Property | Value | Risk |',
    '| ---: | --- | --- | --- | --- | --- |',
  ];
  for (const r of parsed.rows) {
    out.push(`| ${r.line} | \`${r.scope}\` | \`${r.badge}\` | \`${r.name}\` | \`${r.value}\` | ${r.risk} |`);
  }
  return `${out.join('\n')}\n`;
}

module.exports = {
  parseSpringConfig,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildInventoryMarkdown,
};
