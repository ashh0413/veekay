# Local AI collaboration audit

**29 November 2026 · Windows 11 · Vee Kay Enterprises**

Codex launched Claude Code from the Veekay folder and captured stdout and exit status. Two independent Claude subprocesses launched successfully. **Live Claude delegation is blocked at provider verification.** Normal authentication reports OAuth, but Claude's user settings route requests to a custom non-Anthropic endpoint. Isolated invocation reports API-key authentication. Neither route established that inference would use an included subscription allowance.

The reverse path has working building blocks. Codex CLI launches under the same Windows account, reports ChatGPT login with API-key variables omitted, and its App Server answered a local JSON-RPC handshake. A Claude model did not launch it. The simplest design is Codex as lead, native CLI workers for bounded tasks, and Git for shared state.

## Environment and project matrix

| Capability | Status | Actual check | Result and relevant error | Required action and recommended use |
| --- | --- | --- | --- | --- |
| Windows and resources | VERIFIED WORKING | CIM queries for OS, computer, processor and graphics, plus `Get-PSDrive` and free memory sample | Windows 11 Home Single Language, build 26300. ASUS Zephyrus G14 GA403UV, Ryzen 9 8945HS, 8 cores and 16 logical processors, RTX 4060 Laptop and Radeon 780M. 15.3 GiB usable RAM, about 3.3 GiB free at the later sample. C: 70.9 GiB and D: 387.7 GiB free at discovery. | Start with one Claude worker. Add a second only for independent work and when memory permits. |
| Shell and permissions | VERIFIED WORKING | `Get-Location`, `$PSVersionTable`, Windows principal role check, `Get-ExecutionPolicy -List` | PowerShell Core 7.6.9 on Win32NT. Standard non-elevated user. LocalMachine policy `RemoteSigned`. The current shell could start both binaries and read the repo. | Use Windows-native commands and per-run restrictions. |
| Git, Node, npm, Python and CLIs | VERIFIED WORKING | `Get-Command -All`, `where.exe`, version queries and PATH classification | Git 2.53.0.windows.2, Node 24.12.0, npm 11.6.2, Python 3.11.9, Codex CLI 0.171.0-alpha.13.2, Claude Code 2.1.332. Lower-precedence Codex-bundled Git and Node were also found. | Resolve executable paths at launch. Use `npm.cmd` from non-interactive PowerShell when npm is needed. |
| WSL | VERIFIED WORKING | `wsl.exe --status` and `wsl.exe --list --verbose` | Default Ubuntu on WSL 2 was stopped. BifrostUbuntu and docker-desktop were running on WSL 2. | Keep the initial workflow Windows-native. |
| Codex reads Veekay and its Git state | VERIFIED WORKING | `git status --short --branch`, `git diff --stat`, `git worktree list --porcelain`, `git ls-remote --exit-code origin refs/heads/main`, source reads | One worktree. Local and GitHub `main` both at `dae79ee`. Eight tracked files have uncommitted edits. Untracked work includes responsive image assets, device CSS, a generated manifest and the image build script, plus earlier local artifacts. | Preserve the active tree. A worktree at HEAD omits those pending edits. Give reviewers an approved baseline or an explicitly supplied diff. |
| Claude process starts in Veekay | VERIFIED WORKING | `subprocess.run([claude, "--version"], cwd=repo)` | Exit 0, stdout `2.1.332 (Claude Code)`, empty stderr. Windows accepted the requested working directory. | Use the child process working directory. Reserve `--add-dir` for further authorized paths. |
| Claude model reads Veekay | BLOCKED | Working-directory test above. Planned `Read` check held at provider preflight. | No model output or model exit status. File-tool access inside a Claude session remains unverified. | After provider approval, allow only `Read` and ask for the title of root `index.html`. |
| Project stack, guidance and tracking | VERIFIED WORKING | Read `docs/README.md`, listed docs, checked repository and ancestor paths for guidance and task files, and evaluated catalogue data with Node | Six static HTML pages, shared CSS and vanilla JS. Current catalogue has 26 core plus 93 marketplace entries in seven filter categories. No root package manifest or build requirement. Older docs describe a 29-item catalogue and 3D showroom. No repository or ancestor `AGENTS.md` or `CLAUDE.md` was found. Parent `.claude/launch.json` has Veekay on port 8471 and parent Claude permission settings exist. Existing knowledge is in `docs/`, including the older open-items register. No separate repository task tracker or knowledge-base directory was found. | Treat current entry points as authoritative. Widen documentation or add a shared guidance file only in a separate approved task. |

