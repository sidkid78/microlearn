import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockCreateClient,
  mockHeaders,
  mockRedirect,
  mockCustomersCreate,
  mockCheckoutCreate,
  mockPortalCreate,
} = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockHeaders: vi.fn(async () => new Headers({ origin: 'https://app.microlearn.pro' })),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  mockCustomersCreate: vi.fn(),
  mockCheckoutCreate: vi.fn(),
  mockPortalCreate: vi.fn(),
}));

vi.mock('../src/lib/supabase/server', () => ({
  createClient: mockCreateClient,
}));

vi.mock('next/headers', () => ({
  headers: mockHeaders,
}));

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}));

vi.mock('../src/lib/stripe/client', () => ({
  stripe: {
    customers: { create: mockCustomersCreate },
    checkout: { sessions: { create: mockCheckoutCreate } },
    billingPortal: { sessions: { create: mockPortalCreate } },
  },
}));

import {
  createCheckoutSession,
  createCustomerPortalSession,
} from '../src/lib/actions/billing';

describe('Billing Server Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHeaders.mockResolvedValue(new Headers({ origin: 'https://app.microlearn.pro' }));
  });

  it('throws when priceId is missing', async () => {
    await expect(createCheckoutSession('')).rejects.toThrow('Missing Stripe price ID.');
  });

  it('throws when user is unauthenticated', async () => {
    mockCreateClient.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
    });

    await expect(createCheckoutSession('price_123')).rejects.toThrow(
      'Authentication required.'
    );
  });

  it('createCheckoutSession uses / for success_url and cancel_url (no /feed)', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-1', email: 'user@example.com' } },
        }),
      },
      rpc,
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValue({
              data: { stripe_customer_id: 'cus_123', email: 'user@example.com' },
            }),
          }),
        }),
      })),
    });

    mockCheckoutCreate.mockResolvedValue({
      url: 'https://checkout.stripe.com/c/pay/cs_test_123',
    });

    await expect(createCheckoutSession('price_pro')).rejects.toThrow(
      'NEXT_REDIRECT:https://checkout.stripe.com/c/pay/cs_test_123'
    );

    expect(mockCheckoutCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        success_url:
          'https://app.microlearn.pro/?session_id={CHECKOUT_SESSION_ID}&upgrade=success',
        cancel_url: 'https://app.microlearn.pro/?canceled=true',
      })
    );
    // The profile must exist before checkout, or the payment has no owner.
    expect(rpc).toHaveBeenCalledWith('ensure_profile');
  });

  it('createCheckoutSession refuses checkout when the customer cannot be saved', async () => {
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-1', email: 'user@example.com' } },
        }),
      },
      rpc: vi.fn().mockResolvedValue({ error: null }),
      from: vi.fn(() => ({
        // No profile yet: no stripe_customer_id to reuse.
        select: () => ({
          eq: () => ({ single: vi.fn().mockResolvedValue({ data: null }) }),
        }),
        // ...and the update matches no row.
        update: () => ({
          eq: () => ({ select: vi.fn().mockResolvedValue({ data: [], error: null }) }),
        }),
      })),
    });
    mockCustomersCreate.mockResolvedValue({ id: 'cus_new' });

    await expect(createCheckoutSession('price_pro')).rejects.toThrow(
      'Could not save Stripe customer cus_new to profile user-1'
    );
    expect(mockCheckoutCreate).not.toHaveBeenCalled();
  });

  it('createCustomerPortalSession uses / for return_url', async () => {
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-1' } },
        }),
      },
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValue({
              data: { stripe_customer_id: 'cus_123' },
            }),
          }),
        }),
      })),
    });

    mockPortalCreate.mockResolvedValue({
      url: 'https://billing.stripe.com/p/session/bps_123',
    });

    await expect(createCustomerPortalSession()).rejects.toThrow(
      'NEXT_REDIRECT:https://billing.stripe.com/p/session/bps_123'
    );

    expect(mockPortalCreate).toHaveBeenCalledWith({
      customer: 'cus_123',
      return_url: 'https://app.microlearn.pro/',
    });
  });

  it('createCustomerPortalSession throws when stripe_customer_id is missing', async () => {
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-1' } },
        }),
      },
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValue({
              data: { stripe_customer_id: null },
            }),
          }),
        }),
      })),
    });

    await expect(createCustomerPortalSession()).rejects.toThrow(
      'No active billing customer found.'
    );
  });
});
