import { redirect } from 'next/navigation';
import { AppShell } from '@/components/shell/app-shell';
import { WaitingScreen } from '@/components/waiting-screen';
import { isApiDown } from '@/lib/availability';
import { getApps } from '@/lib/app-data';
import { loadGroups, loadRelease } from '@/lib/backend';
import { statusOf } from '@/app/(dashboard)/apps/app-row';
import { noticeOf } from '@/lib/updates';
import { groupOfApp } from '@/lib/groups';
import { getSession } from '@/lib/session';
import { withSessionOr } from '@/lib/with-session';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Real URLs + a server-side session check: a refresh keeps you signed in,
  // and an expired session redirects to /login instead of rendering a broken page.
  const session = await getSession();
  if (!session) redirect('/login');
  // The three reads are independent, so they run together: the page waits for the slowest, not for each in turn.
  // The app list comes first in the call and notices a dead token (password changed, API reinstalled): sign out cleanly
  let loaded;
  let groups;
  let release;
  try {
    [loaded, groups, release] = await Promise.all([
      getApps(),
      // Collection names feed the command palette; without them it just lists apps
      withSessionOr(loadGroups, { groups: [] }),
      // An optional extra, answered from the API's memory: a failure only means no notice
      withSessionOr((token) => loadRelease(token, false), null),
    ]);
  } catch (e) {
    // Not answering is what an update or a restart looks like: wait for it rather than show an error
    if (isApiDown(e)) return <WaitingScreen />;
    throw e;
  }
  const { appDefinitions, version } = loaded;
  const update = noticeOf(release);
  const apps = appDefinitions
    .map((a) => ({
      name: a.appName,
      group: groupOfApp(groups, a.appName)?.name,
      project: a.project,
      state: statusOf({
        building: !!a.isAppBuilding,
        instanceCount: a.instanceCount,
        runState: a.runState,
        health: a.runStatus?.health,
      }) as string,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <AppShell
      apps={apps}
      groups={groups.groups.map(({ id, name }) => ({ id, name }))}
      version={version}
      update={update}
    >
      {children}
    </AppShell>
  );
}
