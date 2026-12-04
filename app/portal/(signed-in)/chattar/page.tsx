import Link from "next/link";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { formatWhen, preview } from "@/lib/portal/format";
import { Alert } from "../Alert";
import { Icon } from "../Icon";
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
    last_message: string | null;
    last_message_at: string | null;
    last_message_sender_id: string | null;
    created_at: string | null;
  } | null;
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
       chats:chat_id (id, title, status, context_type, last_message, last_message_at, last_message_sender_id, created_at)`,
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

  return (
    <>
      <h1>Chattar</h1>
      <p className="lede">
        Dina chattar — aktiviteter, ärenden och trådar med medlemmar.
        {unreadCount > 0 ? ` ${unreadCount} olästa.` : ""}
      </p>

      <Alert searchParams={params} />

      <ChatList rows={active} myId={user.id} empty="Du har inga chattar än." title="Aktiva" icon="chat" />
      {archived.length > 0 && (
        <ChatList
          rows={archived}
          myId={user.id}
          empty=""
          title="Arkiverade"
          icon="clock"
          hint="Avslutade trådar. Ett nytt meddelande väcker dem automatiskt."
        />
      )}
    </>
  );
}

/** Which icon stands for a chat's context. Same vocabulary the app's inbox uses. */
const CONTEXT_ICON: Record<string, string> = {
  engagement: "users",
  support: "clipboard",
  admin_group: "shield",
  admin_direct: "chat",
  board_member: "shield",
};

function ChatList({
  rows,
  myId,
  empty,
  title,
  icon,
  hint,
}: {
  rows: ParticipantRow[];
  myId: string;
  empty: string;
  title: string;
  icon: string;
  hint?: string;
}) {
  return (
    <div className="section">
      <h2>
        <span className="mark">
          <Icon name={icon} size={16} />
        </span>
        {title}
        {rows.length > 0 && <span className="badge grey">{rows.length}</span>}
      </h2>
      {hint && <p className="hint">{hint}</p>}
      {rows.length === 0 ? (
        <div className="empty">{empty}</div>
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

            return (
              <li key={chat.id}>
                {/* prefetch={false} on purpose: opening a chat marks it read, and app-router
                    prefetch on hover would mark threads read that nobody looked at. */}
                <Link
                  className={`tile${unread ? " unread" : ""}`}
                  href={`/chattar/${chat.id}`}
                  prefetch={false}
                >
                  <span className={`lead ${unread ? "" : "grey"}`} aria-hidden="true">
                    <Icon name={CONTEXT_ICON[chat.context_type ?? ""] ?? "chat"} size={19} />
                  </span>
                  <div className="grow">
                    <div className="title">
                      {chat.title || contextLabel(chat.context_type)}
                      <span className="badge grey">{contextLabel(chat.context_type)}</span>
                      {row.pinned_at && (
                        <span className="badge pin">
                          <Icon name="pin" />
                          Fäst
                        </span>
                      )}
                      {unread && <span className="badge green">Nytt</span>}
                    </div>
                    <div
                      className="sub clamp"
                      style={unread ? { color: "var(--ink)", fontWeight: 500 } : undefined}
                    >
                      {last}
                    </div>
                  </div>
                  <span className="when">{formatWhen(chat.last_message_at ?? chat.created_at)}</span>
                  <span className="chev">
                    <Icon name="chevron" size={20} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
