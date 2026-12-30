import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { buildCsp } from '@/lib/utils/csp';

export default auth((req) => {
  const { nextUrl, auth: session } = req;
  const isLoggedIn = !!session;
  const isAuthPage = ['/login', '/signup'].includes(nextUrl.pathname);
  const isApiRoute = nextUrl.pathname.startsWith('/api');

  if (isApiRoute) return;

  if (!isLoggedIn && !isAuthPage) {
    return Response.redirect(new URL('/login', nextUrl));
  }

  if (isLoggedIn && isAuthPage) {
    return Response.redirect(new URL('/', nextUrl));
  }

  // Next.js はリクエスト側のCSPから番号を読み取り、自分のスクリプトに付ける
  const csp = buildCsp(crypto.randomUUID(), process.env.NODE_ENV === 'production');
  const headers = new Headers(req.headers);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
});

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.json|icons).*)'],
};