Working directory for the project checks was `D:\Development\WORK\new websites\site\veekay`.

A Claude memory index exists for the parent workspace. Its contents were outside the audit scope. Repository documentation is the portable handoff surface.

| Command | First resolved executable or launcher |
| --- | --- |
| Git | `C:\Program Files\Git\cmd\git.exe` |
| Node and npm | `C:\nvm4w\nodejs\node.exe` and `C:\nvm4w\nodejs\npm.cmd` |
| Python and Claude | `C:\Users\Asus\.local\bin\python.exe` and `C:\Users\Asus\.local\bin\claude.exe` |
| WSL | `C:\Windows\System32\wsl.exe` |
| Codex | `C:\Program Files\WindowsApps\OpenAI.Codex_26.1120.6357.0_x64__2p2nqsd0c76g0\app\resources\codex.exe` |

Relevant PATH includes System32, Git, the user's `.local\bin`, NVM and its active Node path, Python, and the Codex app and bundled-runtime directories. Re-resolve paths after app updates.

## CLI and orchestration matrix

| Capability | Status | Actual check | Result and relevant error | Required action and recommended use |
| --- | --- | --- | --- | --- |
| Codex launches Claude Code | VERIFIED WORKING | `claude --version`, `claude --help`, explicit subprocess cwd | CLI launched. Version subprocess exited 0 with empty stderr. | Pass argument arrays, set cwd explicitly and capture stdout, stderr and exit status. |
| Claude default login metadata | VERIFIED WORKING | `claude auth status --json`, retaining only safe fields, plus local endpoint classification | Exit 0. `loggedIn=true`, `authMethod=oauth_token`, `apiProvider=firstParty`, `subscriptionType=null`. User settings supply a custom non-Anthropic endpoint and a Max hint. These fields do not verify the endpoint owner or its billing. | Confirm the intended endpoint and actual charge path. |
| Isolated Claude login metadata | VERIFIED WORKING | `claude --restricted --strict-mcp-config auth status --json` and a second probe with `--setting-sources ""`. Both omitted inherited provider/API variables. | Both exited 0 and reported `loggedIn=true`, `authMethod=api_key`, `apiProvider=firstParty`, `subscriptionType=null`. The key's source and charges were not verified. | Use an explicitly approved provider profile and repeat the check in that profile. |
| Exact Claude connectivity response | BLOCKED | Preflight above. The proposed `claude -p` was held. | Expected `CLAUDE_CODE_CONNECTION_OK`. Actual model response, exit code and stderr unavailable. No OS sandbox denial was encountered. | Verify included subscription routing and extra-usage settings, or expressly approve the intended metered provider and budget. |
| Structured prompts and results | AVAILABLE BUT UNTESTED | `claude --help`, `codex exec --help` and official references | Claude supports `-p`, text / JSON / streaming JSON output, streaming input and `--json-schema`. Codex supports `exec --json` JSONL and `--output-schema`. Model output was not exercised. | Use JSON for completed work or JSONL for progress. Validate records at the boundary. |
| Session management | AVAILABLE BUT UNTESTED | `claude agents --help`, `claude agents --json --cwd <repo>`, `codex exec resume --help` | Claude list exited 0 with zero entries for the project. Claude advertises `--resume`, `--continue`, `--fork-session`, background launch and session management. Codex takes explicit resume IDs. No session was created or resumed. | Start independent jobs in fresh sessions. Use recorded IDs only for intentional continuation. |
| Permission enforcement | AVAILABLE BUT UNTESTED | Both help outputs and Claude settings metadata. Restricted flags used only for auth inspection. | Claude exposes `--restricted`, `--tools`, `--allowedTools`, `--permission-mode`, `--permission-prompts none`, and `--strict-mcp-config`. Codex advertises read-only sandboxing, approval policy and `--ephemeral`. No model tool-call enforcement was exercised. | Select an explicit tool set and non-interactive denial behavior, then verify the effective restrictions. |
| Multiple independent workers | VERIFIED WORKING | Launched two Claude version probes and one Codex version probe concurrently using Python, with two explicit cwd values | Each exited 0 and produced version stdout. This verifies process concurrency, not parallel model requests. | Use independent workers for additive tasks after one read-only inference succeeds. |
| Assigning real tasks in parallel | AVAILABLE BUT UNTESTED | Concurrent local process probe and CLI command inspection | No model jobs or delegated deliverables were produced. | Start with one task per worker, separate file ownership and a bounded budget. |
| Monitoring failures and timeouts | VERIFIED WORKING | `git --audit-invalid-option` and a Python sleeping subprocess with a 250 ms timeout | Captured exit 129. Timeout raised `TimeoutExpired` and reaped the top-level probe process. Descendant cleanup was not tested. | Enforce a deadline and preserve stderr and exit code. Budget for descendant cleanup with real background workers. |
| Worktree isolation and patch review | AVAILABLE BUT UNTESTED | `git worktree list --porcelain`, Git/CLI help and `git diff --stat` | Both CLIs advertise worktree options. No worktree, patch, merge or new branch was created. | One branch and worktree per writing task, with Codex reviewing scope, diff and evidence before integration. |
| Standalone Codex login | VERIFIED WORKING | `codex login status` normally and with OpenAI API variables omitted in the child | Both valid calls exited 0 and reported ChatGPT login. An earlier invocation with `--ignore-user-config` in the login command exited 2. The corrected login-only test succeeded. No standalone inference was started. | Omit API-key variables for ChatGPT account routing and confirm applicable credits before running inference. |
| Claude invokes Codex | BLOCKED | `codex --version` under the same Windows account and `codex exec --help`. An actual Claude-originated call was held at Claude preflight. | Local Codex executable and auth work. No Claude shell tool or nested Codex model turn ran. | After Claude approval, allow only the exact `codex --version` probe first. For subsequent reviews, use Codex read-only sandbox and approval policy `never`. |
| Codex App Server | VERIFIED WORKING | `codex app-server --listen stdio://` and JSON-RPC `initialize` | Initialization metadata returned. Process exited 0 after stdin closed. No model turn and no network listener. | Use only if a future client actually needs session events instead of normal CLI output. |
| Legacy `codex mcp-server` | NOT AVAILABLE | Local stdio startup and initialization attempt, then current official CLI reference | Exit 1, no MCP response. Invocation fell through to the interactive client, which refused `TERM=dumb` without a TTY. Official docs confirm removal. | Use `codex exec` or Codex App Server for new integration work. |

