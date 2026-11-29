# Architecture Index

This index is not the full contract. Do not implement from this file alone; follow the artifact paths below.

## Implementation Guide

### Global artifacts

- `unit_graph.yaml` — all workers: entrypoints, exported signatures, dependencies, dynamic entrypoints, and shared references.
- `wire_contracts.yaml` — API workers: filter by `unit`; preserve frozen routes, request/response shapes, and error behavior.
- `shared_modules.yaml` — workers touching shared state or endpoint conventions: filter `used_by_units`; treat `fields` as the whitelist.
- `cross_unit_state.yaml` — workers touching state: filter flows where `writer.unit` or `reader.unit` matches the unit; runtime-confirm non-matched flows.
- `seams.yaml` — workers at the browser/proxy/Flask boundary: filter `cut_between`; preserve the frozen-side rule and bridge mapping.
- `project-structure.md` — global runtime topology, active versus duplicate client scaffold, and functional areas.
- `tech-stack.md` — existing framework, library, runtime, and configuration facts only.
- `data-model.md` — in-memory document/index model and absence of durable persistence.

### Unit: react-chat-page

- trigger: browser SPA chat page.
- `units/react-chat-page/behavior.yaml` — user-visible chat, upload, loading, status, and error behavior.
- `units/react-chat-page/bindings.yaml` — React/Vite entrypoint and proxy URL binding.
- `units/react-chat-page/unit_decomposition.yaml` — advisory split candidates only; `commit: false`.
- relevant global rows: `wire_contracts.yaml` rows for browser-facing calls; `shared_modules.yaml` rows where `used_by_units` includes this unit; `cross_unit_state.yaml` rows touching this unit; `seams.yaml` rows with this unit in `cut_between`.
- completion evidence: list artifacts read, preserve each `must_preserve` behavior, document response-shape mismatches or deferred contracts, and provide build/runtime evidence.

### Unit: node-proxy

- trigger: Express API on port 5000.
- `units/node-proxy/behavior.yaml` — forwarding, validation, timeouts, cleanup, and error envelopes.
- `units/node-proxy/bindings.yaml` — routes, CORS, upstream URL, and listen port.
- `units/node-proxy/unit_decomposition.yaml` — advisory forwarding concern candidates only.
- relevant global rows: `wire_contracts.yaml` rows for node-to-Flask forwarding; `shared_modules.yaml` endpoint contract; `seams.yaml` proxy boundary.
- completion evidence: list artifacts read, preserve route and cleanup contracts, document unresolved upstream behavior, and provide build/runtime evidence.

### Unit: flask-rag-api

- trigger: Flask API on port 8000.
- `units/flask-rag-api/behavior.yaml` — ingestion, retrieval, generation, error, and process-local state semantics.
- `units/flask-rag-api/bindings.yaml` — Flask routes, CORS, model settings, and secret/config requirements.
- `units/flask-rag-api/unit_decomposition.yaml` — advisory ingestion concern candidates only.
- relevant global rows: all `wire_contracts.yaml` rows tied to this unit; `shared_modules.yaml` `rag-runtime-state`; `cross_unit_state.yaml` flows touching this unit; `seams.yaml` frozen API boundary.
- completion evidence: list artifacts read, preserve every ingestion/retrieval/error contract, confirm external configuration safely, and provide build/runtime evidence.

## Completeness and scope notes

- There are three runtime units and each has behavior, bindings, and decomposition artifacts.
- The nested `client/myapp/myapp` scaffold is not a runtime unit because the active outer Vite entrypoint does not import it.
- No migration boundary artifact was created because the request was architecture understanding, not a rewrite or technology migration.
