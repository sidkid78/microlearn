'use server';

import { createClient } from '../supabase/server';
import { ensureProfile } from '../supabase/ensure-profile';
import { stripe } from '../stripe/client';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

export async function createCheckoutSession(priceId: string): Promise<void> {
  if (!priceId) {
    throw new Error('Missing Stripe price ID.');
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Authentication required.');
  }

  // Without a profile there is nowhere to record the Stripe customer, and
  // the webhook cannot find whose subscription it is.
  await ensureProfile(supabase);

  const { data: profile } = await supabase
    .from('profiles')
    .select('stripe_customer_id, email')
    .eq('id', user.id)
    .single();

  const headerList = await headers();
  const origin = headerList.get('origin') || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

  let customerId = profile?.stripe_customer_id;

  // Create Stripe Customer if one does not exist
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: profile?.email || user.email || undefined,
      metadata: {
        supabase_uid: user.id,
      },
    });
    customerId = customer.id;

    const { data: saved, error: saveError } = await supabase
      .from('profiles')
      .update({ stripe_customer_id: customerId })
      .eq('id', user.id)
      .select('id');

    // Refuse to send the user to a checkout whose payment could not be
    // attributed to them.
    if (saveError || !saved?.length) {
      throw new Error(
        `Could not save Stripe customer ${customerId} to profile ${user.id}: ${saveError?.message ?? 'no profile row updated'}`
      );
    }
  }

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    client_reference_id: user.id,
    payment_method_types: ['card'],
    mode: 'subscription',
    line_items: [
      {
        price: priceId,
        quantity: 1,
      },
    ],
    success_url: `${origin}/?session_id={CHECKOUT_SESSION_ID}&upgrade=success`,
    cancel_url: `${origin}/?canceled=true`,
    subscription_data: {
      metadata: {
        supabase_uid: user.id,
      },
    },
  });

  if (!session.url) {
    throw new Error('Could not create Stripe Checkout session URL.');
  }

  redirect(session.url);
}

export async function createCustomerPortalSession(): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Authentication required.');
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('stripe_customer_id')
    .eq('id', user.id)
    .single();

  if (!profile?.stripe_customer_id) {
    throw new Error('No active billing customer found.');
  }

  const headerList = await headers();
  const origin = headerList.get('origin') || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

  const portalSession = await stripe.billingPortal.sessions.create({
    customer: profile.stripe_customer_id,
    return_url: `${origin}/`,
  });

  redirect(portalSession.url);
}
