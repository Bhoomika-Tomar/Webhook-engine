import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Tenant } from './tenant.schema';

@Injectable()
export class TenantsService {
  constructor(
    @InjectModel(Tenant.name) private readonly tenants: Model<Tenant>,
  ) {}

  async findRequired(tenantId: string): Promise<Tenant> {
    const tenant = await this.tenants
      .findOne({ tenantId })
      .lean<Tenant>()
      .exec();
    if (!tenant) {
      throw new NotFoundException(`Unknown tenant ${tenantId}`);
    }
    return tenant;
  }

  async list(): Promise<Tenant[]> {
    return this.tenants.find().select('-webhookSecret').lean<Tenant[]>().exec();
  }

  async upsertDemoTenants(): Promise<Tenant[]> {
    await this.tenants.updateOne(
      { tenantId: 'tenant_acme' },
      { $set: { name: 'Acme Retail', webhookSecret: 'acme_secret' } },
      { upsert: true },
    );
    await this.tenants.updateOne(
      { tenantId: 'tenant_globex' },
      { $set: { name: 'Globex Wholesale', webhookSecret: 'globex_secret' } },
      { upsert: true },
    );
    return this.list();
  }
}
