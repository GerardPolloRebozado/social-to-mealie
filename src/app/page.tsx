import { RecipeFetcher } from '@/components/recipe-fetcher';
import GetTagSelect from '../components/tag-select/tag-fetch';
import {Suspense} from "react";
import {Spinner} from "@/components/ui/spinner";
import { SignOutButton } from '@/components/sign-out-button';
import { getSession } from '@/auth';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const sp = await searchParams;
  const tagQuery = sp.tagQuery as string | undefined;
  const tags = (sp.tags as string)?.split(',').filter(Boolean) ?? [];
  const session = await getSession(await headers());
  const t = await getTranslations('Home');

  return (
    <div className='flex flex-col items-center justify-center h-screen'>
      {session && (
        <div className='absolute top-4 right-4 flex items-center gap-3 text-sm'>
          <span>{session.user.name || session.user.email}</span>
          <SignOutButton />
        </div>
      )}
      <h1 className='text-3xl font-bold'>{t('welcome')}</h1>
        <Suspense fallback={<Spinner />}>
      <RecipeFetcher tags={tags} />
        </Suspense>
      <div className='w-fit min-w-96 m-4'>
        <GetTagSelect query={tagQuery} />
      </div>
    </div>
  );
}
