import { Skeleton } from '@/components/ui/skeleton';

/**
 * Shown the moment a settings page is opened, while its data loads. The settings navigation stays on screen (it is in
 * the layout), so moving between pages never waits on the page being opened.
 */
export default function Loading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-live="polite">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}
