'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  parseSpringConfig,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildInventoryMarkdown,
} = require('../src/springview');
const { SpringViewModel } = require('../src/view');
const { editorHtml, csp } = require('../src/html');

describe('Spring & Quarkus config parser', () => {
  it('parses multi-document application.yml with profile overrides and security findings', () => {
    const sample = fs.readFileSync(path.join(__dirname, '..', 'samples', 'application.yml'));
    const parsed = parseSpringConfig(sample, 'application.yml');
    assert.equal(parsed.meta.format, 'Spring/Quarkus YAML');
    assert.ok(parsed.stats.rowCount >= 14);
    assert.ok(parsed.stats.profileCount >= 4);
    assert.ok(parsed.stats.datasourceCount >= 5);
    const rules = parsed.findings.map((f) => f.rule);
    assert.ok(rules.includes('hardcoded-secret'));
    assert.ok(rules.includes('jdbc-tls-disabled'));
    assert.ok(rules.includes('actuator-sensitive-exposure'));
    assert.ok(rules.includes('actuator-health-details-always'));
    assert.ok(rules.includes('h2-console-enabled'));
    assert.ok(rules.includes('unsafe-ddl-auto'));
    assert.ok(rules.includes('sql-logging-enabled'));
  });

  it('parses Quarkus application.properties with %prod overrides and flags CORS/Swagger issues', () => {
    const props = [
      'quarkus.datasource.jdbc.url=jdbc:postgresql://localhost:5432/app',
      'quarkus.http.cors.origins=*',
      'quarkus.swagger-ui.always-include=true',
      '%prod.quarkus.datasource.jdbc.max-size=150',
      '%prod.jwt.secret=hardcodedJwtSecretKey123456',
    ].join('\n');
    const parsed = parseSpringConfig(props, 'application.properties');
    assert.equal(parsed.meta.format, 'Spring/Quarkus Properties');
    assert.ok(parsed.profileItems.some((p) => p.profile === 'prod'));
    const rules = parsed.findings.map((f) => f.rule);
    assert.ok(rules.includes('cors-wildcard-origin'));
    assert.ok(rules.includes('quarkus-swagger-prod'));
    assert.ok(rules.includes('excessive-pool-size'));
    assert.ok(rules.includes('hardcoded-secret'));
  });

  it('supports view model filtering, audit, diff and CSV/Markdown exports', () => {
    const sample = fs.readFileSync(path.join(__dirname, '..', 'samples', 'application.yml'));
    const parsed = parseSpringConfig(sample, 'application.yml');
    const vm = new SpringViewModel(parsed, 'application.yml', sample.length);
    assert.equal(vm.totalCount(), parsed.rows.length);
    assert.ok(vm.setFilter({ kind: 'findings' }) >= 5);
    assert.ok(vm.detail(1));

    const audit = buildAuditMarkdown([{ fileName: 'application.yml', parsed }]);
    assert.ok(audit.includes('# Spring & Quarkus Security Audit'));
    const propsSample = fs.readFileSync(path.join(__dirname, '..', 'samples', 'application.properties'));
    const parsedProps = parseSpringConfig(propsSample, 'application.properties');
    const diff = buildDiffMarkdown('application.yml', parsed, 'application.properties', parsedProps);
    assert.ok(diff.includes('# Spring & Quarkus Config Diff'));
    assert.ok(buildInventoryCsv(parsed).includes('line,profile,kind,property,value,risk,errors,warnings'));
    assert.ok(buildInventoryMarkdown(parsed, 'application.yml').includes('# Spring & Quarkus Inventory'));

    const html = editorHtml({ cspSource: 'vscode-webview:', script: 'a.js', styleUri: 'a.css', title: 'application.yml' });
    assert.ok(html.includes('Content-Security-Policy'));
    assert.ok(csp('vscode-webview:', 'n1').includes("default-src 'none'"));
  });
});
