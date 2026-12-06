import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const {
  mockFrom,
  mockGenerateLessonMagicLink,
  mockSendDailyLessonEmail,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockGenerateLessonMagicLink: vi.fn(),
  mockSendDailyLessonEmail: vi.fn(),
}));

vi.mock('../src/lib/supabase/admin', () => ({
  supabaseAdmin: { from: mockFrom },
}));

vi.mock('../src/lib/notifications/dispatcher', () => ({
  generateLessonMagicLink: mockGenerateLessonMagicLink,
  sendDailyLessonEmail: mockSendDailyLessonEmail,
}));

import {
  GET,
  isUserEligibleForDailyDrop,
} from '../src/app/api/cron/dispatch-daily-drops/route';

describe('Cron: dispatch-daily-drops', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv, CRON_SECRET: 'super-secret' };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('rejects unauthorized requests without valid Bearer token', async () => {
    const req = new Request('http://localhost:3000/api/cron/dispatch-daily-drops', {
      headers: { authorization: 'Bearer wrong-secret' },
    });

    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('validates eligibility helper rules', () => {
    expect(
      isUserEligibleForDailyDrop({
        subscriptionStatus: 'active',
        selectedProfessionId: 'prof-1',
        longestStreak: 10,
      })
    ).toBe(true);

    expect(
      isUserEligibleForDailyDrop({
        subscriptionStatus: 'trialing',
        selectedProfessionId: 'prof-1',
        longestStreak: 3,
      })
    ).toBe(false);

    expect(
      isUserEligibleForDailyDrop({
        subscriptionStatus: 'active',
        selectedProfessionId: null,
      })
    ).toBe(false);
  });

  it('returns dispatched: 0 when no eligible users are scheduled', async () => {
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          in: vi.fn().mockResolvedValue({ data: [], error: null }),
        }),
      }),
    });

    const req = new Request('http://localhost:3000/api/cron/dispatch-daily-drops', {
      headers: { authorization: 'Bearer super-secret' },
    });

    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.dispatched).toBe(0);
  });

  it('dispatches daily drop, creates delivery, generates magic link, and sends email', async () => {
    mockGenerateLessonMagicLink.mockResolvedValue('https://example.com/magic');
    mockSendDailyLessonEmail.mockResolvedValue({ success: true });

    const profilesQuery = {
      select: () => ({
        eq: () => ({
          in: vi.fn().mockResolvedValue({
            data: [
              {
                id: 'user-1',
                email: 'user@example.com',
                full_name: 'Alex',
                subscription_status: 'active',
                selected_profession_id: 'prof-1',
                profession: { id: 'prof-1', title: 'Software Engineering' },
                streak: { current_streak: 2, longest_streak: 2 },
              },
            ],
            error: null,
          }),
        }),
      }),
    };

    const deliveriesExistingQuery = {
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null }),
          }),
        }),
      }),
    };

    const deliveriesPastQuery = {
      select: () => ({
        eq: vi.fn().mockResolvedValue({ data: [] }),
      }),
    };

    const videosQuery = {
      select: () => ({
        eq: () => ({
          eq: () => ({
            limit: vi.fn().mockResolvedValue({
              data: [
                {
                  id: 'vid-1',
                  title: 'Idempotency Keys',
                },
              ],
            }),
          }),
        }),
      }),
    };

    const deliveriesInsertQuery = {
      insert: () => ({
        select: () => ({
          single: vi.fn().mockResolvedValue({
            data: { id: 'deliv-1' },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    };

    let deliveryCallCount = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === 'profiles') return profilesQuery;
      if (table === 'generated_videos') return videosQuery;
      if (table === 'user_feed_deliveries') {
        deliveryCallCount += 1;
        if (deliveryCallCount === 1) return deliveriesExistingQuery;
        if (deliveryCallCount === 2) return deliveriesPastQuery;
        return deliveriesInsertQuery;
      }
      return {};
    });

    const req = new Request('http://localhost:3000/api/cron/dispatch-daily-drops', {
      headers: { authorization: 'Bearer super-secret' },
    });

    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.dispatched).toBe(1);
    expect(mockGenerateLessonMagicLink).toHaveBeenCalledWith('user@example.com', 'deliv-1');
    expect(mockSendDailyLessonEmail).toHaveBeenCalledTimes(1);
  });
});
