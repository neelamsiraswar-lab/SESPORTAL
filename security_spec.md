# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Strict Schema & No Shadow Fields**: Every new `/registrations/{registrationId}` document MUST contain only the exact schema-defined fields (optional legacy `sn` preserved only on pre-existing updates; `paymentStatus` defaults to `pending` on create and allows `pending`/`paid` on update) and every `/users/{userId}` document MUST contain only the exact 9 schema-defined fields (`hasAll` and `hasOnly`).
2. **Path Hardening**: Document IDs MUST match `^[a-zA-Z0-9_\-]+$` with length 1–128.
3. **Arithmetic Integrity**: `taxableValue`, `cgst`, `sgst`, `igst`, `gstRate`, and `totalValue` MUST be non-negative bounded numbers, and `totalValue` MUST equal `taxableValue + cgst + sgst + igst` within `0.02`.
4. **Temporal & Immutable Field Integrity**: `createdAt` and `updatedAt` MUST equal `request.time` on creation. On update, `createdAt` (and `username` on `/users`, `submittedByUsername`/`submittedByName` on `/registrations`) MUST remain immutable while `updatedAt == request.time`.
5. **Bounded Queries**: List queries MUST specify a bounded `limit <= 200` on `/registrations` and `limit <= 100` on `/users`.
6. **Server-Side Credential Verification**: Admin and User logins are verified exclusively on the server using `scrypt` / `timingSafeEqual` with rate limiting and HMAC-SHA256 Bearer tokens held only in memory.
7. **Bill No. Uniqueness**: `/billNumbers/{billKey}` locks are immutable on update and enforced atomically in batches on registration creation, bill number update, and deletion so duplicate Bill Nos. are rejected.
8. **Branch Master Directory**: `/branches/{branchId}` records enforce strict schema (`branchCode`, `branchName`, `district`, optional `rbo`, `createdAt`, `updatedAt`), immutable `branchCode` and `createdAt` on updates, and bounded `limit <= 200` list queries.
9. **Bill Payment Status**: `paymentStatus` on `/registrations/{registrationId}` is restricted strictly to `'pending'` or `'paid'`, MUST initialize to `'pending'` on creation, and can be updated between `'pending'` and `'paid'` via Admin Dashboard.
10. **RBO Field**: Optional `rbo` on `/registrations/{registrationId}` and `/branches/{branchId}` is strictly validated as a string up to 100 characters matching `^[a-zA-Z0-9\s\-.,/&()]*$`, preserving backward compatibility with existing records.
