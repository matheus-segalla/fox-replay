import React from 'react';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSuperAdmin } from '@/lib/auth';
import NocShellClient from './components/NocShellClient';

export const dynamic = 'force-dynamic';

export default async function SuperAdminNOCPage() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/entrar?redirect=/admin&motivo=gestor');
  }

  if (!isSuperAdmin(user)) {
    redirect('/');
  }

  return <NocShellClient />;
}
