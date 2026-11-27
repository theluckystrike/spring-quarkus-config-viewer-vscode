# Spring & Quarkus Config View for VS Code

Inspect `application.yml`, `application.properties`, `application-*.yml` and `bootstrap.yml` files in VS Code without running Java, Maven, Gradle, Spring Boot or Quarkus. Enterprise JVM configs often accumulate wildcard Actuator exposure (`management.endpoints.web.exposure.include: "*"`), hardcoded database passwords or JWT secrets, enabled H2 web consoles, `ddl-auto: create-drop`, disabled JDBC TLS (`useSSL=false` or `sslmode=disable`), or overly wide CORS origins. This extension parses YAML and `.properties` files statically in plain JavaScript with zero network or subprocess calls.

![Spring & Quarkus Config View showing profile overrides, HikariCP datasource pool settings and Actuator security findings](images/screenshot.png)

## What it opens

- `application.yml`, `application.yaml`, and `application-*.yml`: single or multi-document (`---`) Spring Boot and Quarkus YAML configs with `spring.config.activate.on-profile` and `%dev`/`%prod` profile prefixes.
- `application.properties` and `application-*.properties`: flat Spring Boot and Quarkus key-value configs, including `%dev.`, `%test.`, and `%prod.` profile overrides.
- `bootstrap.yml`, `bootstrap.yaml`, and `bootstrap.properties`: Spring Cloud bootstrap configs for config server, Vault, and service discovery.
- Any matching file via the Command Palette or Explorer context menu, with nothing to install and zero cloud or JVM calls.

## The free part

- Summary bar: shows format (`Spring/Quarkus YAML`, `Spring/Quarkus Properties`, or `Bootstrap Config`), line count, total properties, profile overrides, datasource/HikariCP settings, Actuator/security checks, and static findings.
- Entries table: lists every flattened property with profile scope, value (with secrets redacted in the display column), category, and finding status.
- Profiles & Overrides view: compares base values against `dev`, `test`, `staging`, and `prod` overrides across multi-document YAML blocks or Quarkus `%profile.` keys.
- Datasource & Pool view: groups JDBC URLs, HikariCP / Agroal pool limits (`maximum-pool-size`, `minimum-idle`, `connection-timeout`), and JPA/Hibernate `ddl-auto` settings.
- Security & Actuator view: flags wildcard Actuator exposure (`*`, `env`, `heapdump`, `shutdown`), `show-details: always`, `h2.console.enabled: true`, hardcoded passwords or JWT secrets, and unencrypted JDBC URLs.

## The Pro tools, with 1 free try

Pro adds the audit, diff and export steps: generate a Markdown security, datasource and Actuator audit for one file or a folder, compare two Spring or Quarkus config files in Markdown, or export Markdown and CSV property inventories locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain text

Multi-document `application.yml` and long `application.properties` files mix base defaults with profile-specific overrides, making it easy to miss an exposed Actuator endpoint or a literal password left behind in a `prod` block. A local inspector puts profile overrides, pool settings and static findings on one screen.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-spring-quarkus-config-viewer/](https://vscode.zovo.one/extensions/zovo-spring-quarkus-config-viewer/), browse all Zovo VS Code extensions at [vscode.zovo.one](https://vscode.zovo.one/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
