import { Controller, Get, Post } from '@nestjs/common';
import { TenantsService } from '../tenants/tenants.service';
import { RulesService } from '../rules/rules.service';

@Controller('api')
export class SeedController {
  constructor(
    private readonly tenants: TenantsService,
    private readonly rules: RulesService,
  ) {}

  @Get('tenants')
  tenantsList() {
    return this.tenants.list();
  }

  @Post('seed')
  async seed() {
    const tenants = await this.tenants.upsertDemoTenants();
    await this.rules.seedDemoRules();
    return { ok: true, tenants };
  }
}
