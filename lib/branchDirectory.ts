import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';

export interface BranchRecord {
  id: string;
  branchCode: string;
  branchName: string;
  district: string;
  rbo?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export function normalizeBranchCode(branchCode: string): string {
  return branchCode.trim().toUpperCase();
}

export function branchDocId(branchCode: string): string {
  const normalized = normalizeBranchCode(branchCode);
  const encoded = normalized.replace(/_/g, '_u').replace(/\//g, '_s');
  return `br_${encoded}`;
}

export async function fetchAllBranches(): Promise<BranchRecord[]> {
  const q = query(collection(db, 'branches'), limit(200));
  const snap = await getDocs(q);
  const rows: BranchRecord[] = snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<BranchRecord, 'id'>),
  }));
  rows.sort((a, b) =>
    a.branchCode.localeCompare(b.branchCode, undefined, { numeric: true })
  );
  return rows;
}

export async function findBranchByCode(
  branchCode: string,
  cachedBranches?: BranchRecord[]
): Promise<BranchRecord | null> {
  const normalized = normalizeBranchCode(branchCode);
  if (!normalized) return null;

  if (cachedBranches && cachedBranches.length > 0) {
    const local = cachedBranches.find(
      (b) => normalizeBranchCode(b.branchCode) === normalized
    );
    if (local) return local;
  }

  const snap = await getDoc(doc(db, 'branches', branchDocId(normalized)));
  if (!snap.exists()) return null;
  return {
    id: snap.id,
    ...(snap.data() as Omit<BranchRecord, 'id'>),
  };
}
