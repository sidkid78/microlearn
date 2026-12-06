import { describe, it, expect, vi, beforeEach } from 'vitest';
import { distributeFeedDeliveries } from '../src/lib/inngest/video-pipeline';
import { SCRIPT_MODEL } from '../src/lib/ai/script-generator';
import { TTS_MODEL } from '../src/lib/ai/tts-alignment';
import { IMAGE_MODEL } from '../src/lib/ai/slide-generator';

describe('Inngest Video Pipeline & Model Constants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exports the expected Gemini model constants', () => {
    expect(SCRIPT_MODEL).toBe('gemini-4-hydrogen');
    expect(TTS_MODEL).toBe('gemini-3.8-flash-tts');
    expect(IMAGE_MODEL).toBe('gemini-3.1-flash-image');
  });

  it('looks up topics.profession_id from topicId and queries profiles by profession_id', async () => {
    const upsertMock = vi.fn().mockResolvedValue({ error: null });
    const profilesInMock = vi.fn().mockResolvedValue({
      data: [
        { id: 'user-1', tier_id: 'tier-pro' },
        { id: 'user-2', tier_id: 'tier-free' },
      ],
      error: null,
    });
    const profilesEqMock = vi.fn().mockReturnValue({ in: profilesInMock });

    const topicsSingleMock = vi.fn().mockResolvedValue({
      data: { profession_id: 'prof-99' },
      error: null,
    });

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === 'topics') {
          return {
            select: () => ({
              eq: () => ({
                single: topicsSingleMock,
              }),
            }),
          };
        }
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: profilesEqMock,
            }),
          };
        }
        if (table === 'user_feed_deliveries') {
          return {
            upsert: upsertMock,
          };
        }
        return {};
      }),
    } as never;

    const result = await distributeFeedDeliveries(mockSupabase, {
      topicId: 'topic-1',
      videoId: 'video-1',
      scheduledFor: '2026-12-05',
    });

    expect(profilesEqMock).toHaveBeenCalledWith('selected_profession_id', 'prof-99');
    expect(upsertMock).toHaveBeenCalledWith(
      [
        { user_id: 'user-1', video_id: 'video-1', scheduled_for: '2026-12-05', status: 'queued' },
        { user_id: 'user-2', video_id: 'video-1', scheduled_for: '2026-12-05', status: 'queued' },
      ],
      { onConflict: 'user_id,video_id,scheduled_for' }
    );
    expect(result).toEqual({ distributed: 2 });
  });

  it('handles missing topic or profession_id safely without upserting deliveries', async () => {
    const upsertMock = vi.fn();
    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === 'topics') {
          return {
            select: () => ({
              eq: () => ({
                single: vi.fn().mockResolvedValue({ data: null, error: { message: 'Not found' } }),
              }),
            }),
          };
        }
        if (table === 'user_feed_deliveries') {
          return { upsert: upsertMock };
        }
        return {};
      }),
    } as never;

    const result = await distributeFeedDeliveries(mockSupabase, {
      topicId: 'missing-topic',
      videoId: 'video-1',
    });

    expect(result).toEqual({ distributed: 0 });
    expect(upsertMock).not.toHaveBeenCalled();
  });
});
