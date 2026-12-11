import { Model } from 'mongoose';
import { AttackObjectDocument, TaxiiCollectionDocument } from './schema';

export async function markLatest(
  objects: Model<AttackObjectDocument>,
  collectionId: string,
  version: string,
): Promise<void> {
  const scope = {
    '_meta.collectionRef.id': collectionId,
    '_meta.collectionRef.version': version,
  };
  const keys = objects
    .find(scope)
    .select('_id stix.id stix.modified stix.created _meta.createdAt')
    .lean()
    .cursor();
  const winners = new Map<string, { id: string; date: number; added: number }>();
  try {
    for await (const key of keys) {
      const id = String(key._id);
      const date = (key.stix.modified ?? key.stix.created)?.getTime() ?? -Infinity;
      const added = key._meta.createdAt.getTime();
      const old = winners.get(key.stix.id);
      if (
        !old ||
        date > old.date ||
        (date === old.date && (added > old.added || (added === old.added && id < old.id)))
      ) {
        winners.set(key.stix.id, { id, date, added });
      }
    }
  } finally {
    await keys.close();
  }
  const ids = Array.from(winners.values(), (winner) => winner.id);
  for (let i = 0; i < ids.length; i += 1000) {
    await objects.updateMany(
      { ...scope, _id: { $in: ids.slice(i, i + 1000) }, '_meta.isLatest': { $ne: true } },
      { $set: { '_meta.isLatest': true } },
    );
  }
}

export async function preparePendingReleases(
  objects: Model<AttackObjectDocument>,
  collections: Model<TaxiiCollectionDocument>,
) {
  const pending = collections
    .find({ '_meta.release.version': { $type: 'string' }, '_meta.winnersReady': { $ne: true } })
    .select('id _meta.release.version')
    .lean()
    .cursor();
  try {
    for await (const pair of pending) {
      await markLatest(objects, pair.id, pair._meta.release.version);
      await collections.updateOne({ _id: pair._id }, { $set: { '_meta.winnersReady': true } });
    }
  } finally {
    await pending.close();
  }
}
