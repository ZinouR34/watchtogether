import { GroupLanding } from "@/components/app/channel-view";

export default async function GroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  return <GroupLanding groupId={groupId} />;
}
