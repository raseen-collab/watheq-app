import { createBrowserClient } from "@supabase/ssr";
import { fetchWithSkewRetry } from "./skew-fetch";

const browserFetch: typeof fetch = (input: any, init?: any) =>
  fetchWithSkewRetry((i: any, o?: any) => fetch(i, o), input, init);

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: browserFetch } }
  );
}
