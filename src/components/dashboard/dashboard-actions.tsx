"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LogIn, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { CreateRoomDialog } from "./create-room-dialog";
import { JoinRoomDialog } from "./join-room-dialog";

export function DashboardActions({ initial }: { initial: "create" | "join" | null }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const [createOpen, setCreateOpen] = useState(initial === "create");
  const [joinOpen, setJoinOpen] = useState(initial === "join");

  // Drop ?create=1 / ?join=1 once handled so a refresh doesn't reopen the dialog.
  function clearQuery() {
    if (initial) router.replace(pathname, { scroll: false });
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="xl" onClick={() => setJoinOpen(true)}>
        <LogIn data-icon="inline-start" />
        {t.dashboard.joinRoom}
      </Button>
      <Button variant="brand" size="xl" onClick={() => setCreateOpen(true)}>
        <Plus data-icon="inline-start" />
        {t.dashboard.createRoom}
      </Button>
      <CreateRoomDialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) clearQuery();
        }}
      />
      <JoinRoomDialog
        open={joinOpen}
        onOpenChange={(open) => {
          setJoinOpen(open);
          if (!open) clearQuery();
        }}
      />
    </div>
  );
}

export function EmptyCreateButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="brand" size="xl" className="mt-6" onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        {t.dashboard.createRoom}
      </Button>
      <CreateRoomDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
