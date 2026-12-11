// object.repository.ts
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { TaxiiNotFoundException } from 'src/common/exceptions';
import { TaxiiLoggerService as Logger } from 'src/common/logger';
import { AttackObjectDocument, AttackObjectEntity } from 'src/hydrate/schema/attack-object.schema';
import { TaxiiCollectionEntity, TaxiiCollectionDocument } from 'src/hydrate/schema';

export interface FindByCollectionIdOptions {
  latestOnly?: boolean;
}

@Injectable()
export class ObjectRepository {
  constructor(
    private readonly logger: Logger,
    @InjectModel(AttackObjectEntity.name)
    private attackObjectsModel: Model<AttackObjectDocument>,
    @InjectModel(TaxiiCollectionEntity.name)
    private collectionModel: Model<TaxiiCollectionDocument>,
  ) {
    logger.setContext(ObjectRepository.name);
  }

  /**
   * Get an iterable stream of STIX objects from a single release of a specific collection.
   * Objects are returned in ascending order by creation date per TAXII spec.
   *
   * @param collectionId TAXII/STIX ID of the collection
   * @param release The ATT&CK release version (e.g. "19.1") the request is scoped to. Always
   *                resolved by the service layer before reaching the repository (either from the
   *                pinned API root the request arrived on, or from the collection's latest-release
   *                pointer for the default API root).
   * @param options.latestOnly When true, stream only the newest version of each STIX object ID
   * @returns AsyncIterableIterator of AttackObjectEntity
   */
  async *findByCollectionId(
    collectionId: string,
    release: string,
    options: FindByCollectionIdOptions = {},
  ): AsyncIterableIterator<AttackObjectEntity> {
    if (options.latestOnly) {
      // The HTTP and hydration workers start independently. Never return/cache partial winners.
      const pair = await this.collectionModel
        .findOne({ id: collectionId, '_meta.release.version': release })
        .select('_meta.winnersReady')
        .lean();
      if (!pair) return;
      if (!pair._meta?.winnersReady)
        throw new ServiceUnavailableException('Release winner index is being prepared');
    }
    const query = this.attackObjectsModel.find({
      '_meta.collectionRef.id': collectionId,
      '_meta.collectionRef.version': release,
      ...(options.latestOnly ? { '_meta.isLatest': true } : {}),
    });
    if (options.latestOnly)
      query.sort({ '_meta.createdAt': 1, _id: 1 }).hint('taxii_release_winners');
    else query.sort({ '_meta.createdAt': 1 });
    for await (const doc of query.cursor()) {
      yield doc;
    }

    this.logger.debug(
      `Finished streaming collection ${collectionId} (release ${release}) from database`,
    );
  }

  /**
   * Get all versions of a STIX object from a single release of a specific collection.
   *
   * @param collectionId TAXII/STIX ID of the collection
   * @param objectId STIX ID of the requested object
   * @param release The ATT&CK release version the request is scoped to (see findByCollectionId)
   * @returns Promise resolving to array of matching objects (for version history support)
   * @throws TaxiiNotFoundException if no matching objects are found
   */
  async findOne(
    collectionId: string,
    objectId: string,
    release: string,
  ): Promise<AttackObjectEntity[]> {
    // Uses taxii_object_lookup index
    const attackObjects: AttackObjectEntity[] = await this.attackObjectsModel
      .find({
        '_meta.collectionRef.id': collectionId,
        '_meta.collectionRef.version': release,
        'stix.id': objectId,
      })
      .sort({ '_meta.createdAt': 1 })
      .exec();

    if (attackObjects.length === 0) {
      throw new TaxiiNotFoundException({
        title: 'No Objects Found',
        description: `No objects found with ID '${objectId}' in collection '${collectionId}'`,
      });
    }

    return attackObjects;
  }
}
