import {
  Controller,
  Get,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { RulesService } from './rules.service';

@Controller('api/rules')
export class RulesController {
  constructor(private readonly rules: RulesService) {}

  @Get()
  list(@Headers('x-tenant-id') tenantId?: string) {
    if (!tenantId) {
      throw new UnauthorizedException('x-tenant-id is required');
    }
    return this.rules.listForTenant(tenantId);
  }
}
