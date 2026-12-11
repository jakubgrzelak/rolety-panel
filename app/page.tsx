import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth.ts';
import Panel from './Panel.tsx';

export default async function Home() {
  const u = await currentUser();
  if (!u) redirect('/login');
  return <Panel />;
}
