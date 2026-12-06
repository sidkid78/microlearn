import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../database.types';

export async function distributeFeedDeliveries(
  supabaseAdmin: SupabaseClient<Database>,
  params: {
    topicId: string;
    videoId: string;
    scheduledFor?: string;
  }
): Promise<{ distributed: number }> {
  const today = params.scheduledFor ?? new Date().toISOString().split('T')[0];

  const { data: topic, error: topicErr } = await supabaseAdmin
    .from('topics')
    .select('profession_id')
    .eq('id', params.topicId)
    .single();

  if (topicErr || !topic?.profession_id) {
    return { distributed: 0 };
  }

  const { data: users, error: userQueryErr } = await supabaseAdmin
    .from('profiles')
    .select('id, tier_id')
    .eq('selected_profession_id', topic.profession_id)
    .in('subscription_status', ['active', 'trialing']);

  if (userQueryErr || !users || users.length === 0) {
    return { distributed: 0 };
  }

  const deliveries = users.map((user) => ({
    user_id: user.id,
    video_id: params.videoId,
    scheduled_for: today,
    status: 'queued' as const,
  }));

  await supabaseAdmin
    .from('user_feed_deliveries')
    .upsert(deliveries, { onConflict: 'user_id,video_id,scheduled_for' });

  return { distributed: deliveries.length };
}
