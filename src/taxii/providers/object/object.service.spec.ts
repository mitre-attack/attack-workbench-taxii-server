import { Test, TestingModule } from '@nestjs/testing';
import { closeInMongodConnection, rootMongooseTestModule } from 'src/../test/test.mongoose.module';
import { TaxiiLoggerModule } from 'src/common/logger/taxii-logger.module';
import { TaxiiConfigModule } from 'src/config';
import { ObjectModule } from './object.module';
import { ObjectService } from './object.service';

describe('ObjectService', () => {
  let module: TestingModule;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [TaxiiLoggerModule, TaxiiConfigModule, rootMongooseTestModule(), ObjectModule],
    }).compile();
  });

  it('should be defined', async () => {
    expect(await module.resolve(ObjectService)).toBeDefined();
  });

  afterAll(async () => {
    await module?.close();
    await closeInMongodConnection();
  });
});
