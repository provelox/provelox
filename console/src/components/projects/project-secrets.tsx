'use client';

import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2 } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { deleteAppSecretAction } from '@/actions/secrets';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { ProjectService } from '@/lib/types';

/** One group per variable: the same value mounted in several services is shown once, with each service listed */
function groupBy(rows: Row[]): Map<string, Row[]> {
  const out = new Map<string, Row[]>();
  for (const row of rows) {
    const key = row.variable ? `var:${row.variable}` : `${row.app}/${row.name}`;
    out.set(key, [...(out.get(key) ?? []), row]);
  }
  return out;
}

type Row = {
  service: string;
  app: string;
  name: string;
  createdAt: string;
  variable?: string;
  missing: boolean;
};

/**
 * Every secret the project's services mount, by service. Values are never shown or read back: a secret can be deleted
 * here, and the service restarts without it.
 */
export function ProjectSecrets({
  project,
  services,
}: {
  project: string;
  services: ProjectService[];
}) {
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<Row | null>(null);

  const rows: Row[] = services.flatMap((s) =>
    s.secrets.map((x) => ({
      service: s.service,
      app: s.app,
      name: x.name,
      createdAt: x.createdAt,
      variable: x.variable,
      missing: s.missingSecrets.includes(x.name),
    })),
  );

  function remove(row: Row) {
    startTransition(async () => {
      const res = await deleteAppSecretAction(row.app, row.name);
      if (res.ok) {
        toast.success(
          `Deleted ${row.name} from ${row.service}. It is restarting.`,
        );
        await queryClient.invalidateQueries({
          queryKey: ['project-status', project],
        });
      } else toast.error(res.error);
      setTarget(null);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Secrets</CardTitle>
        <CardDescription>
          Write-only values, mounted in each service at{' '}
          <code>/run/secrets/&lt;name&gt;</code>. Their values are never shown.
          Deleting one restarts its service without it.
        </CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        {rows.length === 0 && (
          <p className="py-2 text-sm text-muted-foreground">
            No services of this project have secrets. A compose file declares
            them under <code>secrets:</code>.
          </p>
        )}
        {[...groupBy(rows).entries()].map(([group, members]) => (
          <div key={group} className="flex flex-col gap-1 py-3">
            <p className="flex items-center gap-2 font-mono text-sm">
              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
              {members[0].variable ?? members[0].name}
            </p>
            <p className="text-xs text-muted-foreground">
              {members[0].variable
                ? `From the ${members[0].variable} variable · used by ${members.map((m) => m.service).join(', ')}`
                : `Set ${new Date(members[0].createdAt).toLocaleString()}`}
            </p>
            {members.map((row) => (
              <div
                key={`${row.app}/${row.name}`}
                className="flex items-center justify-between gap-4 py-1 pl-5"
              >
                <div className="min-w-0">
                  <p className="font-mono text-sm">
                    {row.service}: /run/secrets/{row.name}
                  </p>
                  {row.missing ? (
                    <p className="text-xs text-destructive">
                      Missing from Docker. Set it again, or delete it if the
                      service does not need it.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Set {new Date(row.createdAt).toLocaleString()}
                    </p>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setTarget(row)}
                >
                  Delete
                </Button>
              </div>
            ))}
          </div>
        ))}
      </CardContent>

      <AlertDialog
        open={target !== null}
        onOpenChange={(o) => !pending && !o && setTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {target?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {target?.service} restarts without /run/secrets/{target?.name}.
              {target?.variable
                ? ` The compose file still names it, so the next deploy asks for ${target.variable} again, and the service keeps running without it until then.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={(e) => {
                e.preventDefault();
                if (target) remove(target);
              }}
            >
              {pending && <Loader2 className="h-4 w-4 animate-spin" />} Delete
              secret
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
