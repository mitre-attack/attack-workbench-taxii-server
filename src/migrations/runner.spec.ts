import { Connection, createConnection } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { assertDatabaseReady, migrate } from './runner';

describe('database migration preflight', () => {
  let server: MongoMemoryServer;
  let db: Connection;
  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    db = await createConnection(server.getUri(), {
      autoCreate: false,
      autoIndex: false,
    }).asPromise();
  });
  beforeEach(async () => {
    await db.dropDatabase();
  });
  afterAll(async () => {
    await db?.close();
    await server?.stop();
  });

  it('gates fresh databases, migrates once, and creates the winner index', async () => {
    await expect(assertDatabaseReady(db)).rejects.toThrow('upgrade required');
    await migrate(db);
    await assertDatabaseReady(db);
    const history = db.db.collection('taxii_migrations');
    const first = await history.findOne();
    await migrate(db);
    expect(await history.find().toArray()).toEqual([first]);
    expect(await db.db.collection('object-resources').indexExists('taxii_release_winners')).toBe(
      true,
    );
  });

  it('upgrades committed pairs without touching date added or publishing partial releases', async () => {
    const pairs = db.db.collection('collection-resources'),
      objects = db.db.collection('object-resources');
    await pairs.insertOne({ id: 'enterprise', _meta: { release: { version: '20.0' } } });
    const added = new Date('2025-01-01');
    for (const version of ['20.0', 'unfinished'])
      for (const year of ['2020', '2021'])
        await objects.insertOne({
          stix: { id: 'same', modified: new Date(year) },
          _meta: { collectionRef: { id: 'enterprise', version }, createdAt: added },
        });
    await migrate(db);
    await assertDatabaseReady(db);
    const winners = await objects.find({ '_meta.isLatest': true }).toArray();
    expect(winners).toHaveLength(1);
    expect(winners[0].stix.modified).toEqual(new Date('2021'));
    expect(winners[0]._meta.createdAt).toEqual(added);
    expect((await pairs.findOne())._meta.winnersReady).toBe(true);
  });

  it('refuses overlapping runners and retries a failed step without replaying earlier steps', async () => {
    let started: () => void, fail: (err: Error) => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const first = jest.fn(async () => {});
    const second = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            fail = reject;
            started();
          }),
      )
      .mockResolvedValue(undefined);
    const steps = [
      { id: '001', up: first },
      { id: '002', up: second },
    ];
    const active = migrate(db, steps);
    await ready;
    await expect(migrate(db, steps)).rejects.toThrow('not complete');
    fail(new Error('interrupted'));
    await expect(active).rejects.toThrow('interrupted');
    await migrate(db, steps);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    await expect(assertDatabaseReady(db)).rejects.toThrow('Unknown or out-of-order');
  });
});
