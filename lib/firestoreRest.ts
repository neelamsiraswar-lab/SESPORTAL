import firebaseConfig from '../firebase-applet-config.json';

const BASE_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
const API_KEY = firebaseConfig.apiKey;

type FirestoreValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { nullValue: null };

interface FirestoreDocument {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

export interface StoredAppUser {
  id: string;
  username: string;
  displayName: string;
  district: string;
  branchCode: string;
  passwordSalt: string;
  passwordHash: string;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

function getString(fields: Record<string, FirestoreValue>, key: string): string {
  const val = fields[key];
  if (val && 'stringValue' in val) return val.stringValue;
  return '';
}

function getBool(fields: Record<string, FirestoreValue>, key: string): boolean {
  const val = fields[key];
  if (val && 'booleanValue' in val) return val.booleanValue;
  return false;
}

function getTimestamp(fields: Record<string, FirestoreValue>, key: string): string | undefined {
  const val = fields[key];
  if (val && 'timestampValue' in val) return val.timestampValue;
  return undefined;
}

function docToUser(doc: FirestoreDocument): StoredAppUser {
  const fields = doc.fields || {};
  const id = doc.name.split('/').pop() || '';
  return {
    id,
    username: getString(fields, 'username'),
    displayName: getString(fields, 'displayName'),
    district: getString(fields, 'district'),
    branchCode: getString(fields, 'branchCode'),
    passwordSalt: getString(fields, 'passwordSalt'),
    passwordHash: getString(fields, 'passwordHash'),
    active: getBool(fields, 'active'),
    createdAt: getTimestamp(fields, 'createdAt'),
    updatedAt: getTimestamp(fields, 'updatedAt'),
  };
}

export function userDocIdFromUsername(username: string): string {
  const normalized = username.trim().toLowerCase().replace(/[^a-z0-9_\-]/g, '_');
  return `usr_${normalized}`;
}

export async function getStoredUserById(userId: string): Promise<StoredAppUser | null> {
  const res = await fetch(`${BASE_URL}/users/${encodeURIComponent(userId)}?key=${encodeURIComponent(API_KEY)}`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore read failed (${res.status}): ${errText}`);
  }
  const doc = (await res.json()) as FirestoreDocument;
  return docToUser(doc);
}

export async function listStoredUsers(pageSize = 100): Promise<StoredAppUser[]> {
  const safeLimit = Math.min(Math.max(1, Math.floor(pageSize)), 100);
  const res = await fetch(
    `${BASE_URL}:runQuery?key=${encodeURIComponent(API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'users' }],
          limit: safeLimit,
        },
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore list failed (${res.status}): ${errText}`);
  }
  const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
  return rows
    .filter((row): row is { document: FirestoreDocument } => Boolean(row.document))
    .map((row) => docToUser(row.document));
}

export async function createStoredUser(user: Omit<StoredAppUser, 'createdAt' | 'updatedAt'>): Promise<StoredAppUser> {
  const docName = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/users/${user.id}`;
  const res = await fetch(`${BASE_URL}:commit?key=${encodeURIComponent(API_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: {
              username: { stringValue: user.username },
              displayName: { stringValue: user.displayName },
              district: { stringValue: user.district },
              branchCode: { stringValue: user.branchCode },
              passwordSalt: { stringValue: user.passwordSalt },
              passwordHash: { stringValue: user.passwordHash },
              active: { booleanValue: user.active },
            },
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: false },
        },
      ],
    }),
  });

  if (res.status === 409 || res.status === 400) {
    const text = await res.text();
    if (text.includes('ALREADY_EXISTS') || res.status === 409) {
      throw new Error('USERNAME_EXISTS');
    }
    throw new Error(`Firestore create failed (${res.status}): ${text}`);
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore create failed (${res.status}): ${text}`);
  }

  return {
    ...user,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function updateStoredUser(
  userId: string,
  updates: Partial<{
    displayName: string;
    district: string;
    branchCode: string;
    passwordSalt: string;
    passwordHash: string;
    active: boolean;
  }>
): Promise<void> {
  const docName = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/users/${userId}`;
  const fields: Record<string, FirestoreValue> = {};
  const fieldPaths: string[] = [];

  if (typeof updates.displayName === 'string') {
    fields.displayName = { stringValue: updates.displayName };
    fieldPaths.push('displayName');
  }
  if (typeof updates.district === 'string') {
    fields.district = { stringValue: updates.district };
    fieldPaths.push('district');
  }
  if (typeof updates.branchCode === 'string') {
    fields.branchCode = { stringValue: updates.branchCode };
    fieldPaths.push('branchCode');
  }
  if (typeof updates.passwordSalt === 'string') {
    fields.passwordSalt = { stringValue: updates.passwordSalt };
    fieldPaths.push('passwordSalt');
  }
  if (typeof updates.passwordHash === 'string') {
    fields.passwordHash = { stringValue: updates.passwordHash };
    fieldPaths.push('passwordHash');
  }
  if (typeof updates.active === 'boolean') {
    fields.active = { booleanValue: updates.active };
    fieldPaths.push('active');
  }

  const res = await fetch(`${BASE_URL}:commit?key=${encodeURIComponent(API_KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields,
          },
          updateMask: {
            fieldPaths,
          },
          updateTransforms: [
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: true },
        },
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore update failed (${res.status}): ${text}`);
  }
}

export async function deleteStoredUser(userId: string): Promise<void> {
  const res = await fetch(
    `${BASE_URL}/users/${encodeURIComponent(userId)}?key=${encodeURIComponent(API_KEY)}`,
    {
      method: 'DELETE',
    }
  );
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(`Firestore delete failed (${res.status}): ${text}`);
  }
}
