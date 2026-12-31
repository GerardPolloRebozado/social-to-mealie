import { auth } from '@/auth';
import { Button } from '@/components/ui/button';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';

const knownErrors = ['NoHousehold', 'EmailNotVerified'] as const;

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; error?: string }>;
}) {
  const { callbackUrl, error } = await searchParams;
  const t = await getTranslations('SignIn');
  const providerName = process.env.AUTH_OIDC_NAME || 'SSO';
  const errorMessage = error
    ? t(`errors.${knownErrors.find((known) => known === error) ?? 'default'}`)
    : null;

  return (
    <div className='flex flex-col items-center justify-center h-screen gap-6'>
      <img src='/android-chrome-512x512.png' alt='Social to Mealie' width={96} height={96} />
      <h1 className='text-2xl font-bold'>Social to Mealie</h1>
      {errorMessage && (
        <p
          role='alert'
          className='max-w-sm text-center text-sm text-red-600 border border-red-300 rounded-md px-4 py-2'
        >
          {errorMessage}
        </p>
      )}
      <form
        action={async () => {
          'use server';
          // Only return to this app, never to another site named in the link.
          const base = process.env.AUTH_URL;
          const target = URL.parse(callbackUrl ?? '/', base);
          const result = await auth?.api.signInSocial({
            body: {
              provider: 'oidc',
              callbackURL: target?.origin === URL.parse('/', base)?.origin ? target?.href : '/',
              errorCallbackURL: '/signin',
            },
          });
          redirect(result?.url ?? '/signin?error=default');
        }}
      >
        <Button type='submit' className='w-64'>
          {t('submit', { provider: providerName })}
        </Button>
      </form>
    </div>
  );
}
