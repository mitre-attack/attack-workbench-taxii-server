import { Test, TestingModule } from '@nestjs/testing';
import { closeInMongodConnection, rootMongooseTestModule } from 'src/../test/test.mongoose.module';
import { TaxiiLoggerModule } from 'src/common/logger/taxii-logger.module';
import { TaxiiConfigModule } from 'src/config';
import { EnvelopeModule } from './envelope.module';
import { EnvelopeService } from './envelope.service';

describe('EnvelopeService', () => {
  let module: TestingModule;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [TaxiiLoggerModule, TaxiiConfigModule, rootMongooseTestModule(), EnvelopeModule],
    }).compile();
  });

  it('should be defined', async () => {
    expect(await module.resolve(EnvelopeService)).toBeDefined();
  });

  afterAll(async () => {
    await module?.close();
    await closeInMongodConnection();
  });
});
