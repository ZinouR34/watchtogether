import { ChannelView } from "@/components/app/channel-view";

export default async function ChannelPage({ params }: { params: Promise<{ groupId: string; channelId: string }> }) {
  const { groupId, channelId } = await params;
  return <ChannelView groupId={groupId} channelId={channelId} />;
}
