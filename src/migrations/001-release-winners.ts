import { Connection } from 'mongoose';
import {
  AttackObjectDocument,
  AttackObjectSchema,
  TaxiiCollectionDocument,
  TaxiiCollectionSchema,
  latestKeys,
  latestIndexOptions,
} from '../hydrate/schema';
import { preparePendingReleases } from '../hydrate/release-winners';

export async function up(db: Connection) {
  const objects = db.model<AttackObjectDocument>('Migration001Objects', AttackObjectSchema);
  const collections = db.model<TaxiiCollectionDocument>(
    'Migration001Collections',
    TaxiiCollectionSchema,
  );
  await objects.collection.createIndex(latestKeys, latestIndexOptions);
  await preparePendingReleases(objects, collections);
}
