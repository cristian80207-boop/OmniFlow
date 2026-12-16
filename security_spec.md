# OmniFlow Dispatch Security Specification & Verification Matrix

## 1. Data Invariants
1. **Multi-Tenant Isolation**: Every document in `vehicles`, `escalations`, and `auditLogs` belongs strictly to a parent `/tenants/{tenantId}` and contains a matching `tenantId` field. Cross-tenant reads or writes are denied.
2. **Verified Identity**: All read/write operations require an authenticated Firebase user with `request.auth.token.email_verified == true`.
3. **No Self-Assigned Privilege**: Only the bootstrapped system administrator or existing tenant owner (`ownerId == request.auth.uid`) can create or elevate `SUPERVISOR` / `DISPATCHER` / `SYSTEM_ADMIN` memberships.
4. **Escalation Terminal State Locking**: Once an escalation dossier transitions from `OPEN` to `RESOLVED`, non-admin clients cannot reopen or overwrite it.
5. **Immutable Audit Trail**: `auditLogs` supports append-only creation with server timestamp (`request.time`) validation. Client `update` and `delete` operations are unconditionally denied (`if false`).
6. **Path & Payload Bounds**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string and array (`rootCauses`, `recommendedRemediations`, `reasons`) has explicit upper bounds.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read**: `get /tenants/tenant-enterprise-01/vehicles/FL-101` with `auth = null`.
2. **Unverified Email Write**: `create /tenants/tenant-enterprise-01/auditLogs/log1` with `email_verified = false`.
3. **Cross-Tenant Read/List**: `list /tenants/tenant-other-99/vehicles` by a member of `tenant-enterprise-01`.
4. **Shadow Field Injection on Vehicle**: `create /tenants/tenant-enterprise-01/vehicles/FL-999` including unexpected key `isVerified: true`.
5. **Self-Assigned Supervisor Escalation**: Non-owner user writes `/tenants/tenant-enterprise-01/members/{theirUid}` with `role: "SUPERVISOR"`.
6. **Audit Log Mutation**: `update /tenants/tenant-enterprise-01/auditLogs/log1` changing `action` or `actor`.
7. **Audit Log Deletion**: `delete /tenants/tenant-enterprise-01/auditLogs/log1` even by an admin.
8. **Spoofed Server Timestamp**: `create /tenants/tenant-enterprise-01/auditLogs/log2` with backdated client `timestamp` instead of `request.time`.
9. **Terminal State Re-opening**: Non-admin updates a `RESOLVED` escalation back to `status: "OPEN"`.
10. **Escalation Orphan Write**: Creating an escalation referencing a non-existent `vehicleId` (`FL-GHOST`).
11. **Oversized ID Poisoning**: Creating `/tenants/tenant-enterprise-01/vehicles/{200-char-id}`.
12. **Array Exhaustion Attack**: Creating an escalation with `rootCauses` containing > 10 entries.
