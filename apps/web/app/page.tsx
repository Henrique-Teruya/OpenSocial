import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const query = new URLSearchParams()
  for (const [key, values] of Object.entries(await searchParams))
    for (const value of Array.isArray(values) ? values : values ? [values] : [])
      query.append(key, value)
  const session = (await cookies())
    .getAll()
    .some(
      (c) =>
        c.name === 'better-auth.session_token' || c.name === '__Secure-better-auth.session_token',
    )
  if (session || ['view', 'invite', 'authorize', 'chat', 'assinatura'].some((k) => query.has(k)))
    redirect('/estudio' + (query.size ? '?' + query : ''))
  redirect('/conhecer')
}
