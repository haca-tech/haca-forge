import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api';
import { useSocket } from '../hooks/useSocket';
import type { ChatPerson } from '../components/HeaderChatAvatars';

/**
 * Phase PERF: the header's chat link (unread total and faces) reads the channel list through one
 * cached query (60 s), not on every route change. It refreshes on the chat socket events that
 * already exist: a new message or read marker in an open channel, and a chat notification
 * (notification:new of type chat_message, sent to every member who is not muted).
 */
export const CHAT_CHANNELS_KEY = ['chat', 'channels'] as const;
export const CHAT_CHANNELS_STALE_MS = 60_000;
const REFRESH_DEBOUNCE_MS = 300;

export type ChatUser = { _id: string; name?: string; preferredName?: string; avatarUrl?: string | null; status?: string };
export type ChannelRow = {
  _id?: string;
  unreadCount?: number;
  type?: string;
  isArchived?: boolean;
  membersCount?: number;
  otherUser?: ChatUser | null;
  createdById?: ChatUser | string | null;
};

const fetchChannels = () => apiFetch<{ channels: ChannelRow[] }>('/api/chat/channels').then((res) => res.channels || []);

/** Unread total, up to four faces and the "+N" for the header chat link. */
export function useHeaderChat(enabled: boolean, me: string) {
  const queryClient = useQueryClient();
  const { on, isConnected } = useSocket();
  const { data: channels } = useQuery({ queryKey: CHAT_CHANNELS_KEY, queryFn: fetchChannels, enabled, staleTime: CHAT_CHANNELS_STALE_MS });

  useEffect(() => {
    if (!enabled) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: CHAT_CHANNELS_KEY }), REFRESH_DEBOUNCE_MS);
    };
    const offs = [
      on('chat:message:new', refresh),
      on('chat:message:deleted', refresh),
      on('chat:read', refresh),
      on('notification:new', (n: { type?: string } | undefined) => {
        if (n?.type === 'chat_message') refresh();
      }),
    ];
    return () => {
      clearTimeout(timer);
      offs.forEach((off) => typeof off === 'function' && off());
    };
    // re-subscribed once the socket connects (on() is a no-op before that)
  }, [enabled, on, isConnected, queryClient]);

  // Read once per session: the Team Chat members, to fill the faces when recent chats give fewer than four.
  const summary = useMemo(() => summarize(channels || [], me), [channels, me]);
  const team = (channels || []).find((c) => c.type === 'team');
  const needMembers = enabled && Boolean(team?._id) && summary.people.length < 4;
  const { data: teamMembers } = useQuery({
    queryKey: ['chat', 'team-members', team?._id || ''],
    queryFn: () =>
      apiFetch<{ members?: Array<{ userId?: ChatUser }>; data?: { members?: Array<{ userId?: ChatUser }> } }>(`/api/chat/channels/${team?._id}`).then(
        (d) => ((d.members || d.data?.members || []) as Array<{ userId?: ChatUser }>).map((m) => m.userId).filter(Boolean) as ChatUser[]
      ),
    enabled: needMembers,
    staleTime: Infinity,
  });

  return useMemo(() => withTeamFaces(summary, teamMembers), [summary, teamMembers]);
}

interface Summary {
  unread: number;
  people: ChatPerson[];
  seen: Set<string>;
  teamMembers: number;
}

/** Most recent first (the API sorts by last message): direct-message partners, then group creators. */
export function summarize(channels: ChannelRow[], me: string): Summary {
  const unread = channels.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
  const seen = new Set<string>([me]);
  const people: ChatPerson[] = [];
  const add = (u?: ChatUser | string | null) => {
    if (!u || typeof u !== 'object' || !u._id || seen.has(String(u._id)) || u.status === 'suspended') return;
    seen.add(String(u._id));
    people.push({ _id: String(u._id), name: u.preferredName || u.name || 'Teammate', avatarUrl: u.avatarUrl });
  };
  channels.filter((c) => c.type === 'dm' && !c.isArchived).forEach((c) => add(c.otherUser));
  channels.filter((c) => c.type !== 'dm' && c.type !== 'team' && !c.isArchived).forEach((c) => add(c.createdById));
  const team = channels.find((c) => c.type === 'team');
  return { unread, people, seen, teamMembers: Math.max(0, (team?.membersCount || 0) - 1) };
}

/** Faces from Team Chat (photos first) after the recent chats; "+N" is the rest of the team. */
export function withTeamFaces(summary: Summary, members?: ChatUser[]) {
  const people = [...summary.people];
  if (people.length < 4 && members) {
    const seen = new Set(summary.seen);
    const rest = members.filter((m) => m && m._id && !seen.has(String(m._id)) && m.status !== 'suspended');
    rest.sort((a, b) => Number(Boolean(b.avatarUrl)) - Number(Boolean(a.avatarUrl)));
    for (const m of rest) {
      if (seen.has(String(m._id))) continue;
      seen.add(String(m._id));
      people.push({ _id: String(m._id), name: m.preferredName || m.name || 'Teammate', avatarUrl: m.avatarUrl });
    }
  }
  return { unread: summary.unread, people, more: Math.max(0, summary.teamMembers - Math.min(people.length, 4)) };
}
