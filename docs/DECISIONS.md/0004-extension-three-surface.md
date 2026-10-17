# ADR-0004: Three-surface extension — tools, `/carbon` command, footer status

## Status

Accepted

## Date

2026-10-16

## Context

Pi extensions plug in via registered `tools`, custom `/commands`, and lifecycle hooks. We want the metric to be visible in three places so a reader never has to ask "where is the carbon number?":

- A **tool** an agent can invoke (so the loop can compute or compare carbon explicitly).
- A **command** a human can type (so the user can ask for the running total at any time).
- A **passive glance surface** (so the number is visible after every turn without a query).

Visibility at three layers also lets us sanity-check the math: if the footer disagrees with the tool, something is wrong.

The reset behaviour ("start the counter again from now") needs to survive session resume, branch navigation with `/tree`, and crash recovery — i.e. it has to ride on a record the user already trusts, not on extension-local state.

## Decision

- Register two tools with typed `output` schemas so the agent loop can address them by id without parsing prose:
  - `carbon_estimate(model, inputTokens, outputTokens, cacheReadTokens, …)` — estimate CO2e from an explicit token count.
  - `carbon_session()` — estimate CO2e for the current session branch.
- Implement `/carbon [region] [--pue=N]` to print the session report. Region resolution ladder: `--carbon-region`, then `PI_ECO_REGION`, then `WORLD`. PUE override via `--pue=N`.
- Foot a footer status line at `agent_end` showing the current session total (e.g. `🌱 53.89 mg`).
- `/carbon reset` clears the running counter by appending a `pi-eco-reset` marker to the session log and counting **only** entries after the latest marker. The marker survives resume, is branch-aware in `/tree`, and is auditable from the session file.

## Alternatives Considered

- **Single tool, flag-only access.** Rejected: users need a glance surface, not a one-off query tool. A passive footer after every turn is also how we make the order-of-magnitude finding intuitive.
- **Persistent counter in extension state (file, KV).** Rejected: it diverges from session history on resume, on `/tree` navigation, and on crash recovery. The marker pattern derives the total from the session log the user already owns; no separate state to keep in sync.
- **Modal/popup status.** Rejected for cognitive cost on every turn. A small footer line is cheap to scan; a modal is not.
- **No `/carbon reset`.** Rejected: developers iterate on prompts and want the counter to start over without restarting the session.

## Consequences

- The session total is _derived_ and _auditable_; anyone can read the session file and reproduce it.
- The footer has a small per-turn render cost; it reads already-cached session data, so the wall-clock impact is negligible.
- New surfaces (e.g. an exporter or a `carbon_diff` command between two session points) can reuse the same `formatSessionReport` primitive without inventing a new number.
- The session file format now has a `pi-eco-reset` marker token. It is documented in the README's _Resetting the counter_ section so reading tools know to skip pre-marker entries.
