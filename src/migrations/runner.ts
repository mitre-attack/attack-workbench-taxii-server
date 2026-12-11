import { Connection } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { up } from './001-release-winners';

export interface Migration {
  id: string;
  up(db: Connection): Promise<void>;
}
const registry: readonly Migration[] = [{ id: '001-release-winners', up }];

type Entry = {
  _id: string;
  state: 'running' | 'applied';
  owner: string;
  startedAt: Date;
  appliedAt?: Date;
};

async function appliedPrefix(db: Connection, steps: readonly Migration[]) {
  const ids = steps.map((s) => s.id);
  if (new Set(ids).size !== ids.length || ids.some((id, i) => i > 0 && id <= ids[i - 1]))
    throw new Error('Migration registry must have unique, ascending IDs');
  const rows = await db.db.collection<Entry>('taxii_migrations').find().sort({ _id: 1 }).toArray();
  rows.forEach((row, i) => {
    if (row._id !== ids[i]) throw new Error('Unknown or out-of-order migration: ' + row._id);
    if (row.state !== 'applied')
      throw new Error('Migration not complete: ' + row._id + '; see docs/DATABASE-MIGRATIONS.md');
  });
  return rows.length;
}

export async function assertDatabaseReady(db: Connection) {
  if ((await appliedPrefix(db, registry)) !== registry.length)
    throw new Error('Database upgrade required: run npm run db:migrate before starting workers');
}

export async function migrate(db: Connection, steps: readonly Migration[] = registry) {
  const history = db.db.collection<Entry>('taxii_migrations');
  for (const step of steps.slice(await appliedPrefix(db, steps))) {
    // _id is unique: a second runner cannot execute the same step. Do not steal stale locks.
    const owner = randomUUID();
    await history.insertOne({ _id: step.id, state: 'running', owner, startedAt: new Date() });
    console.info('Applying database migration:', step.id);
    try {
      await step.up(db);
    } catch (error) {
      await history.deleteOne({ _id: step.id, owner, state: 'running' });
      throw error;
    }
    const result = await history.updateOne(
      { _id: step.id, owner, state: 'running' },
      { $set: { state: 'applied', appliedAt: new Date() } },
    );
    if (result.modifiedCount !== 1) throw new Error('Lost ownership of migration: ' + step.id);
    console.info('Applied database migration:', step.id);
  }
}
