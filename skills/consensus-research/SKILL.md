---
name: consensus-research
description: Search scholarly papers, review evidence, explore citations, recover research threads and manage Consensus collections. 论文检索、全文阅读、文献综述、引文追踪、收藏夹管理和账号用量。
---

# Consensus research

Use the research server supplied by this plugin. Discover tool schemas from
the connected server. Answer in the user's language.

## Account

Use `get_usage` for quota checks and before a large job. Anonymous search
does not prove sign-in. For authentication use Antigravity's Authenticate
action in native mode or Login.cmd in bridge mode. Do not request credentials
or OAuth codes in chat. Report quota and access limitations as directed.

## Research

- For a lookup use `search` with a natural language query. Only apply filters
  requested by the user. Follow server guidance for medical mode.
- Read `get_full_text` for methods, results and full arguments. Supply up to
  three paper IDs or DOIs. Continue with the returned cursor alone.
- Batch seed IDs for `get_citations` (later work) or `get_references` (earlier
  work). Exclude upload IDs prefixed with u: or z: from these graph calls.
- For synthesis, comparisons, multi-step research or research combined with
  saving papers, delegate the whole request in one `create_thread` call.
  Attach relevant paper or collection IDs as requested. Use live effort levels.
- Wait poll_after_seconds before polling `get_thread`. On completion save
  the original document as an artifact or file with linked citations intact.
  Report failures accurately. Use `find_threads` to recover earlier work.
  Use `add_to_thread` only for a new follow-up after the prior run terminates.

## Library

- Resolve names, hierarchy and permissions via `list_collections`.
  Browse or paginate with `list_papers_in_collection`. Link returned URLs.
- For explicit changes use `create_collection`, `update_collection`,
  `add_papers_to_collection` or `remove_papers_from_collection`. Clarify
  ambiguous targets and report missing papers and duplicates.
- Use `delete_collection` only on an explicit request. Confirm the name and
  consequences for subcollections and papers filed only there. Never guess
  confirm_name or retry a mismatch under another name.
