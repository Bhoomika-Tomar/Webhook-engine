import { RulesService } from './rules/rules.service';

describe('RulesService rule matching', () => {
  const model = {
    find: jest.fn(),
    deleteMany: jest.fn(),
    create: jest.fn(),
  };

  beforeEach(() => jest.clearAllMocks());

  it('matches enabled tenant/source/event rules using nested conditions', async () => {
    model.find.mockReturnValue({
      lean: () => ({
        exec: () =>
          Promise.resolve([
            {
              tenantId: 'tenant_acme',
              source: 'shopify',
              eventType: 'order.created',
              enabled: true,
              conditions: [
                {
                  path: 'customer.email',
                  operator: 'contains',
                  value: '@example.com',
                },
                { path: 'total', operator: 'gt', value: 500 },
              ],
              actions: [],
            },
            {
              tenantId: 'tenant_acme',
              source: 'shopify',
              eventType: 'order.created',
              enabled: true,
              conditions: [{ path: 'total', operator: 'gt', value: 9999 }],
              actions: [],
            },
          ]),
      }),
    });

    const service = new RulesService(model as never);
    const matches = await service.matchingRules(
      'tenant_acme',
      'shopify',
      'order.created',
      {
        total: 750,
        customer: { email: 'buyer@example.com' },
      },
    );

    expect(matches).toHaveLength(1);
    expect(model.find).toHaveBeenCalledWith({
      tenantId: 'tenant_acme',
      source: 'shopify',
      eventType: 'order.created',
      enabled: true,
    });
  });
});
