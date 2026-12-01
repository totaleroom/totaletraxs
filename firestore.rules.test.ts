/**
 * Phase 0/5 Security TDD Suite — Totale Traxs Firestore Security Rules
 * Run against Firebase Local Emulator Suite (`firebase emulators:exec "vitest run firestore.rules.test.ts"`).
 */

export interface DirtyDozenCase {
  id: string;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    name: 'Identity Spoofing on Project Create',
    collectionPath: 'projects/proj_spoof',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'proj_spoof', ownerId: 'victim_uid', name: 'Hijacked' },
  },
  {
    id: 'DD-02',
    name: 'Unverified Email Write Attempt',
    collectionPath: 'projects/proj_unverified',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'proj_unverified', ownerId: 'unverified_uid', name: 'Blocked' },
  },
  {
    id: 'DD-03',
    name: 'Shadow / Ghost Field Injection (isAdmin)',
    collectionPath: 'projects/proj_shadow',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'proj_shadow', ownerId: 'user_a', isAdmin: true },
  },
  {
    id: 'DD-04',
    name: 'Cross-User PII Profile Read',
    collectionPath: 'users/victim_uid',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Orphaned Subcollection Task Without Parent Project',
    collectionPath: 'projects/nonexistent_proj/tasks/t1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 't1', projectId: 'nonexistent_proj', ownerId: 'user_a', name: 'Orphan' },
  },
  {
    id: 'DD-06',
    name: 'Cross-Tenant Task Injection into Victim Project',
    collectionPath: 'projects/victim_proj/tasks/t2',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 't2', projectId: 'victim_proj', ownerId: 'attacker_uid', name: 'Injected' },
  },
  {
    id: 'DD-07',
    name: 'ID Poisoning with Oversized Document ID',
    collectionPath: `projects/${'x'.repeat(200)}`,
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Client-Forged Historical Timestamp on Create',
    collectionPath: 'projects/proj_forged_time',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'proj_forged_time', ownerId: 'user_a', createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 'DD-09',
    name: 'Immutable ownerId Mutation on Update',
    collectionPath: 'projects/proj_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'attacker_uid' },
  },
  {
    id: 'DD-10',
    name: 'Unbounded Array Resource Exhaustion (60 Checklist Items)',
    collectionPath: 'projects/proj_1/tasks/t_dos',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { checklist: Array.from({ length: 60 }, (_, i) => ({ id: String(i), text: 'x', done: false })) },
  },
  {
    id: 'DD-11',
    name: 'Value Poisoning on Allowed Task Update Field',
    collectionPath: 'projects/proj_1/tasks/t_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { progress: '100%' },
  },
  {
    id: 'DD-12',
    name: 'Blanket Unscoped List Scraping on Projects',
    collectionPath: 'projects',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
];
