import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';

export function normalizeBillNo(billNo: string): string {
  return billNo.trim().toUpperCase();
}

export function billLockDocId(billNo: string): string {
  const normalized = normalizeBillNo(billNo);
  const encoded = normalized.replace(/_/g, '_u').replace(/\//g, '_s');
  return `bill_${encoded}`;
}

export async function checkBillNoDuplicate(
  billNo: string,
  excludeRegistrationId?: string
): Promise<boolean> {
  const trimmed = billNo.trim();
  if (!trimmed) return false;

  const lockId = billLockDocId(trimmed);
  const lockSnap = await getDoc(doc(db, 'billNumbers', lockId));
  if (lockSnap.exists()) {
    const ownerId = lockSnap.data()?.registrationId;
    if (!excludeRegistrationId || ownerId !== excludeRegistrationId) {
      return true;
    }
  }

  const variants = Array.from(
    new Set([trimmed, trimmed.toUpperCase(), trimmed.toLowerCase()])
  );

  for (const variant of variants) {
    const q = query(
      collection(db, 'registrations'),
      where('billNo', '==', variant),
      limit(2)
    );
    const snap = await getDocs(q);
    for (const docSnap of snap.docs) {
      if (!excludeRegistrationId || docSnap.id !== excludeRegistrationId) {
        return true;
      }
    }
  }

  return false;
}
