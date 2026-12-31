// Freemium gates, all in one place. For real billing, replace the source of
// `plan` with a verified entitlement (Google Play Billing / RevenueCat): the
// value in the user's own sheet can be edited by the user.
import type { Plan } from '../types';

export const PRO_FEATURES = {
  voice: 'Voice entry',
  scan: 'Receipt scanner',
  gemini: 'Smart Boost AI (Gemini, Groq or OpenRouter)',
  unlimitedTrips: 'Unlimited active trips',
  tripPdf: 'Trip PDF export',
} as const;
export type ProFeature = keyof typeof PRO_FEATURES;

export const FREE_ACTIVE_TRIPS = 1;

export const hasFeature = (plan: Plan, _feature: ProFeature) => plan === 'pro';
