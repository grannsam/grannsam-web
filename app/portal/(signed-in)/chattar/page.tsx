import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { formatWhen, preview } from "@/lib/portal/format";
import { signStored } from "@/lib/portal/storage";
import { Alert } from "../Alert";
import { Avatar, Icon } from "../Icon";
import { Empty, Section } from "../Section";
import { DELETED_SENTINEL, contextLabel, isUnread } from "./chat";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chattar" };

interface ParticipantRow {
  chat_id: string;
  last_read_at: string | null;
  pinned_at: string | null;
  chats: {
    id: string;
    title: string | null;
    status: string | null;
    context_type: string | null;
    context_id: string | null;
    last_message: string | null;
    last_message_at: string | null;
    last_message_sender_id: string | null;
    created_at: string | null;
  } | null;
}

interface Member {
  chat_id: string;
  user_id: string;
  user: { full_name: string | null; avatar_url: string | null; is_admin: boolean | null } | null;
}

export default async function ChattarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requirePortalUser();
  const supabase = await portalSupabase();

  // Driven from chat_participants, not from chats: this is "my chats", and my participant row is
  // also where last_read_at and pinned_at live. A super admin can *see* every chat through
  // chats_select, which is not the same thing as being in one — an inbox listing threads nobody
  // addressed to you would be noise, so this page is the same for staff as for a BRF admin.
  const { data, error } = await supabase
    .from("chat_participants")
    .select(
      `chat_id, last_read_at, pinned_at,
       chats:chat_id (id, title, status, context_type, context_id, last_message, last_message_at,
                      last_message_sender_id, created_at)`,
    )
    .eq("user_id", user.id);

  if (error) console.error("[portal] could not read the chat list:", error);

  const rows = ((data ?? []) as unknown as ParticipantRow[])
    .filter((row) => row.chats !== null)
    .sort((a, b) => {
      // Pinned first, then newest activity — the same order as the app's getUserChats.
      if (Boolean(a.pinned_at) !== Boolean(b.pinned_at)) return a.pinned_at ? -1 : 1;
      const at = a.chats?.last_message_at ?? a.chats?.created_at ?? "";
      const bt = b.chats?.last_message_at ?? b.chats?.created_at ?? "";
      return bt.localeCompare(at);
    });

  // Everyone in those chats, so a thread with one other person can wear that person's face. The
  // app's inbox does exactly this and documents the rule at length in ChatListCard.tsx: one visual
  // per row, an avatar when the row IS a person, a tinted mark when it is a kind of thing.
  const chatIds = rows.map((row) => row.chat_id);
  const { data: memberRows, error: memberError } = chatIds.length
    ? await supabase
        .from("chat_participants")
        .select("chat_id, user_id, user:user_id (full_name, avatar_url, is_admin)")
        .in("chat_id", chatIds)
    : { data: [], error: null };

  if (memberError) console.error("[portal] could not read chat participants:", memberError);

  const byChat = new Map<string, Member[]>();
  for (const member of (memberRows ?? []) as unknown as Member[]) {
    const list = byChat.get(member.chat_id) ?? [];
    list.push(member);
    byChat.set(member.chat_id, list);
  }

  const avatars = await signStored(
    "avatars",
    ((memberRows ?? []) as unknown as Member[]).map((member) => member.user?.avatar_url),
  );

  const active = rows.filter((row) => row.chats?.status !== "resolved");
  const archived = rows.filter((row) => row.chats?.status === "resolved");
  const unreadCount = active.filter((row) =>
    isUnread(
      {
        last_message_at: row.chats?.last_message_at ?? null,
        last_message_sender_id: row.chats?.last_message_sender_id ?? null,
      },
      row.last_read_at,
      user.id,
    ),
  ).length;

  const common = { myId: user.id, byChat, avatars };

  return (
    <>
      <h1>Chattar</h1>
      <p className="lede">
        Aktiviteter, ärenden och trådar med medlemmar.
        {unreadCount > 0 ? ` ${unreadCount} olästa.` : ""}
      </p>

      <Alert searchParams={params} />

      <ChatList rows={active} empty="Du har inga chattar än." title="Aktiva" icon="chat" {...common} />
      {archived.length > 0 && (
        <ChatList
          rows={archived}
          empty=""
          title="Arkiverade"
          icon="clock"
          hint="Avslutade trådar. Ett nytt meddelande väcker dem automatiskt."
          {...common}
        />
      )}
    </>
  );
}

