// Test-only reference: listUserChannels exactly as it was before Phase PERF (a Team Chat sync on
// every call, then three queries per channel). The read-only version must return the same JSON.
import { Channel } from '../../src/modules/chat/channel.model.js';
import { ChannelMember } from '../../src/modules/chat/channelMember.model.js';
import { ChatMessage } from '../../src/modules/chat/chatMessage.model.js';
import { syncUserTeamChatMembership } from '../../src/modules/chat/service.js';

export async function legacyListUserChannels(userId, userRole) {
  // Always guarantee Team Chat membership for active user
  await syncUserTeamChatMembership(userId);

  const memberships = await ChannelMember.find({ userId });
  const channelIds = memberships.map((m) => m.channelId);

  const channels = await Channel.find({ _id: { $in: channelIds } })
    .populate('createdById', 'name preferredName avatarUrl role jobRole')
    .sort({ lastMessageAt: -1 });

  // Compute unread counts and enrich channels
  const memberMap = new Map(memberships.map((m) => [m.channelId.toString(), m]));

  const enriched = await Promise.all(
    channels.map(async (c) => {
      const member = memberMap.get(c._id.toString());
      const lastReadAt = member?.lastReadAt || member?.joinedAt || new Date(0);

      const unreadCount = await ChatMessage.countDocuments({
        channelId: c._id,
        createdAt: { $gt: lastReadAt },
        authorId: { $ne: userId },
        isDeleted: false,
      });

      const membersCount = await ChannelMember.countDocuments({ channelId: c._id });

      let otherUser = null;
      if (c.type === 'dm') {
        const otherMember = await ChannelMember.findOne({
          channelId: c._id,
          userId: { $ne: userId },
        }).populate('userId', 'name preferredName avatarUrl role jobRole status');

        if (otherMember?.userId) {
          otherUser = otherMember.userId;
        }
      }

      return {
        _id: c._id.toString(),
        id: c._id.toString(),
        type: c.type,
        name: c.type === 'dm' && otherUser ? (otherUser.preferredName || otherUser.name) : c.name,
        description: c.description,
        systemSlug: c.systemSlug,
        createdById: c.createdById,
        isArchived: c.isArchived,
        archivedAt: c.archivedAt,
        lastMessageAt: c.lastMessageAt,
        lastMessageSnippet: c.lastMessageSnippet,
        unreadCount,
        membersCount,
        isMuted: member?.isMuted || false,
        otherUser,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    })
  );

  // Team chat pinned to top, followed by active channels sorted by lastMessageAt descending
  enriched.sort((a, b) => {
    if (a.type === 'team') return -1;
    if (b.type === 'team') return 1;
    if (a.isArchived && !b.isArchived) return 1;
    if (!a.isArchived && b.isArchived) return -1;
    return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
  });

  return enriched;
}