[Claude CLI reference](https://code.claude.com/docs/en/cli-reference) · [Claude programmatic usage](https://code.claude.com/docs/en/headless) · [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode) · [Codex CLI reference](https://learn.chatgpt.com/docs/developer-commands?surface=cli) · [Codex App Server](https://learn.chatgpt.com/docs/app-server) · [Git worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees)

## Installed Claude skills and capabilities

User directories under `~/.claude` contained 307 direct skill definitions, 71 agent definitions, 92 command files and 114 rule files. These disk counts can overlap plugin content. Relevant definitions were read from disk, including Ponytail, Caveman, Cavecrew, ECC Guide, team orchestration, browser QA, deep research, DevFleet, dmux, code-reviewer and ECC cost guidance.

| Capability | Status | Actual check | Result and relevant error | Required action and recommended use |
| --- | --- | --- | --- | --- |
| Ponytail | AVAILABLE BUT UNTESTED | `claude plugin list --json`, plugin manifest and `skills/ponytail/SKILL.md` | `ponytail@ponytail` 4.9.0 enabled. The definition prefers existing code, standard libraries and native features, with lite, full and ultra modes. | Start with native CLI and Git. Keep permission and review safeguards. |
| Caveman and Cavecrew | AVAILABLE BUT UNTESTED | Plugin list and installed `caveman` and `cavecrew` definitions | `caveman@caveman` at `ec83e5bace4c` enabled. The runtime list marked duplicate `caveman@skills-dir` disabled despite an enable entry in settings. Caveman compresses communication. Cavecrew defines concise agent handoffs. | Keep internal findings short and structured. Keep repository docs and important error explanations in normal prose. |
| ECC | AVAILABLE BUT UNTESTED | Plugin list, installed ECC guide and agent/skill/hook/rule files | `ecc@ecc` 2.2.3 enabled. ECC guidance describes a separate ECC Tools cost-audit project. | Select one relevant reviewer or verification workflow. Avoid duplicate manual and plugin installs. |
| Custom subagents and skills | AVAILABLE BUT UNTESTED | `claude --help`, agent listing and installed definitions | `--agent`, `--agents`, background runs and subagent stream options are present. The installed `code-reviewer` declares Read, Grep, Glob and Bash. Skills can load for eligible CLI tasks, depending on the profile and invocation rules. Interactive pickers still require a TUI. | Choose an explicit agent and restrict tools. Test skill activation after provider approval. Do not infer that every slash command can be triggered autonomously. |
| Experimental agent teams | REQUIRES CONFIGURATION | Checked `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` in current environment and user settings, plus installed team orchestration guidance | No enabling flag in those sources. The installed skill describes ownership, work items and integration gates. | Use independent CLI jobs first. Consider teams only when jobs need direct collaboration. |
| Hooks and rules | AVAILABLE BUT UNTESTED | Read user settings metadata and user/ECC/Ponytail hook manifests | User settings include SessionStart, PostToolUse and Stop. Manifests also include pre-tool and subagent hooks. Rules under `~/.claude/rules/ecc`. Hook side effects were not exercised. | Vet hooks before using the normal profile for unattended jobs. |
| Other plugins | VERIFIED WORKING | `claude plugin list --json`, projecting only ID, version and enabled state | Enabled Superpowers 7.0.2, frontend-design 1.1.1, small-business 0.3.0, UI UX Pro Max 2.5.0, Vercel 0.50.0, and four built-in records. | Use task-specific plugins only. Installation is unnecessary for the first workflow. |
| Claude MCP registrations | AVAILABLE BUT UNTESTED | Inspected `~/.claude.json`, user-local settings, ancestor paths and `claude mcp --help` | User profile lists magic, stitch, eromify, windows-computer-use and framer. User-local settings also contain tradingview. No Veekay MCP configuration was found. No MCP endpoints were opened. | Keep `--strict-mcp-config` for the first worker. Authorize a specific server only when required. |
| Browser and research | REQUIRES CONFIGURATION | `claude --help`, installed browser/research skill definitions and MCP registrations | `--chrome` available. Browser QA requires a live tool such as Claude in Chrome or Playwright. Pairing was not tested. Deep Research requires Exa and Firecrawl, found in templates and absent from inspected active registrations. | Use Codex for browser QA now. Configure a narrowly scoped browser or research connector only for a Claude task that needs it. |
| DevFleet and dmux | REQUIRES CONFIGURATION | Installed definitions, `Get-Command dmux,tmux`, active MCP registrations and loopback listener check for port 18801 | No commands resolved and no active DevFleet registration or listener was found. DevFleet requires a separate server. dmux requires its own runtime. | Native workers cover the initial requirements. Defer additional orchestration systems until there is a sustained coordination need. |

[Claude skills](https://code.claude.com/docs/en/skills) · [Claude subagents](https://code.claude.com/docs/en/sub-agents) · [Claude agent teams](https://code.claude.com/docs/en/agent-teams) · [Claude in Chrome](https://code.claude.com/docs/en/chrome)

## ChatGPT desktop matrix

| Capability | Status | Actual check | Result and relevant error | Required action and recommended use |
| --- | --- | --- | --- | --- |
| Desktop installation | VERIFIED WORKING | `Get-StartApps`, desktop process names and `Get-AppxPackage` | ChatGPT and Claude appear in Start Apps. ChatGPT and Codex processes were active. Codex package 26.1120.6357.0 found. | Use ChatGPT Work for briefs and synthesis and Codex for source execution. |
| ChatGPT Work local folder access | AVAILABLE BUT UNTESTED | Installed desktop check and official product docs. This Codex chat's folder access was tested independently. | Eligible desktop Work can open a user-granted folder. A separate Work chat was not given Veekay access. ChatGPT and Codex histories remain separate. | Grant only the needed folder in Work. Use the built-in desktop browser for local preview QA where permitted. |
| Codex desktop thread tooling | VERIFIED WORKING | Authorized `read_thread` for the audit chat with `includeTurns=false` | Active thread metadata returned. No conversation history was retrieved. | Use authenticated desktop thread tooling within its permitted scope. |
| Deep links | AVAILABLE BUT UNTESTED | Windows protocol registration and official desktop command docs | `codex:` protocol registered. Documented forms can open local chats and settings. No link was followed for this test. | Treat links as a user navigation shortcut. Avoid secrets or confidential prompts in URLs. |
| Deep link as transcript API or CLI bridge | NOT AVAILABLE | Desktop command documentation compared with the authorized thread-tool test | No documented general link grants arbitrary conversation access, starts a local CLI worker and returns its output. | Use scoped thread tools, explicit artifacts or Codex App Server. |
| Git coordination | VERIFIED WORKING | `git ls-remote --exit-code origin refs/heads/main` and local worktree listing | Remote main matched local HEAD. No remote change. | Use approved commits and reviewable diffs as the source of truth. |
| GitHub and cloud documents in ChatGPT | REQUIRES CONFIGURATION | Connector interface discovery and official GitHub/Projects docs. No cross-account query was sent. | GitHub and Google Drive tool interfaces are present here. ChatGPT Work access to the exact repository or a designated cloud document was not established. | Authorize the matching account and repo or folder. Use Git for code and an approved shared document or Project for briefs when useful. |
| ChatGPT custom MCP and local scripts | REQUIRES CONFIGURATION | `codex mcp list --json`, connector inventory and official custom MCP documentation | Codex CLI reports `node_repl` and `cua_repl` enabled, `codex_app` disabled there, and `composio` unauthenticated. The current desktop thread tool is a separate capability. No custom ChatGPT-to-Claude bridge was configured. | Start with local native CLIs. A later custom MCP bridge needs workspace eligibility and scoped authentication. Use Secure MCP Tunnel for approved private access and expose a narrow task interface. |
| ChatGPT automation and API surfaces | AVAILABLE BUT UNTESTED | Automation tool discovery and official Scheduled Tasks, Projects and App Server documentation | No task or webhook created. Eligible Work accounts can use selected connected-app triggers such as GitHub activity. App Server stdio is separately verified. | Use ChatGPT for summaries or reminders about approved shared artifacts. Keep local job dispatch with native tools. A cloud API integration would be a separate setup. |

[ChatGPT Work and Codex](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex) · [Desktop commands and deep links](https://learn.chatgpt.com/docs/reference/commands#deep-links) · [ChatGPT GitHub app](https://help.openai.com/en/articles/11145903-connecting-github-to-chatgpt) · [ChatGPT Projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) · [Custom MCP and Secure MCP Tunnel](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Scheduled Tasks](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt)

## Minimal setup and next steps

1. **Confirm Claude routing.** Verify the official subscription account in the exact profile intended for automation and check whether extra usage or purchased credits can be consumed. Alternatively, approve the specific custom provider and budget. Use a separate Claude profile only if needed to preserve the current customized setup.
2. **Prove both directions.** Run one no-tool Claude response, one Claude read limited to `index.html`, then a Claude-originated shell call limited to `codex --version`. Record response, exit status and duration. Proceed to a nested Codex model turn only after verifying both providers.
3. **Delegate one real review.** Give the worker the approved baseline, allowed files, time limit, acceptance checks and result shape. Keep review read-only. Assign a separate worktree and branch to each approved writing task, and have the lead inspect the diff and independent verification.
4. **Automate recurring handoffs only if needed.** A small PowerShell-compatible runner can set a fixed cwd and child environment, capture JSON or stream events, enforce a timeout, and record exit status. A PR description or a short task record can hold owner, baseline, status, checks and output. Keep one lead responsible for integration.

Proposed Claude smoke command after provider verification. This command was not run during the audit.

```powershell
claude -p --restricted --strict-mcp-config --no-chrome --disable-slash-commands --tools "" --permission-mode dontAsk --permission-prompts none --no-session-persistence --output-format json "Return exactly CLAUDE_CODE_CONNECTION_OK."
```

For the repository check, replace the empty tools argument with `--tools Read --allowedTools Read` and ask only for the HTML title from `index.html`. Use the approved target cwd. Use a separate persistent session and explicit session ID only when the work needs later resumption.

| Owner | Recommended Veekay workload |
| --- | --- |
| Codex lead | Own the active branch, protect the pending responsive work, run preview QA and verify desktop, laptop, tablet and mobile behavior. Integrate approved changes. |
| Claude worker after preflight | Independently review responsive CSS, scroll and click logic, and catalogue image selection. Return prioritized findings with file and line, reproduction and verification. Once a baseline is approved, update older docs in a separate worktree if assigned. |
| ChatGPT Work | Turn acceptance criteria, screenshots and review results into a stakeholder brief. Use approved docs or a connected PR as context. |
| User | Choose the Claude provider and authorized billing path, and approve shared baselines or publication when needed. |

## Security and billing

- This audit started no model inference subprocess. It performed repository and remote-ref reads, public documentation lookup and local process checks. No software install, settings or permissions change, commit, push, deployment or public listener was created. Credential values and the custom hostname are omitted.
- An OpenAI API key was present in the inherited environment. Codex still reported ChatGPT login when it was omitted from the child process. Keep subprocess credentials limited to the intended provider. Review inherited permissions, hooks and MCP endpoints before delegating.
- Local working directories and disabled tools do not make hosted inference offline. Limit the data in every handoff and keep unrelated workspace content and secrets out of prompts and diagnostics.
- Claude surfaces share subscription usage. API and cloud-provider keys can be billed by use, and paid subscriptions can consume separately purchased usage credits. Parallel workers draw from their applicable account allowance or budget. No quota, credits, or custom-router billing was established here. [Claude usage limits](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work) · [Claude Code billing modes](https://support.claude.com/en/articles/14552983-models-usage-and-limits-in-claude-code)
- Codex uses ChatGPT authentication in the standalone status test. Included usage, purchased credits and API billing are distinct. Parallel jobs do not create separate subscriptions. No credit balance was inspected. [OpenAI pricing and usage](https://learn.chatgpt.com/docs/pricing)
- ECC definitions and manifests were inspected locally. Executing workflows may call models, MCP services or separate paid integrations. Assess each provider independently.

## Appendix · installed user skill directory inventory

Directory names were read from the filesystem. Runtime discovery varies by settings source, plugin, and mode. The appendix lists directories containing a direct `SKILL.md`. Plugin cache contents are outside these counts.

<details>
<summary>~/.claude/skills · 307 definitions</summary>

```text
accessibility, agent-architecture-audit, agent-eval, agent-harness-construction, agent-introspection-debugging, agent-payment-x402
agent-reach, agent-self-evaluation, agent-sort, agentic-engineering, agentic-os, ai-first-engineering
ai-regression-testing, android-clean-architecture, angular-developer, api-connector-builder, api-design, architecture-decision-records
article-writing, automation-audit-ops, autonomous-agent-harness, autonomous-loops, backend-patterns, banner-design
benchmark, benchmark-methodology, benchmark-optimization-loop, blender-motion-state-inspection, blueprint, brand
brand-discovery, brand-voice, browser-qa, bun-runtime, canary-watch, carrier-relationship-management
cisco-ios-patterns, ck, claude-devfleet, click-path-audit, clickhouse-io, code-tour
codebase-onboarding, codehealth-mcp, coding-standards, competitive-platform-analysis, competitive-report-structure, compose-multiplatform-patterns
config-gc, configure-ecc, connections-optimizer, content-engine, content-hash-cache-pattern, context-budget
continuous-agent-loop, continuous-learning, continuous-learning-v2, conversion-build, conversion-copy, conversion-frameworks
conversion-launch, conversion-science, conversion-strategise, cost-aware-llm-pipeline, cost-tracking, council
cpp-coding-standards, cpp-testing, crosspost, csharp-testing, customer-billing-ops, customs-trade-compliance
dart-flutter-patterns, dashboard-builder, data-scraper-agent, data-throughput-accelerator, database-migrations, deep-research
defi-amm-security, deployment-patterns, design, design-system, design-taste-frontend, django-celery
django-patterns, django-security, django-tdd, django-verification, dmux-workflows, docker-patterns
documentation-lookup, dotnet-patterns, dynamic-workflow-mode, e2e-testing, ecc-guide, ecc-tools-cost-audit
email-ops, embedded-captions, energy-procurement, enterprise-agent-ops, error-handling, eval-harness
evm-token-decimals, exa-search, faceless-explainer, fal-ai-media, fastapi-patterns, figma
finance-billing-ops, flox-environments, flutter-dart-code-review, foundation-models-on-device, frontend-a11y, frontend-design-direction
frontend-patterns, frontend-slides, fsharp-testing, gan-style-harness, gateguard, general-video
generating-python-installer, git-workflow, github-ops, golang-patterns, golang-testing, google-workspace-ops
healthcare-cdss-patterns, healthcare-emr-patterns, healthcare-eval-harness, healthcare-phi-compliance, hermes-imports, hexagonal-architecture
hipaa-compliance, homelab-network-readiness, homelab-network-setup, homelab-pihole-dns, homelab-vlan-segmentation, homelab-wireguard-vpn
hookify-rules, hyperframes, hyperframes-animation, hyperframes-audio, hyperframes-cli, hyperframes-core
hyperframes-creative, hyperframes-keyframes, hyperframes-registry, impeccable, inherit-legacy-style, intent-driven-development
inventory-demand-planning, investor-materials, investor-outreach, ios-icon-gen, iterative-retrieval, ito-basket-compare
ito-data-atlas-agent, ito-market-intelligence, ito-trade-planner, java-coding-standards, jira-integration, jpa-patterns
knowledge-ops, kotlin-coroutines-flows, kotlin-exposed-patterns, kotlin-ktor-patterns, kotlin-patterns, kotlin-testing
kubernetes-patterns, laravel-patterns, laravel-plugin-discovery, laravel-security, laravel-tdd, laravel-verification
latency-critical-systems, lead-intelligence, liquid-glass-design, llm-trading-agent-security, logistics-exception-management, make-interfaces-feel-better
manim-video, market-research, marketing-campaign, mcp-server-patterns, media-use, messages-ops
ml-adoption-playbook, mle-workflow, motion-advanced, motion-foundations, motion-graphics, motion-patterns
motion-ui, music-to-video, mysql-patterns, nanoclaw-repl, nestjs-patterns, netmiko-ssh-automation
network-bgp-diagnostics, network-config-validation, network-interface-health, nextjs-turbopack, nodejs-keccak256, nutrient-document-processing
nuxt4-patterns, openclaw-persona-forge, opensource-pipeline, orch-add-feature, orch-build-mvp, orch-change-feature
orch-fix-defect, orch-pipeline, orch-refine-code, parallel-execution-optimizer, perl-patterns, perl-security
perl-testing, plan-orchestrate, plankton-code-quality, postgres-patterns, pr-to-video, prediction-market-oracle-research
prediction-market-risk-review, prisma-patterns, product-capability, product-launch-video, product-lens, production-audit
production-scheduling, project-flow-ops, prompt-optimizer, python-patterns, python-testing, pytorch-patterns
quality-nonconformance, quarkus-patterns, quarkus-security, quarkus-tdd, quarkus-verification, ralphinho-rfc-pipeline
react-patterns, react-performance, react-testing, recsys-pipeline-architect, recursive-decision-ledger, redis-patterns
regex-vs-llm-structured-text, remotion-to-hyperframes, remotion-video-creation, repo-scan, research-ops, returns-reverse-logistics
rules-distill, rust-patterns, rust-testing, safety-guard, santa-method, scientific-db-pubmed-database
scientific-db-uspto-database, scientific-pkg-gget, scientific-thinking-literature-review, scientific-thinking-scholar-evaluation, search-first, security-bounty-hunter
security-review, security-scan, seo, skill-comply, skill-scout, skill-stocktake
slides, slideshow, social-graph-ranker, social-publisher, springboot-patterns, springboot-security
springboot-tdd, springboot-verification, strategic-compact, swift-actor-persistence, swift-concurrency-6-2, swift-protocol-di-testing
swiftui-patterns, talking-head-recut, taste, tdd-workflow, team-agent-orchestration, team-builder
terminal-ops, tinystruct-patterns, token-budget-advisor, ui-demo, ui-styling, ui-to-vue
ui-ux-pro-max, uncloud, unified-notifications-ops, verification-loop, video-editing, videodb
visa-doc-translate, vite-patterns, vue-patterns, web-design-guidelines, windows-desktop-e2e, workspace-surface-audit
x-api
```

</details>
<details>
<summary>~/.claude/.agents/skills · 37 definitions</summary>

```text
agent-introspection-debugging, agent-sort, api-design, article-writing, backend-patterns, benchmark-methodology
brand-discovery, brand-voice, bun-runtime, coding-standards, competitive-platform-analysis, competitive-report-structure
content-engine, crosspost, deep-research, dmux-workflows, documentation-lookup, e2e-testing
eval-harness, everything-claude-code, exa-search, fal-ai-media, frontend-patterns, frontend-slides
investor-materials, investor-outreach, market-research, mcp-server-patterns, mle-workflow, nextjs-turbopack
product-capability, security-review, strategic-compact, tdd-workflow, verification-loop, video-editing
x-api
```

</details>
