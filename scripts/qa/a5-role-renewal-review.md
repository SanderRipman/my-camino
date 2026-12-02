# A5 review only · QA renewal and responsibility

## Existing synthetic role renewal

The deployed `qa-renew-role-pack` v4 CORS list omits the canonical demo origin. It answers the demo preflight with a different allowed origin, so the browser cannot use the result. The existing #211 draft owns that Edge file and already proposes the origin correction. Keep the Edge change with its owner.

Before a release, review authorization independently of CORS:

1. Recognize only the explicitly supported origins. Treat the origin check as a browser integration guard. Require verified AAL2 and an active administrator mandate in the target organization at the server.
2. Preview the exact approved pack and the explicit allowlist of individual synthetic grant IDs. Bind each intended ID to an existing synthetic principal and the approved organization, role, participant and pilot scope. Use the existing pack marker as an additional condition. No broad Gmail plus matching, copy, new grant, scope widening or revoked grant renewal. Any exceptional grant outside the pack needs explicit approval by its ID and scope.
3. A later confirmed operation revalidates the same rows and unchanged scope on the server. Extend only `valid_until`, at most seven days from the approved time. Do not shorten a grant. Treat expired grants as a separate reviewed decision. Commit the expiry change and audit atomically. If the preview is stale, decline and regenerate it, without partial changes.
4. Test fixtures for exact-origin preview, unknown origin, expired/revoked administrator, AAL1, wrong org, unexpected ID, scope changes, revoked grant, expiry and replay. Inspect audit and identity/scope equality. Use an isolated synthetic environment for authenticated verification.

## Responsibility view

The responsibility page should keep existing role-visible responsibility data read-only. Show administrative fields and Save only after a server-provided, action-specific mandate is confirmed for the selected subject and responsibility type. Start hidden while authority is unresolved. Candidate-list membership and being a clinician are insufficient on their own. Preserve the existing mutation guard. Coordinate #243 and record a positive authorized and a negative view-only presentation test before release.
