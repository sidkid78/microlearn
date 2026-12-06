import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  generateLessonMagicLink,
  sendDailyLessonEmail,
  sendWebPushNotification,
  webpush,
  type DispatchPayload,
} from '../src/lib/notifications/dispatcher';

describe('Notifications Dispatcher', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('generateLessonMagicLink', () => {
    it('sets redirectTo to /?deliveryId=... and returns action_link', async () => {
      process.env.NEXT_PUBLIC_SITE_URL = 'https://app.microlearn.pro';
      const generateLink = vi.fn().mockResolvedValue({
        data: { properties: { action_link: 'https://supabase.co/magic?token=abc' } },
        error: null,
      });
      const mockAdmin = { auth: { admin: { generateLink } } } as never;

      const link = await generateLessonMagicLink('user@example.com', 'deliv-123', mockAdmin);

      expect(generateLink).toHaveBeenCalledWith({
        type: 'magiclink',
        email: 'user@example.com',
        options: {
          redirectTo: 'https://app.microlearn.pro/?deliveryId=deliv-123',
        },
      });
      expect(link).toBe('https://supabase.co/magic?token=abc');
    });

    it('falls back to ${siteUrl}/?deliveryId=... when Supabase returns an error', async () => {
      process.env.NEXT_PUBLIC_SITE_URL = 'https://app.microlearn.pro';
      const generateLink = vi.fn().mockResolvedValue({
        data: { properties: null },
        error: { message: 'Rate limited' },
      });
      const mockAdmin = { auth: { admin: { generateLink } } } as never;

      const link = await generateLessonMagicLink('user@example.com', 'deliv-456', mockAdmin);

      expect(link).toBe('https://app.microlearn.pro/?deliveryId=deliv-456');
    });
  });

  describe('sendDailyLessonEmail', () => {
    const payload: DispatchPayload = {
      userId: 'user-1',
      email: 'user@example.com',
      userName: 'Alex',
      professionTitle: 'Product Engineering',
      lessonTitle: 'Zero-Downtime Migrations',
      deliveryId: 'deliv-1',
      streakCount: 4,
    };

    it('handles missing RESEND_API_KEY gracefully', async () => {
      delete process.env.RESEND_API_KEY;
      const fetchFn = vi.fn();

      const res = await sendDailyLessonEmail(payload, 'https://example.com/magic', fetchFn);

      expect(res).toEqual({ success: false, error: 'RESEND_API_KEY missing.' });
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('sends expected payload on success', async () => {
      process.env.RESEND_API_KEY = 're_test_123';
      const fetchFn = vi.fn().mockResolvedValue({ ok: true });

      const res = await sendDailyLessonEmail(payload, 'https://example.com/magic', fetchFn);

      expect(res).toEqual({ success: true });
      expect(fetchFn).toHaveBeenCalledWith(
        'https://api.resend.com/emails',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer re_test_123',
          }),
        })
      );
    });

    it('returns error on non-OK Resend response', async () => {
      process.env.RESEND_API_KEY = 're_test_123';
      const fetchFn = vi.fn().mockResolvedValue({
        ok: false,
        text: vi.fn().mockResolvedValue('Invalid domain'),
      });

      const res = await sendDailyLessonEmail(payload, 'https://example.com/magic', fetchFn);

      expect(res).toEqual({ success: false, error: 'Invalid domain' });
    });
  });

  describe('sendWebPushNotification', () => {
    const sub = {
      endpoint: 'https://push.example.com/sub-1',
      keys: { p256dh: 'key', auth: 'auth' },
    };

    it('handles missing VAPID keys gracefully', async () => {
      delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;

      const res = await sendWebPushNotification(sub, {
        title: 'Lesson Ready',
        body: 'Watch now',
        url: '/',
      });

      expect(res).toEqual({
        success: false,
        error: 'VAPID credentials missing from environment.',
      });
    });

    it('sends push notification when VAPID keys are configured', async () => {
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'pub-key';
      process.env.VAPID_PRIVATE_KEY = 'priv-key';

      const setVapidSpy = vi.spyOn(webpush, 'setVapidDetails').mockImplementation(() => {});
      const sendSpy = vi
        .spyOn(webpush, 'sendNotification')
        .mockResolvedValue({ statusCode: 201, body: '', headers: {} });

      const res = await sendWebPushNotification(sub, {
        title: 'Lesson Ready',
        body: 'Watch now',
        url: '/?deliveryId=deliv-1',
      });

      expect(res).toEqual({ success: true });
      expect(sendSpy).toHaveBeenCalledWith(sub, expect.stringContaining('Lesson Ready'));

      setVapidSpy.mockRestore();
      sendSpy.mockRestore();
    });
  });
});
