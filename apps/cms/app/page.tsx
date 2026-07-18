import { redirect } from 'next/navigation';
import { getSession } from '../src/server/session';

// Reads the request's session (cookies) — never static, same reasoning as
// `app/login/page.tsx` and `app/(cms)/layout.tsx`.
export const dynamic = 'force-dynamic';

/** No CMS content lives at the bare root — send visitors to the CMS shell if signed in, `/login` otherwise. */
export default async function RootPage() {
  const session = await getSession();
  redirect(session ? '/categories' : '/login');
}
