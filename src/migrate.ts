import { NestFactory } from '@nestjs/core';
import { createConnection } from 'mongoose';
import { TaxiiConfigModule, TaxiiConfigService } from './config';
import { assertDatabaseReady, migrate } from './migrations/runner';

async function main() {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 1 && args[0] === '--check'))
    throw new Error('Usage: node dist/migrate.js [--check]');
  const config = await NestFactory.createApplicationContext(TaxiiConfigModule);
  try {
    const db = await createConnection(config.get(TaxiiConfigService).MONGO_URI, {
      autoIndex: false,
      autoCreate: false,
    }).asPromise();
    try {
      if (!args.length) await migrate(db);
      await assertDatabaseReady(db);
      console.info('Database migrations are current');
    } finally {
      await db.close();
    }
  } finally {
    await config.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