/**
 * ONE visual per row, and it answers "what kind of conversation is this" at a glance — the rule the
 * app's ChatListCard sets out, applied here:
 *
 *   admin_direct   a person. The other participant's avatar, nothing else.
 *   board_member   the board and one resident. The resident's face, because an admin's inbox is a
 *                  list of residents.
 *   admin_group    the board's own room — a green mark, never confused with a resident thread.
 *   engagement     an activity — the calendar mark.
 *   support        a case — the flag, as on the report screens.
 */
const MARK: Record<string, { tone: string; icon: string }> = {
  admin_group: { tone: "", icon: "users" },
  engagement: { tone: "mint", icon: "calendar" },
  support: { tone: "cream", icon: "flag" },
};

function ChatList({
  rows,
  myId,
  byChat,
  avatars,
  empty,
  title,
  icon,
  hint,
}: {
  rows: ParticipantRow[];
  myId: string;
  byChat: Map<string, Member[]>;
  avatars: Map<string, string>;
  empty: string;
  title: string;
  icon: string;
  hint?: string;
}) {
  return (
    <Section icon={icon} title={title} count={rows.length} hint={hint}>
      {rows.length === 0 ? (
        <Empty icon="inbox">{empty}</Empty>
      ) : (
        <ul className="stack">
          {rows.map((row) => {
            const chat = row.chats!;
            const unread = isUnread(
              {
                last_message_at: chat.last_message_at,
                last_message_sender_id: chat.last_message_sender_id,
              },
              row.last_read_at,
              myId,
            );
            const last =
              chat.last_message === DELETED_SENTINEL
                ? "Meddelandet togs bort"
                : preview(chat.last_message, 110) || "Inga meddelanden än";

            const members = byChat.get(row.chat_id) ?? [];
            const others = members.filter((member) => member.user_id !== myId);
            const subject =
              chat.context_type === "board_member"
                ? (others.find((member) => member.user_id === chat.context_id) ?? null)
                : null;
            const person =
              subject ??
              (chat.context_type === "admin_direct" && others.length === 1 ? others[0] : null);
            const mark = MARK[chat.context_type ?? ""] ?? { tone: "grey", icon: "chat" };

            return (
              <li key={chat.id}>
                {/* prefetch={false} on purpose: opening a chat marks it read, and app-router
                    prefetch on hover would mark threads read that nobody looked at. */}
                <Link
                  className={`tile${unread ? " unread" : ""}`}
                  href={`/chattar/${chat.id}`}
                  prefetch={false}
                >
                  {person ? (
                    <Avatar
                      name={person.user?.full_name ?? null}
                      src={person.user?.avatar_url ? (avatars.get(person.user.avatar_url) ?? null) : null}
                      admin={Boolean(person.user?.is_admin)}
                    />
                  ) : (
                    <span className={`lead ${mark.tone}`} aria-hidden="true">
                      <Icon name={mark.icon} size={20} />
                    </span>
                  )}
                  <div className="grow">
                    <div className="title">
                      {chat.title || person?.user?.full_name || contextLabel(chat.context_type)}
                      {row.pinned_at && (
                        <span className="badge pin">
                          <Icon name="pin" />
                          Fäst
                        </span>
                      )}
                    </div>
                    <div className="sub clamp">{last}</div>
                    <div className="meta">{contextLabel(chat.context_type)}</div>
                  </div>
                  <div className="rail">
                    <span className="when">
                      {formatWhen(chat.last_message_at ?? chat.created_at)}
                    </span>
                    {/* A dot, not the word "Nytt". The bold title already says it; the dot is for
                        the eye sweeping down the right edge. */}
                    {unread && <span className="new-dot" aria-label="Oläst" />}
                  </div>
                  <span className="chev">
                    <Icon name="chevron" size={20} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
