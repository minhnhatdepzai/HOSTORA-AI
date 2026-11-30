# HOSTORA AI Fieldnotes

User-authorized continuation of the published fanpage guide, now grounded in HOSTORA source `248f847fbdb9c3f1a93ebaa4af88093b8724b663`.

## Design and scope

Static Vietnamese workbook for beginners and Junior–Middle full-stack interviews. Reuse actual HOSTORA ink/mint tokens, restrained editorial layout, large explorable flow, clear input/action/output explanations, meaningful motion and offline access. No production runtime or model changes.

- Chat uses direct guarded orchestration, not LangGraph.
- Website Studio has two graph nodes, write_copy and recommend_hosting. Audit/repair/fallback occur inside write_copy; no configured checkpointer in this graph.
- Local retrieval uses 36 knowledge documents and 2560-dimensional embeddings, weighted RRF, authority and diversification. Private sources use per-customer chunks and BM25.
- Langfuse code exists for Studio/funnel/feedback when configured, not proof of a live account or full child spans per model call.
- Pricing/ranking/payment status remain deterministic; source snapshot may have outpaced historical prose.
- Use synthetic examples and no customer data, secrets or account traces.

## Execution

1. Create docs/ai-guide: 12 static foundation chapters, 8 animated flows, 48 interview questions, three labs, local progress/search/quiz and print.
2. Generate and validate one source-backed overall workflow with Archify; export clean PNG/SVG and inspect desktop/mobile.
3. Run static-page interaction/accessibility/offline checks and required project commands sequentially. Separate any baseline/runtime failures from page validation.
4. Update Pages packaging to retain the existing report at root and add ai-guide/ with an exact public allowlist. Publish from an isolated checkout, preserving workspace HEAD and unrelated files.
5. Verify public manifest hashes and public browser behavior before reporting the URL.
