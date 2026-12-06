'use client';

import type { DeliveryWithVideo } from '../../lib/types/feed';
import { FeedScroller } from './feed-scroller';

interface FeedContainerProps {
  initialDeliveries: DeliveryWithVideo[];
  streak: { current_streak: number; longest_streak: number } | null;
  userId: string;
  canSignOut?: boolean;
}

export function FeedContainer({ initialDeliveries, streak, userId, canSignOut }: FeedContainerProps) {
  return (
    <FeedScroller
      deliveries={initialDeliveries}
      streak={streak}
      userId={userId}
      canSignOut={canSignOut}
    />
  );
}
