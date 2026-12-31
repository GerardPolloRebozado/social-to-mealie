'use client';

import { Button } from '@/components/ui/button';
import { useTranslations } from 'next-intl';

// Not a server action: its redirect would make the server fetch its own public URL, which the container may not reach.
async function signOut() {
    await fetch('/api/auth/sign-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
    });
    window.location.href = '/';
}

export function SignOutButton() {
    const t = useTranslations('Home');
    return (
        <Button variant='outline' size='sm' onClick={signOut}>
            {t('signOut')}
        </Button>
    );
}
