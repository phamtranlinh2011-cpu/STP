# DRL integration — design gate

The current `/api/drl/scan` route only verifies the signed-in STP Firebase session and returns HTTP 501. This is deliberate: the TDTU portal's permitted integration method has not been confirmed.

Before implementing the connector:

1. Confirm an official API, SSO/OAuth flow, or student-authorized export method with TDTU.
2. Document allowed scopes, session expiry, rate limits, MFA/CAPTCHA requirements and personal-data handling.
3. Do not bypass CAPTCHA, MFA, bot checks, or access controls.
4. Keep any provider tokens encrypted server-side in a managed secret store; never return them to the browser or write them to logs.
5. Create an adapter interface (`DrlProvider`) returning normalized semester, criterion and score records.
6. Deduplicate records by provider + student + semester + criterion + source update ID.
7. Record scan state and timestamps; retry transient failures with bounded backoff.
8. Provide manual import and disconnect/delete flows.

Recommended normalized record:

```ts
type DrlRecord = {
  uid: string;
  semester: string;
  criterionCode: string;
  criterionName: string;
  score: number;
  maxScore: number;
  sourceUpdatedAt?: string;
  scannedAt: string;
};
```
