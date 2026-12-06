import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const {
  mockHeaders,
  mockConstructEvent,
  mockSubscriptionsRetrieve,
  mockSyncStripeSubscriptionToProfile,
  mockLinkCustomerToProfile,
  mockFrom,
} = vi.hoisted(() => ({
  mockHeaders: vi.fn(),
  mockConstructEvent: vi.fn(),
  mockSubscriptionsRetrieve: vi.fn(),
  mockSyncStripeSubscriptionToProfile: vi.fn(),
  mockLinkCustomerToProfile: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock('next/headers', () => ({
  headers: mockHeaders,
}));

vi.mock('../src/lib/stripe/client', () => ({
  stripe: {
    webhooks: {
      constructEvent: mockConstructEvent,
    },
    subscriptions: {
      retrieve: mockSubscriptionsRetrieve,
    },
  },
}));

vi.mock('../src/lib/billing/stripe-sync', () => ({
  syncStripeSubscriptionToProfile: mockSyncStripeSubscriptionToProfile,
  linkCustomerToProfile: mockLinkCustomerToProfile,
}));

vi.mock('../src/lib/supabase/admin', () => ({
  supabaseAdmin: { from: mockFrom },
}));

import { POST } from '../src/app/api/webhooks/stripe/route';

describe('Stripe Webhook Route', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv, STRIPE_WEBHOOK_SECRET: 'whsec_test' };
    mockHeaders.mockResolvedValue(new Headers({ 'stripe-signature': 'sig_test' }));
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('returns 400 when stripe-signature header is missing', async () => {
    mockHeaders.mockResolvedValue(new Headers());
    const req = new Request('http://localhost:3000/api/webhooks/stripe', {
      method: 'POST',
      body: '{}',
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('returns 400 when signature verification fails', async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error('Invalid signature');
    });

    const req = new Request('http://localhost:3000/api/webhooks/stripe', {
      method: 'POST',
      body: '{}',
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('routes checkout.session.completed to linkCustomerToProfile and syncStripeSubscriptionToProfile', async () => {
    const session = { id: 'cs_1', subscription: 'sub_1' };
    const subscription = { id: 'sub_1', status: 'active' };

    mockConstructEvent.mockReturnValue({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: session },
    });
    mockSubscriptionsRetrieve.mockResolvedValue(subscription);

    const req = new Request('http://localhost:3000/api/webhooks/stripe', {
      method: 'POST',
      body: '{}',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockLinkCustomerToProfile).toHaveBeenCalledWith(session);
    expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith('sub_1');
    expect(mockSyncStripeSubscriptionToProfile).toHaveBeenCalledWith(subscription);
  });

  it('routes customer.subscription.updated to syncStripeSubscriptionToProfile', async () => {
    const subscription = { id: 'sub_2', status: 'canceled' };
    mockConstructEvent.mockReturnValue({
      id: 'evt_2',
      type: 'customer.subscription.updated',
      data: { object: subscription },
    });

    const req = new Request('http://localhost:3000/api/webhooks/stripe', {
      method: 'POST',
      body: '{}',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockSyncStripeSubscriptionToProfile).toHaveBeenCalledWith(subscription);
  });

  it('marks profile past_due on invoice.payment_failed', async () => {
    const eqMock = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn().mockReturnValue({ eq: eqMock });
    mockFrom.mockReturnValue({ update: updateMock });

    mockConstructEvent.mockReturnValue({
      id: 'evt_3',
      type: 'invoice.payment_failed',
      data: { object: { customer: 'cus_123' } },
    });

    const req = new Request('http://localhost:3000/api/webhooks/stripe', {
      method: 'POST',
      body: '{}',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockFrom).toHaveBeenCalledWith('profiles');
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ subscription_status: 'past_due' })
    );
    expect(eqMock).toHaveBeenCalledWith('stripe_customer_id', 'cus_123');
  });

  it('acknowledges unhandled event types with 200', async () => {
    mockConstructEvent.mockReturnValue({
      id: 'evt_4',
      type: 'charge.succeeded',
      data: { object: {} },
    });

    const req = new Request('http://localhost:3000/api/webhooks/stripe', {
      method: 'POST',
      body: '{}',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mockSyncStripeSubscriptionToProfile).not.toHaveBeenCalled();
  });
});
