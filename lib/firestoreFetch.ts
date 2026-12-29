import {
  collection,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';

const DEFAULT_BATCH_SIZE = 200;
const MAX_PAGES = 50; // Safety cap: up to 10,000 docs per collection

/**
 * Loads every document in a Firestore collection using bounded `limit(<=200)`
 * pages ordered by `documentId()`. Ordering by `documentId()` guarantees that:
 * 1) No document is ever skipped due to a missing `createdAt` or `name` field.
 * 2) Zero composite indexes are required.
 * 3) Every query strictly satisfies `firestore.rules` `request.query.limit <= 200`.
 */
export async function fetchAllCollectionDocs<T extends { id: string }>(
  collectionName: string,
  batchSize = DEFAULT_BATCH_SIZE
): Promise<T[]> {
  const safeBatch = Math.min(Math.max(1, batchSize), 200);
  const results: T[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const q: Query<DocumentData> = cursor
      ? query(
          collection(db, collectionName),
          orderBy(documentId()),
          startAfter(cursor),
          limit(safeBatch)
        )
      : query(
          collection(db, collectionName),
          orderBy(documentId()),
          limit(safeBatch)
        );

    const snap = await getDocs(q);
    for (const docSnap of snap.docs) {
      results.push({
        ...(docSnap.data() as Omit<T, 'id'>),
        id: docSnap.id,
      } as T);
    }

    if (snap.docs.length < safeBatch) {
      break;
    }
    cursor = snap.docs[snap.docs.length - 1] ?? null;
    if (!cursor) {
      break;
    }
  }

  return results;
}
